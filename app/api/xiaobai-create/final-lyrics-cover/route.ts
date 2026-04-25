import { execFile } from "child_process"
import { existsSync } from "fs"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "fs/promises"
import { tmpdir } from "os"
import path from "path"
import { promisify } from "util"
import { NextResponse } from "next/server"
import { resolveRainOssConfigFromEnv, uploadAudioToRainOss } from "@/lib/rainOss"
import {
  isSunoFinalFailedStatus,
  isSunoFinalSuccessStatus,
  pollSunoTaskUntilDone,
  resolveSunoApiConfigFromEnv,
  submitUploadCoverTask,
  type SunoTrack,
} from "@/lib/sunoApi"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const execFileAsync = promisify(execFile)

const DEFAULT_SOURCE_FILE_NAME = "dj.mp3"
const DEFAULT_LYRICS_TEXT = [
  "\u5c0f\u767d\u5154\u767d\u53c8\u767d\uff0c",
  "\u7231\u5403\u841d\u535c\u548c\u9752\u83dc\u3002",
  "\u8e66\u8e66\u8df3\u8df3\u771f\u53ef\u7231\uff0c",
  "\u9633\u5149\u4e0b\u9762\u7b11\u5f00\u6000\u3002",
].join("\n")
const MAX_REFERENCE_AUDIO_BYTES = 50 * 1024 * 1024
const FIXED_TARGET_DURATION_SECONDS = 40

interface FinalLyricsCoverOptions {
  sourceFileName: string
  lyricsText: string
  stylePrompt: string
}

interface GeneratedTrack {
  id: string
  style: string
  title: string
  lyricsExcerpt: string
  melodyConcept: string
  arrangement: string
  audioPreviewUrl: string
  localAudioUrl?: string
  shareAudioUrl?: string
  objectKey?: string
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

function roundSeconds(value: number): number {
  return Number(value.toFixed(3))
}

function sanitizeFileName(input: unknown, fallback: string): string {
  if (typeof input !== "string") {
    return fallback
  }

  const trimmed = input.trim()
  if (!trimmed) {
    return fallback
  }

  return path.basename(trimmed)
}

function sanitizeLyricsText(input: unknown): string {
  return typeof input === "string" ? input.trim() : ""
}

function buildLyricsExcerpt(lyricsText: string): string {
  return lyricsText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 6)
    .join("\n")
}

function buildFinalLyricsStylePrompt(customStylePrompt: string): string {
  if (customStylePrompt.trim()) {
    return customStylePrompt.trim().slice(0, 220)
  }

  return [
    "preserve the original DJ instrumental exactly as much as possible",
    "keep the same melody contour, chord movement, rhythm, arrangement and genre style",
    "add clear sung Mandarin lead vocals only",
    "female pop vocal, cute bright playful expression",
    "no spoken word, no rap, no genre change, no melody rewrite, no arrangement rebuild",
    "high fidelity reference guided vocal overdub feel",
  ].join(", ")
}

function getTrackAudioUrl(track: SunoTrack): string {
  return track.audioUrl || track.streamAudioUrl || ""
}

function mapSunoTrackToGeneratedTrack(track: SunoTrack, index: number, style: string, lyricsText: string): GeneratedTrack {
  return {
    id: track.id || `suno-final-cover-${index + 1}`,
    style: track.tags || style,
    title: track.title || `FinalLyricsCover-${index + 1}`,
    lyricsExcerpt: buildLyricsExcerpt(lyricsText),
    melodyConcept: "以30秒电音成片为参考伴奏，延长后承载完整中文歌词演唱。",
    arrangement: track.modelName ? `model=${track.modelName}` : "model=suno-upload-cover",
    audioPreviewUrl: getTrackAudioUrl(track),
  }
}

async function readRequestOptions(req: Request): Promise<FinalLyricsCoverOptions> {
  const contentType = req.headers.get("content-type") || ""
  if (!contentType.includes("application/json")) {
    return {
      sourceFileName: DEFAULT_SOURCE_FILE_NAME,
      lyricsText: DEFAULT_LYRICS_TEXT,
      stylePrompt: "",
    }
  }

  const body = (await req.json()) as {
    sourceFileName?: unknown
    lyricsText?: unknown
    stylePrompt?: unknown
  }

  return {
    sourceFileName: sanitizeFileName(body.sourceFileName, DEFAULT_SOURCE_FILE_NAME),
    lyricsText: sanitizeLyricsText(body.lyricsText) || DEFAULT_LYRICS_TEXT,
    stylePrompt: typeof body.stylePrompt === "string" ? body.stylePrompt.trim() : "",
  }
}

