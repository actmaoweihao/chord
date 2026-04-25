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

interface DrumItemInput {
  id?: string
  name?: string
  style?: string
  bpm?: number
}

interface GenerateRequestBody {
  lyricsText?: unknown
  drumBatch?: unknown
  melodyAudioBase64?: unknown
  melodyMimeType?: unknown
  melodyDurationSec?: unknown
  hummingAudioBase64?: unknown
  hummingMimeType?: unknown
  hummingDurationSec?: unknown
  stylePrompt?: unknown
}

interface GeneratedTrack {
  id: string
  style: string
  title: string
  lyricsExcerpt: string
  melodyConcept: string
  arrangement: string
  audioPreviewUrl: string
}

const MAX_REFERENCE_AUDIO_BYTES = 50 * 1024 * 1024
const MIN_DURATION_SEC = 4
const MAX_DURATION_SEC = 360

function safeLyricsText(value: unknown): string {
  return typeof value === "string" ? value.trim() : ""
}

function safeDrumBatch(value: unknown): DrumItemInput[] {
  if (!Array.isArray(value)) {
    return []
  }

  return value.filter((item) => item && typeof item === "object").map((item) => item as DrumItemInput)
}

function safeNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null
}

function sanitizeBase64(input: unknown): string {
  if (typeof input !== "string") {
    return ""
  }

  const trimmed = input.trim()
  if (!trimmed) {
    return ""
  }

  const withoutPrefix = trimmed.includes(",") ? trimmed.split(",").slice(-1)[0] : trimmed
  return withoutPrefix.replace(/\s+/g, "")
}

function estimateBase64Bytes(base64: string): number {
  if (!base64) {
    return 0
  }

  const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0
  return Math.floor((base64.length * 3) / 4) - padding
}

function getAudioMimeType(input: unknown): string {
  if (typeof input !== "string") {
    return "audio/mpeg"
  }

  if (input.includes("wav")) return "audio/wav"
  if (input.includes("webm")) return "audio/webm"
  if (input.includes("ogg")) return "audio/ogg"
  if (input.includes("mp4") || input.includes("m4a")) return "audio/mp4"
  return "audio/mpeg"
}

function getAudioExtension(mimeType: string): string {
  if (mimeType.includes("wav")) return "wav"
  if (mimeType.includes("webm")) return "webm"
  if (mimeType.includes("ogg")) return "ogg"
  if (mimeType.includes("mp4")) return "m4a"
  return "mp3"
}

function buildLyricsExcerpt(lyricsText: string): string {
  const lines = lyricsText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)

  return lines.length > 0 ? lines.slice(0, 6).join("\n") : "[Verse]\nVocal generated from the input melody."
}

function buildSingableLyricsPrompt(lyricsText: string): string {
  const lines = lyricsText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)

  if (lines.length === 0) {
    return lyricsText
  }

  const verseBlock = lines.join("\n")
  const chorusBlock = lines.slice(0, Math.min(2, lines.length)).join("\n")

  return [
    "[Verse 1]",
    verseBlock,
    "",
    "[Chorus]",
    chorusBlock || verseBlock,
    "",
    "[Verse 2]",
    verseBlock,
    "",
    "[Chorus]",
    chorusBlock || verseBlock,
  ].join("\n")
}

function buildSunoStyle(lyricsText: string, drumBatch: DrumItemInput[], customPrompt: string): string {
  if (customPrompt) {
    return customPrompt.slice(0, 200)
  }

  const styleHint = drumBatch
    .map((item) => item.style || item.name || "")
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 3)
    .join(", ")

  const base = styleHint || "Mandarin guofeng folk-pop, warm acoustic ensemble"
  const phrasing = lyricsText.length > 80 ? "natural storytelling vocal phrasing" : "clear lead vocal"
  return `${base}, female vocal singing full lyrics, preserve original melody contour and rhythm, ${phrasing}`.slice(0, 200)
}

function getTrackAudioUrl(track: SunoTrack): string {
  return track.audioUrl || track.streamAudioUrl || ""
}

