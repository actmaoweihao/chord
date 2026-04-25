interface MiniMaxConfig {
  apiKey: string
  baseUrl: string
  musicModel: string
  coverModel: string
  enabled: boolean
}

interface MiniMaxMusicResult {
  ok: boolean
  provider: "minimax"
  audioUrl?: string
  traceId?: string
  model: string
  mode: "cover" | "text2music"
  prompt: string
  lyricsUsed?: string
  warnings: string[]
  raw?: unknown
}

type MiniMaxStemRole = "melody" | "chords"

interface MiniMaxStemResult {
  ok: boolean
  provider: "minimax"
  role: MiniMaxStemRole
  audioUrl?: string
  traceId?: string
  model: string
  mode: "cover" | "text2music"
  prompt: string
  lyricsUsed?: string
  warnings: string[]
  raw?: unknown
}

interface GenerateMiniMaxMusicInput {
  prompt: string
  fallbackLyrics: string
  referenceAudioUrl?: string
  quickMode?: boolean
  targetSeconds?: number
}

interface GenerateMiniMaxStemInput {
  role: MiniMaxStemRole
  prompt: string
  referenceAudioUrl?: string
  targetSeconds?: number
  fallbackLyrics?: string
}

function trimEnv(name: string): string {
  return (process.env[name] || "").trim()
}

export function resolveMiniMaxConfigFromEnv(): MiniMaxConfig {
  const apiKey =
    trimEnv("MINIMAX_API_KEY") ||
    trimEnv("MINI_MAX_API_KEY") ||
    trimEnv("MINI_MAX_API")
  const baseUrl = trimEnv("MINIMAX_BASE_URL") || "https://api.minimaxi.com"
  const musicModel = trimEnv("MINIMAX_MUSIC_MODEL") || "music-2.6-free"
  const coverModel = trimEnv("MINIMAX_COVER_MODEL") || "music-cover-free"

  return {
    apiKey,
    baseUrl: baseUrl.replace(/\/+$/, ""),
    musicModel,
    coverModel,
    enabled: Boolean(apiKey),
  }
}

