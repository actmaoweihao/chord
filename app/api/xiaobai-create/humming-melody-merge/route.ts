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
} from "@/lib/sunoApi"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const execFileAsync = promisify(execFile)

const DEFAULT_INTRO_SOURCE_FILE_NAME = "humming-transition-1777030352498.mp3"
const DEFAULT_MELODY_SOURCE_FILE_NAME = "乡村丰收欢.mp3"
const DEFAULT_TARGET_BPM = 100
const DEFAULT_MELODY_SOURCE_BPM = 100
const DEFAULT_TARGET_MELODY_DURATION_SECONDS = 20
const DEFAULT_OUTPUT_FORMAT = "mp3"
const DEFAULT_STYLE_MODE = "local"

type StyleMode = "local" | "suno-electro"

interface MergeRequestOptions {
  introSourceFileName: string
  melodySourceFileName: string
  targetBpm: number
  melodySourceBpm: number
  targetMelodyDurationSeconds: number
  styleMode: StyleMode
  stylePrompt: string
}

interface SunoStyleResult {
  taskId: string
  status: string
  uploadedReferenceUrl: string
  trackAudioUrl: string
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

function formatSeconds(value: number): string {
  return value.toFixed(6)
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

function sanitizeNumber(input: unknown, fallback: number, min: number, max: number): number {
  if (typeof input !== "number" || !Number.isFinite(input)) {
    return fallback
  }

  return clamp(input, min, max)
}

function sanitizeStyleMode(input: unknown): StyleMode {
  return input === "suno-electro" ? "suno-electro" : "local"
}

function getAudioContentType(fileName: string): string {
  const lower = fileName.toLowerCase()
  if (lower.endsWith(".wav")) return "audio/wav"
  if (lower.endsWith(".m4a") || lower.endsWith(".mp4")) return "audio/mp4"
  if (lower.endsWith(".ogg")) return "audio/ogg"
  if (lower.endsWith(".webm")) return "audio/webm"
  return "audio/mpeg"
}

function buildSunoElectroStylePrompt(targetBpm: number, customStylePrompt: string): string {
  if (customStylePrompt.trim()) {
    return customStylePrompt.trim().slice(0, 220)
  }

  return [
    "instrumental electro-pop continuation",
    "bright synth lead",
    "tight sidechained bass",
    "filtered risers and polished transitions",
    `around ${Math.round(targetBpm)} BPM`,
    "smooth handoff after a short electro transition intro",
    "preserve the uploaded melody contour",
    "no vocals",
  ].join(", ")
}

async function readRequestOptions(req: Request): Promise<MergeRequestOptions> {
  const contentType = req.headers.get("content-type") || ""
  if (!contentType.includes("application/json")) {
    return {
      introSourceFileName: DEFAULT_INTRO_SOURCE_FILE_NAME,
      melodySourceFileName: DEFAULT_MELODY_SOURCE_FILE_NAME,
      targetBpm: DEFAULT_TARGET_BPM,
      melodySourceBpm: DEFAULT_MELODY_SOURCE_BPM,
      targetMelodyDurationSeconds: DEFAULT_TARGET_MELODY_DURATION_SECONDS,
      styleMode: DEFAULT_STYLE_MODE,
      stylePrompt: "",
    }
  }

  try {
    const body = (await req.json()) as {
      introSourceFileName?: unknown
      melodySourceFileName?: unknown
      targetBpm?: unknown
      melodySourceBpm?: unknown
      targetMelodyDurationSeconds?: unknown
      styleMode?: unknown
      stylePrompt?: unknown
    }

    return {
      introSourceFileName: sanitizeFileName(body.introSourceFileName, DEFAULT_INTRO_SOURCE_FILE_NAME),
      melodySourceFileName: sanitizeFileName(body.melodySourceFileName, DEFAULT_MELODY_SOURCE_FILE_NAME),
      targetBpm: sanitizeNumber(body.targetBpm, DEFAULT_TARGET_BPM, 40, 220),
      melodySourceBpm: sanitizeNumber(body.melodySourceBpm, DEFAULT_MELODY_SOURCE_BPM, 40, 220),
      targetMelodyDurationSeconds: sanitizeNumber(
        body.targetMelodyDurationSeconds,
        DEFAULT_TARGET_MELODY_DURATION_SECONDS,
        8,
        40,
      ),
      styleMode: sanitizeStyleMode(body.styleMode),
      stylePrompt: typeof body.stylePrompt === "string" ? body.stylePrompt.trim() : "",
    }
  } catch {
    return {
      introSourceFileName: DEFAULT_INTRO_SOURCE_FILE_NAME,
      melodySourceFileName: DEFAULT_MELODY_SOURCE_FILE_NAME,
      targetBpm: DEFAULT_TARGET_BPM,
      melodySourceBpm: DEFAULT_MELODY_SOURCE_BPM,
      targetMelodyDurationSeconds: DEFAULT_TARGET_MELODY_DURATION_SECONDS,
      styleMode: DEFAULT_STYLE_MODE,
      stylePrompt: "",
    }
  }
}

function resolveAudioFilePath(publicDir: string, fileName: string, preferredFolders: string[]): string | null {
  const basename = path.basename(fileName)

  for (const folder of preferredFolders) {
    const candidate = path.join(publicDir, folder, basename)
    if (existsSync(candidate)) {
      return candidate
    }
  }

  const directCandidate = path.join(publicDir, basename)
  return existsSync(directCandidate) ? directCandidate : null
}

function getPublicUrlForPath(publicDir: string, filePath: string): string {
  const relative = path.relative(publicDir, filePath).replace(/\\/g, "/")
  return `/${relative}`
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

function buildAtempoFilters(tempoRatio: number): string[] {
  const filters: string[] = []
  let remaining = tempoRatio

  while (remaining > 2) {
    filters.push("atempo=2")
    remaining /= 2
  }

  while (remaining < 0.5) {
    filters.push("atempo=0.5")
    remaining /= 0.5
  }

  filters.push(`atempo=${remaining.toFixed(6)}`)
  return filters
}

async function prepareMelodySegment(
  inputPath: string,
  outputPath: string,
  targetBpm: number,
  melodySourceBpm: number,
  targetMelodyDurationSeconds: number,
) {
  const sourceDurationSeconds = await probeDurationSeconds(inputPath)
  const tempoRatio = clamp(targetBpm / melodySourceBpm, 0.5, 2)
  const trimmedInputDurationSeconds = Math.min(sourceDurationSeconds, targetMelodyDurationSeconds * tempoRatio)
  const fadeOutStart = formatSeconds(Math.max(0, targetMelodyDurationSeconds - 0.9))

  const filters = [
    "aformat=sample_fmts=fltp",
    "aresample=44100",
    `atrim=0:${formatSeconds(trimmedInputDurationSeconds)}`,
    "asetpts=PTS-STARTPTS",
    ...buildAtempoFilters(tempoRatio),
    `apad=pad_dur=${formatSeconds(targetMelodyDurationSeconds)}`,
    `atrim=0:${formatSeconds(targetMelodyDurationSeconds)}`,
    "highpass=f=45",
    "lowpass=f=9500",
    "acompressor=threshold=0.18:ratio=2.2:attack=15:release=140:makeup=1.2",
    "afade=t=in:st=0:d=0.18",
    `afade=t=out:st=${fadeOutStart}:d=0.9`,
  ]

  await runFfmpeg([
    "-y",
    "-i",
    inputPath,
    "-vn",
    "-af",
    filters.join(","),
    "-ar",
    "44100",
    "-ac",
    "2",
    "-c:a",
    "pcm_s16le",
    outputPath,
  ])

  return {
    sourceDurationSeconds,
    tempoRatio,
    trimmedInputDurationSeconds,
  }
}

async function downloadToFile(url: string, outputPath: string) {
  const response = await fetch(url)
  if (!response.ok) {
    throw new Error(`下载 Suno 音频失败(${response.status}): ${url}`)
  }

  await writeFile(outputPath, Buffer.from(await response.arrayBuffer()))
}

async function finalizeMelodySegment(inputPath: string, outputPath: string, targetDurationSeconds: number) {
  const fadeOutStart = formatSeconds(Math.max(0, targetDurationSeconds - 0.9))

  await runFfmpeg([
    "-y",
    "-i",
    inputPath,
    "-vn",
    "-af",
    [
      "aformat=sample_fmts=fltp",
      "aresample=44100",
      `apad=pad_dur=${formatSeconds(targetDurationSeconds)}`,
      `atrim=0:${formatSeconds(targetDurationSeconds)}`,
      "highpass=f=45",
      "lowpass=f=9800",
      "acompressor=threshold=0.18:ratio=2.1:attack=12:release=130:makeup=1.15",
      "afade=t=in:st=0:d=0.18",
      `afade=t=out:st=${fadeOutStart}:d=0.9`,
    ].join(","),
    "-ar",
    "44100",
    "-ac",
    "2",
    "-c:a",
    "pcm_s16le",
    outputPath,
  ])
}

async function stylizeMelodySegmentWithSuno(
  preparedMelodyPath: string,
  targetBpm: number,
  stylePrompt: string,
  tempDir: string,
): Promise<{ stylizedPreparedPath: string; result: SunoStyleResult }> {
  const ossConfig = resolveRainOssConfigFromEnv()
  if (!ossConfig) {
    throw new Error("未配置 OSS，Suno 风格统一需要可公网访问的 uploadUrl")
  }

  const sunoConfig = resolveSunoApiConfigFromEnv()
  if (!sunoConfig.enabled) {
    throw new Error("未配置 SUNO_API_KEY，无法进行 Suno 风格统一")
  }

  const preparedBuffer = await readFile(preparedMelodyPath)
  const fileName = path.basename(preparedMelodyPath)
  const referenceFile = new File([new Uint8Array(preparedBuffer)], fileName, {
    type: getAudioContentType(fileName),
  })
  const uploaded = await uploadAudioToRainOss(ossConfig, referenceFile, "xiaobai-create/suno-style/input")

  const submitResult = await submitUploadCoverTask(sunoConfig, {
    uploadUrl: uploaded.url,
    customMode: true,
    instrumental: true,
    model: sunoConfig.defaultModel,
    callBackUrl: sunoConfig.callbackUrl,
    prompt: "instrumental only, no vocals, preserve melody contour",
    style: buildSunoElectroStylePrompt(targetBpm, stylePrompt),
    title: `MelodyStyle-${Date.now()}`,
    negativeTags: "folk acoustic demo, spoken word, rap, vocal lead, country guitar only, unrelated melody",
    audioWeight: 0.92,
    styleWeight: 0.58,
    weirdnessConstraint: 0.18,
  })

  if (!submitResult.taskId) {
    throw new Error("Suno 风格统一未返回 taskId")
  }

  const pollResult = await pollSunoTaskUntilDone(sunoConfig, submitResult.taskId, {
    intervalMs: 5000,
    maxAttempts: 36,
  })
  const status = pollResult.status.toUpperCase()
  const firstTrack = pollResult.tracks.find((track) => track.audioUrl || track.streamAudioUrl)

  if (!(isSunoFinalSuccessStatus(status) && firstTrack && (firstTrack.audioUrl || firstTrack.streamAudioUrl))) {
    const reason =
      pollResult.errorMessage ||
      (isSunoFinalFailedStatus(status) ? `Suno 任务失败(${status})` : `Suno 未返回可下载音频(${status})`)
    throw new Error(reason)
  }

  const stylizedDownloadPath = path.join(tempDir, "melody-suno-output.mp3")
  const stylizedPreparedPath = path.join(tempDir, "melody-suno-prepared.wav")
  await downloadToFile(firstTrack.audioUrl || firstTrack.streamAudioUrl || "", stylizedDownloadPath)
  await finalizeMelodySegment(stylizedDownloadPath, stylizedPreparedPath, DEFAULT_TARGET_MELODY_DURATION_SECONDS)

  return {
    stylizedPreparedPath,
    result: {
      taskId: submitResult.taskId,
      status,
      uploadedReferenceUrl: uploaded.url,
      trackAudioUrl: firstTrack.audioUrl || firstTrack.streamAudioUrl || "",
    },
  }
}

async function concatenateIntroAndMelody(introPath: string, melodyPath: string, outputPath: string) {
  await runFfmpeg([
    "-y",
    "-i",
    introPath,
    "-i",
    melodyPath,
    "-filter_complex",
    [
      "[0:a]asetpts=PTS-STARTPTS,afade=t=out:st=9.65:d=0.35[intro]",
      "[1:a]asetpts=PTS-STARTPTS,afade=t=in:st=0:d=0.25[melody]",
      [
        "[intro][melody]concat=n=2:v=0:a=1",
        "acompressor=threshold=0.18:ratio=1.8:attack=18:release=140",
        "alimiter=limit=0.93:level_in=1[out]",
      ].join(","),
    ].join(";"),
    "-map",
    "[out]",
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

export async function POST(req: Request) {
  let tempDir = ""

  try {
    const options = await readRequestOptions(req)
    const publicDir = path.join(process.cwd(), "public")
    const generatedDir = path.join(publicDir, "generated")

    const introPath = resolveAudioFilePath(publicDir, options.introSourceFileName, ["generated", ""])
    const melodyPath = resolveAudioFilePath(publicDir, options.melodySourceFileName, ["", "generated"])

    if (!introPath) {
      return NextResponse.json(
        {
          ok: false,
          error: `未找到前置成片文件: ${options.introSourceFileName}`,
        },
        { status: 404 },
      )
    }

    if (!melodyPath) {
      return NextResponse.json(
        {
          ok: false,
          error: `未找到旋律片段文件: ${options.melodySourceFileName}`,
        },
        { status: 404 },
      )
    }

    await mkdir(generatedDir, { recursive: true })
    tempDir = await mkdtemp(path.join(tmpdir(), "humming-melody-merge-"))

    const melodyPreparedPath = path.join(tempDir, "melody-prepared.wav")
    const stamp = Date.now()
    const outputFileName = `humming-melody-merge-${stamp}.${DEFAULT_OUTPUT_FORMAT}`
    const melodyPreviewFileName = `humming-melody-segment-${stamp}.wav`
    const outputPath = path.join(generatedDir, outputFileName)
    const melodyPreviewPath = path.join(generatedDir, melodyPreviewFileName)

    const introDurationSeconds = await probeDurationSeconds(introPath)
    const melodyPrep = await prepareMelodySegment(
      melodyPath,
      melodyPreparedPath,
      options.targetBpm,
      options.melodySourceBpm,
      options.targetMelodyDurationSeconds,
    )

    let melodyForMergePath = melodyPreparedPath
    let sunoStyleResult: SunoStyleResult | null = null

    if (options.styleMode === "suno-electro") {
      const sunoStyled = await stylizeMelodySegmentWithSuno(
        melodyPreparedPath,
        options.targetBpm,
        options.stylePrompt,
        tempDir,
      )
      melodyForMergePath = sunoStyled.stylizedPreparedPath
      sunoStyleResult = sunoStyled.result
    }

    await concatenateIntroAndMelody(introPath, melodyForMergePath, outputPath)
    await runFfmpeg([
      "-y",
      "-i",
      melodyForMergePath,
      "-ar",
      "44100",
      "-ac",
      "2",
      "-c:a",
      "pcm_s16le",
      melodyPreviewPath,
    ])

    const totalDurationSeconds = await probeDurationSeconds(outputPath)
    const melodyPreparedDurationSeconds = await probeDurationSeconds(melodyPreviewPath)
    const warnings: string[] = []

    if (Math.abs(options.targetBpm - options.melodySourceBpm) > 0.5) {
      warnings.push(`已按 BPM 比率 ${melodyPrep.tempoRatio.toFixed(3)} 对旋律片段做快慢速调整。`)
    }

    if (melodyPrep.sourceDurationSeconds < options.targetMelodyDurationSeconds) {
      warnings.push("原始旋律片段短于目标时长，尾部已自动补齐。")
    }

    return NextResponse.json({
      ok: true,
      intro: {
        fileName: path.basename(introPath),
        url: getPublicUrlForPath(publicDir, introPath),
        durationSeconds: roundSeconds(introDurationSeconds),
      },
      melody: {
        fileName: path.basename(melodyPath),
        url: getPublicUrlForPath(publicDir, melodyPath),
        sourceDurationSeconds: roundSeconds(melodyPrep.sourceDurationSeconds),
        trimmedInputDurationSeconds: roundSeconds(melodyPrep.trimmedInputDurationSeconds),
        preparedDurationSeconds: roundSeconds(melodyPreparedDurationSeconds),
        preparedUrl: `/generated/${melodyPreviewFileName}`,
        sourceBpm: roundSeconds(options.melodySourceBpm),
        targetBpm: roundSeconds(options.targetBpm),
        tempoRatio: Number(melodyPrep.tempoRatio.toFixed(3)),
        styleMode: options.styleMode,
        suno: sunoStyleResult,
      },
      output: {
        fileName: outputFileName,
        url: `/generated/${outputFileName}`,
        totalDurationSeconds: roundSeconds(totalDurationSeconds),
      },
      warnings,
      generatedAt: new Date().toISOString(),
    })
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "30秒拼接生成失败",
      },
      { status: 500 },
    )
  } finally {
    if (tempDir) {
      await rm(tempDir, { recursive: true, force: true })
    }
  }
}