async function runFfmpeg(args: string[]) {
  await execFileAsync("ffmpeg", args, {
    maxBuffer: 4 * 1024 * 1024,
  })
}

async function probeDurationSeconds(inputPath: string): Promise<number> {
  const { stdout } = await execFileAsync(
    "ffprobe",
    [
      "-v",
      "error",
      "-show_entries",
      "format=duration",
      "-of",
      "default=noprint_wrappers=1:nokey=1",
      inputPath,
    ],
    { maxBuffer: 1024 * 1024 },
  )

  const duration = Number(String(stdout).trim())
  if (!Number.isFinite(duration) || duration <= 0) {
    throw new Error(`无法识别音频时长: ${path.basename(inputPath)}`)
  }

  return duration
}

function resolveAudioFilePath(publicDir: string, fileName: string): string | null {
  const basename = path.basename(fileName)
  const generatedCandidate = path.join(publicDir, "generated", basename)
  if (existsSync(generatedCandidate)) {
    return generatedCandidate
  }

  const directCandidate = path.join(publicDir, basename)
  return existsSync(directCandidate) ? directCandidate : null
}

async function trimAudioToDuration(inputPath: string, outputPath: string, targetDurationSeconds: number) {
  const fadeOutStart = Math.max(0, targetDurationSeconds - 1.2)

  await runFfmpeg([
    "-y",
    "-i",
    inputPath,
    "-vn",
    "-af",
    [
      "aformat=sample_fmts=fltp",
      "aresample=44100",
      `atrim=0:${targetDurationSeconds.toFixed(6)}`,
      "asetpts=PTS-STARTPTS",
      "acompressor=threshold=0.18:ratio=1.6:attack=20:release=160",
      "alimiter=limit=0.94:level_in=1",
      `afade=t=out:st=${fadeOutStart.toFixed(6)}:d=1.2`,
    ].join(","),
    "-ar",
    "44100",
    "-ac",
    "2",
    "-c:a",
    "libmp3lame",
    "-q:a",
    "2",
    outputPath,
  ])
}

async function downloadToBuffer(url: string): Promise<Buffer> {
  const response = await fetch(url)
  if (!response.ok) {
    throw new Error(`下载 Suno 音频失败(${response.status}): ${url}`)
  }

  return Buffer.from(await response.arrayBuffer())
}