async function minimaxPost<T>(
  config: MiniMaxConfig,
  path: string,
  payload: Record<string, unknown>,
): Promise<T> {
  const response = await fetch(`${config.baseUrl}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify(payload),
  })

  const data = (await response.json()) as T
  if (!response.ok) {
    const message = typeof data === "object" ? JSON.stringify(data).slice(0, 300) : String(data)
    throw new Error(`MiniMax请求失败(${response.status}): ${message}`)
  }
  return data
}

function getBaseRespStatus(payload: unknown): { code: number; msg: string } {
  if (!payload || typeof payload !== "object") return { code: -1, msg: "invalid payload" }
  const anyPayload = payload as Record<string, unknown>
  const baseResp = (anyPayload.base_resp || {}) as Record<string, unknown>
  return {
    code: Number(baseResp.status_code ?? -1),
    msg: String(baseResp.status_msg ?? "unknown"),
  }
}

function extractAudioUrl(payload: unknown): string | undefined {
  if (!payload || typeof payload !== "object") return undefined
  const data = (payload as Record<string, unknown>).data
  if (!data || typeof data !== "object") return undefined
  const audio = (data as Record<string, unknown>).audio
  if (typeof audio === "string" && /^https?:\/\//i.test(audio)) {
    return audio
  }
  return undefined
}

function buildStemPrompt(basePrompt: string, role: MiniMaxStemRole, targetSeconds: number): string {
  const rolePrompt =
    role === "melody"
      ? "只保留清晰主旋律，尽量弱化鼓组、低频与铺底，主句在前4秒出现。"
      : "只保留和弦/铺底伴奏，避免明显主旋律和抢拍鼓点，和声稳定简洁。"
  return `${basePrompt}。${rolePrompt}。总时长控制在${targetSeconds}秒内。`
}

async function generateWithCoverPath(
  config: MiniMaxConfig,
  prompt: string,
  referenceAudioUrl: string,
  fallbackLyrics: string,
): Promise<{
  ok: true
  audioUrl?: string
  traceId?: string
  model: string
  mode: "cover"
  lyricsUsed: string
  raw: unknown
}> {
  const preprocess = await minimaxPost<Record<string, unknown>>(
    config,
    "/v1/music_cover_preprocess",
    {
      model: "music-cover",
      audio_url: referenceAudioUrl,
    },
  )
  const preprocessStatus = getBaseRespStatus(preprocess)
  if (preprocessStatus.code !== 0) {
    throw new Error(`preprocess失败: ${preprocessStatus.msg}`)
  }

  const coverFeatureId = String((preprocess as Record<string, unknown>).cover_feature_id || "")
  const formattedLyrics = String((preprocess as Record<string, unknown>).formatted_lyrics || "").trim()
  const lyricsUsed = formattedLyrics || fallbackLyrics

  const coverResp = await minimaxPost<Record<string, unknown>>(
    config,
    "/v1/music_generation",
    {
      model: config.coverModel,
      prompt,
      lyrics: lyricsUsed,
      cover_feature_id: coverFeatureId,
      stream: false,
      output_format: "url",
      audio_setting: {
        format: "mp3",
        sample_rate: 44100,
        bitrate: 256000,
      },
    },
  )

  const status = getBaseRespStatus(coverResp)
  if (status.code !== 0) {
    throw new Error(`music_generation(cover)失败: ${status.msg}`)
  }

  return {
    ok: true,
    audioUrl: extractAudioUrl(coverResp),
    traceId: String((coverResp as Record<string, unknown>).trace_id || ""),
    model: config.coverModel,
    mode: "cover",
    lyricsUsed,
    raw: coverResp,
  }
}

async function generateWithTextPath(
  config: MiniMaxConfig,
  prompt: string,
): Promise<{
  ok: true
  audioUrl?: string
  traceId?: string
  model: string
  mode: "text2music"
  raw: unknown
}> {
  const textResp = await minimaxPost<Record<string, unknown>>(
    config,
    "/v1/music_generation",
    {
      model: config.musicModel,
      prompt,
      is_instrumental: true,
      stream: false,
      output_format: "url",
      audio_setting: {
        format: "mp3",
        sample_rate: 44100,
        bitrate: 256000,
      },
    },
  )

  const status = getBaseRespStatus(textResp)
  if (status.code !== 0) {
    throw new Error(`music_generation(text2music)失败: ${status.msg}`)
  }

  return {
    ok: true,
    audioUrl: extractAudioUrl(textResp),
    traceId: String((textResp as Record<string, unknown>).trace_id || ""),
    model: config.musicModel,
    mode: "text2music",
    raw: textResp,
  }
}

export async function generateMusicWithMiniMax(
  input: GenerateMiniMaxMusicInput,
): Promise<MiniMaxMusicResult> {
  const config = resolveMiniMaxConfigFromEnv()
  if (!config.enabled) {
    return {
      ok: false,
      provider: "minimax",
      model: config.musicModel,
      mode: "text2music",
      prompt: input.prompt,
      warnings: ["未配置 MiniMax API Key，已跳过 MiniMax 调用。"],
    }
  }

  const warnings: string[] = []
  const targetSeconds = Math.max(8, Math.min(30, input.targetSeconds ?? 12))
  const quickMode = input.quickMode ?? true

  if (quickMode) {
    const quickResp = await minimaxPost<Record<string, unknown>>(
      config,
      "/v1/music_generation",
      {
        model: config.musicModel,
        prompt:
          `${input.prompt}。生成一段短音乐，控制在${targetSeconds}秒以内，前奏尽量短，快速进入主旋律。`,
        is_instrumental: true,
        stream: false,
        output_format: "url",
        audio_setting: {
          format: "mp3",
          sample_rate: 44100,
          bitrate: 128000,
        },
      },
    )
    const status = getBaseRespStatus(quickResp)
    if (status.code !== 0) {
      throw new Error(`music_generation(quick)失败: ${status.msg}`)
    }

    const audioUrl = extractAudioUrl(quickResp)
    if (!audioUrl) {
      warnings.push("MiniMax 返回了非 URL 音频格式（可能是 hex），前端无法直接试听。")
    }

    return {
      ok: true,
      provider: "minimax",
      audioUrl,
      traceId: String((quickResp as Record<string, unknown>).trace_id || ""),
      model: config.musicModel,
      mode: "text2music",
      prompt: input.prompt,
      warnings,
      raw: quickResp,
    }
  }

  if (input.referenceAudioUrl) {
    try {
      const coverResult = await generateWithCoverPath(
        config,
        input.prompt,
        input.referenceAudioUrl,
        input.fallbackLyrics,
      )
      const audioUrl = coverResult.audioUrl
      if (!audioUrl) {
        warnings.push("MiniMax 返回了非 URL 音频格式（可能是 hex），前端无法直接试听。")
      }

      return {
        ok: true,
        provider: "minimax",
        audioUrl,
        traceId: coverResult.traceId,
        model: coverResult.model,
        mode: coverResult.mode,
        prompt: input.prompt,
        lyricsUsed: coverResult.lyricsUsed,
        warnings,
        raw: coverResult.raw,
      }
    } catch (error) {
      warnings.push(
        `参考音频翻唱链路失败，自动回退文本生成: ${
          error instanceof Error ? error.message : "unknown error"
        }`,
      )
    }
  }

  const textResult = await generateWithTextPath(config, input.prompt)
  const audioUrl = textResult.audioUrl
  if (!audioUrl) {
    warnings.push("MiniMax 返回了非 URL 音频格式（可能是 hex），前端无法直接试听。")
  }

  return {
    ok: true,
    provider: "minimax",
    audioUrl,
    traceId: textResult.traceId,
    model: textResult.model,
    mode: textResult.mode,
    prompt: input.prompt,
    warnings,
    raw: textResult.raw,
  }
}

export async function generateStemLayerWithMiniMax(
  input: GenerateMiniMaxStemInput,
): Promise<MiniMaxStemResult> {
  const config = resolveMiniMaxConfigFromEnv()
  const targetSeconds = Math.max(8, Math.min(30, input.targetSeconds ?? 30))
  const stemPrompt = buildStemPrompt(input.prompt, input.role, targetSeconds)
  const fallbackLyrics =
    input.fallbackLyrics || "la la la, keep rhythm stable, instrumental-friendly melodic phrasing."

  if (!config.enabled) {
    return {
      ok: false,
      provider: "minimax",
      role: input.role,
      model: config.musicModel,
      mode: "text2music",
      prompt: stemPrompt,
      warnings: ["未配置 MiniMax API Key，已跳过 MiniMax 调用。"],
    }
  }

  const warnings: string[] = []

  if (input.referenceAudioUrl) {
    try {
      const coverResult = await generateWithCoverPath(
        config,
        stemPrompt,
        input.referenceAudioUrl,
        fallbackLyrics,
      )
      if (!coverResult.audioUrl) {
        warnings.push("MiniMax 返回了非 URL 音频格式（可能是 hex），前端无法直接试听。")
      }
      return {
        ok: true,
        provider: "minimax",
        role: input.role,
        audioUrl: coverResult.audioUrl,
        traceId: coverResult.traceId,
        model: coverResult.model,
        mode: coverResult.mode,
        prompt: stemPrompt,
        lyricsUsed: coverResult.lyricsUsed,
        warnings,
        raw: coverResult.raw,
      }
    } catch (error) {
      warnings.push(
        `参考音频分轨生成失败，自动回退文本生成: ${
          error instanceof Error ? error.message : "unknown error"
        }`,
      )
    }
  } else {
    warnings.push("缺少参考音频 URL，已直接回退文本分轨生成。")
  }

  const textResult = await generateWithTextPath(config, stemPrompt)
  if (!textResult.audioUrl) {
    warnings.push("MiniMax 返回了非 URL 音频格式（可能是 hex），前端无法直接试听。")
  }

  return {
    ok: true,
    provider: "minimax",
    role: input.role,
    audioUrl: textResult.audioUrl,
    traceId: textResult.traceId,
    model: textResult.model,
    mode: textResult.mode,
    prompt: stemPrompt,
    warnings,
    raw: textResult.raw,
  }
}