function mapSunoTrackToGeneratedTrack(track: SunoTrack, index: number, style: string, lyricsText: string): GeneratedTrack {
  const audioUrl = getTrackAudioUrl(track)
  return {
    id: track.id || `suno-cover-${index + 1}`,
    style: track.tags || style,
    title: track.title || `Suno 加歌词版本 ${index + 1}`,
    lyricsExcerpt: buildLyricsExcerpt(lyricsText),
    melodyConcept: "Suno upload-cover：以输入音频为旋律参考，将用户歌词生成为演唱版本。",
    arrangement: track.modelName ? `model=${track.modelName}` : "model=suno-upload-cover",
    audioPreviewUrl: audioUrl,
  }
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as GenerateRequestBody
    const lyricsText = safeLyricsText(body.lyricsText)
    const drumBatch = safeDrumBatch(body.drumBatch)
    const melodyAudioBase64 = sanitizeBase64(body.melodyAudioBase64 ?? body.hummingAudioBase64)
    const melodyMimeType = getAudioMimeType(body.melodyMimeType ?? body.hummingMimeType)
    const melodyDurationSec = safeNumber(body.melodyDurationSec ?? body.hummingDurationSec)
    const customStylePrompt = typeof body.stylePrompt === "string" ? body.stylePrompt.trim() : ""
    const style = buildSunoStyle(lyricsText, drumBatch, customStylePrompt)
    const singableLyricsPrompt = buildSingableLyricsPrompt(lyricsText)

    if (!lyricsText) {
      return NextResponse.json({ message: "姝岃瘝涓嶈兘涓虹┖" }, { status: 400 })
    }

    if (lyricsText.length < 10 || lyricsText.length > 3000) {
      return NextResponse.json({ message: "姝岃瘝闀垮害闇€瑕佸湪 10 鍒?3000 瀛楃涔嬮棿" }, { status: 400 })
    }

    if (!melodyAudioBase64) {
      return NextResponse.json({ message: "鏃嬪緥闊抽涓嶈兘涓虹┖" }, { status: 400 })
    }

    const approxAudioBytes = estimateBase64Bytes(melodyAudioBase64)
    if (approxAudioBytes > MAX_REFERENCE_AUDIO_BYTES) {
      return NextResponse.json({ message: "鏃嬪緥闊抽杩囧ぇ锛屾渶澶ф敮鎸?50MB" }, { status: 400 })
    }

    if (melodyDurationSec !== null && (melodyDurationSec < MIN_DURATION_SEC || melodyDurationSec > MAX_DURATION_SEC)) {
      return NextResponse.json({ message: "旋律音频时长需要在 4 秒到 6 分钟之间" }, { status: 400 })
    }

    const ossConfig = resolveRainOssConfigFromEnv()
    if (!ossConfig) {
      return NextResponse.json({ message: "鏈厤缃?OSS锛孲uno upload-cover 闇€瑕佸叕缃戝彲璁块棶鐨?uploadUrl" }, { status: 500 })
    }

    const sunoConfig = resolveSunoApiConfigFromEnv()
    if (!sunoConfig.enabled) {
      return NextResponse.json({ message: "鏈厤缃?Suno API Key锛岃璁剧疆 SUNO_API_KEY" }, { status: 500 })
    }

    const audioBuffer = Buffer.from(melodyAudioBase64, "base64")
    const ext = getAudioExtension(melodyMimeType)
    const referenceFile = new File([new Uint8Array(audioBuffer)], `melody-reference.${ext}`, {
      type: melodyMimeType,
    })
    const uploaded = await uploadAudioToRainOss(ossConfig, referenceFile, "xiaobai-create/suno-cover/input")

    const submitResult = await submitUploadCoverTask(sunoConfig, {
      uploadUrl: uploaded.url,
      customMode: true,
      instrumental: false,
      model: sunoConfig.defaultModel,
      callBackUrl: sunoConfig.callbackUrl,
      prompt: singableLyricsPrompt,
      style,
      title: `LyricsCover-${Date.now()}`,
      negativeTags: "new melody, unrelated melody, spoken word, rap, whisper, instrumental only, humming only",
      vocalGender: "f",
      audioWeight: 0.88,
      styleWeight: 0.42,
      weirdnessConstraint: 0.16,
    })

    if (!submitResult.taskId) {
      return NextResponse.json(
        {
          message: "Suno upload-cover 鏈繑鍥?taskId",
          raw: submitResult.raw,
        },
        { status: 502 },
      )
    }

    const pollResult = await pollSunoTaskUntilDone(sunoConfig, submitResult.taskId, {
      intervalMs: 5000,
      maxAttempts: 36,
    })

    const status = pollResult.status.toUpperCase()
    const success = isSunoFinalSuccessStatus(status) && pollResult.tracks.some((track) => getTrackAudioUrl(track))
    const failed = isSunoFinalFailedStatus(status)

    if (!success) {
      return NextResponse.json(
        {
          message: pollResult.timedOut
            ? "Suno 任务仍在处理中，请稍后用 taskId 查询"
            : pollResult.errorMessage || (failed ? "Suno 任务失败" : "Suno 暂未返回可试听音频"),
          provider: "suno-upload-cover",
          usedRealApi: true,
          taskId: submitResult.taskId,
          status,
          errorCode: pollResult.errorCode,
          errorMessage: pollResult.errorMessage,
          tracks: pollResult.tracks,
        },
        { status: pollResult.timedOut ? 202 : 502 },
      )
    }

    const tracks = pollResult.tracks
      .filter((track) => getTrackAudioUrl(track))
      .slice(0, 4)
      .map((track, index) => mapSunoTrackToGeneratedTrack(track, index, style, lyricsText))

    return NextResponse.json({
      provider: "suno-upload-cover",
      usedRealApi: true,
      taskId: submitResult.taskId,
      status,
      inputSummary: {
        lyricsLength: lyricsText.length,
        effectiveLyricsLength: singableLyricsPrompt.length,
        drumCount: drumBatch.length,
        melodyDurationSec: melodyDurationSec ?? null,
        uploadUrl: uploaded.url,
        style,
        pollAttempts: pollResult.attempts,
      },
      tracks,
    })
  } catch (error) {
    console.error("suno upload-cover generate error:", error)
    return NextResponse.json(
      { message: error instanceof Error ? error.message : "Suno 鐢熸垚鏈嶅姟寮傚父" },
      { status: 500 },
    )
  }
}