export async function POST(req: Request) {
  let tempDir = ""

  try {
    const options = await readRequestOptions(req)
    const publicDir = path.join(process.cwd(), "public")
    const generatedDir = path.join(publicDir, "generated")
    const sourcePath = resolveAudioFilePath(publicDir, options.sourceFileName)

    if (!sourcePath) {
      return NextResponse.json(
        {
          ok: false,
          error: `未找到参考伴奏文件: ${options.sourceFileName}`,
        },
        { status: 404 },
      )
    }

    if (!options.lyricsText) {
      return NextResponse.json({ ok: false, error: "歌词不能为空" }, { status: 400 })
    }

    const sourceDurationSeconds = await probeDurationSeconds(sourcePath)
    const targetDurationSeconds = FIXED_TARGET_DURATION_SECONDS

    tempDir = await mkdtemp(path.join(tmpdir(), "final-lyrics-cover-"))
    await mkdir(generatedDir, { recursive: true })
    const trimmedReferencePath = path.join(tempDir, "trimmed-reference.mp3")
    await trimAudioToDuration(sourcePath, trimmedReferencePath, targetDurationSeconds)

    const trimmedReferenceDurationSeconds = await probeDurationSeconds(trimmedReferencePath)
    const buffer = await readFile(trimmedReferencePath)
    if (buffer.byteLength > MAX_REFERENCE_AUDIO_BYTES) {
      throw new Error("循环后的参考伴奏超过 50MB，无法提交给 Suno")
    }

    const ossConfig = resolveRainOssConfigFromEnv()
    if (!ossConfig) {
      throw new Error("未配置 OSS，无法上传循环后的参考伴奏")
    }

    const sunoConfig = resolveSunoApiConfigFromEnv()
    if (!sunoConfig.enabled) {
      throw new Error("未配置 SUNO_API_KEY，无法进行歌词合成")
    }

    const referenceFile = new File([new Uint8Array(buffer)], path.basename(trimmedReferencePath), {
      type: "audio/mpeg",
    })
    const uploaded = await uploadAudioToRainOss(ossConfig, referenceFile, "xiaobai-create/final-lyrics-cover/input")

    const style = buildFinalLyricsStylePrompt(options.stylePrompt)
    const submitResult = await submitUploadCoverTask(sunoConfig, {
      uploadUrl: uploaded.url,
      customMode: true,
      instrumental: false,
      model: sunoConfig.defaultModel,
      callBackUrl: sunoConfig.callbackUrl,
      prompt: options.lyricsText,
      style,
      title: `FinalLyrics-${Date.now()}`,
      negativeTags: "spoken word, rap, unrelated melody, hard genre switch, instrumental only",
      audioWeight: 0.98,
      styleWeight: 0.28,
      weirdnessConstraint: 0.12,
    })

    if (!submitResult.taskId) {
      throw new Error("Suno 最终歌词合成未返回 taskId")
    }

    const pollResult = await pollSunoTaskUntilDone(sunoConfig, submitResult.taskId, {
      intervalMs: 5000,
      maxAttempts: 36,
    })
    const status = pollResult.status.toUpperCase()
    const success = isSunoFinalSuccessStatus(status) && pollResult.tracks.some((track) => getTrackAudioUrl(track))

    if (!success) {
      const reason =
        pollResult.errorMessage ||
        (isSunoFinalFailedStatus(status) ? `Suno 任务失败(${status})` : `Suno 未返回可用音频(${status})`)
      return NextResponse.json(
        {
          ok: false,
          provider: "suno-upload-cover",
          taskId: submitResult.taskId,
          status,
          error: reason,
          uploadedReferenceUrl: uploaded.url,
          trimmedReferenceDurationSeconds: roundSeconds(trimmedReferenceDurationSeconds),
        },
        { status: pollResult.timedOut ? 202 : 502 },
      )
    }

    const rawTracks = pollResult.tracks
      .filter((track) => getTrackAudioUrl(track))
      .slice(0, 4)
    const tracks: GeneratedTrack[] = []

    for (const [index, track] of rawTracks.entries()) {
      const mapped = mapSunoTrackToGeneratedTrack(track, index, style, options.lyricsText)
      const audioUrl = getTrackAudioUrl(track)
      if (!audioUrl) {
        tracks.push(mapped)
        continue
      }

      try {
        const audioBuffer = await downloadToBuffer(audioUrl)
        const remoteFilePath = path.join(tempDir, `suno-raw-${index + 1}.mp3`)
        await writeFile(remoteFilePath, audioBuffer)

        const localFileName = `final-lyrics-cover-${submitResult.taskId}-${index + 1}-40s.mp3`
        const localFilePath = path.join(generatedDir, localFileName)
        await trimAudioToDuration(remoteFilePath, localFilePath, targetDurationSeconds)
        const finalAudioBuffer = await readFile(localFilePath)

        let shareAudioUrl = ""
        let objectKey = ""
        try {
          const uploadFile = new File([new Uint8Array(finalAudioBuffer)], localFileName, {
            type: "audio/mpeg",
          })
          const uploadedTrack = await uploadAudioToRainOss(
            ossConfig,
            uploadFile,
            "xiaobai-create/final-lyrics-cover/output",
          )
          shareAudioUrl = uploadedTrack.url
          objectKey = uploadedTrack.objectKey
        } catch {
          shareAudioUrl = ""
          objectKey = ""
        }

        tracks.push({
          ...mapped,
          localAudioUrl: `/generated/${localFileName}`,
          shareAudioUrl: shareAudioUrl || undefined,
          objectKey: objectKey || undefined,
        })
      } catch {
        tracks.push(mapped)
      }
    }

    return NextResponse.json({
      ok: true,
      provider: "suno-upload-cover",
      taskId: submitResult.taskId,
      status,
      source: {
        fileName: path.basename(sourcePath),
        durationSeconds: roundSeconds(sourceDurationSeconds),
      },
      trimmedReference: {
        uploadedReferenceUrl: uploaded.url,
        durationSeconds: roundSeconds(trimmedReferenceDurationSeconds),
        estimatedTargetDurationSeconds: roundSeconds(targetDurationSeconds),
      },
      inputSummary: {
        lyricsLength: options.lyricsText.length,
        style,
        pollAttempts: pollResult.attempts,
      },
      share: {
        primaryAudioUrl: tracks[0]?.shareAudioUrl || tracks[0]?.audioPreviewUrl || "",
        primaryLocalAudioUrl: tracks[0]?.localAudioUrl || "",
      },
      tracks,
    })
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "最终歌词合成失败",
      },
      { status: 500 },
    )
  } finally {
    if (tempDir) {
      await rm(tempDir, { recursive: true, force: true })
    }
  }
}
