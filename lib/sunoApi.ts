import http from "http"
import https from "https"
import { spawn } from "child_process"

interface SunoApiConfig {
  apiKey: string
  baseUrl: string
  callbackUrl: string
  defaultModel: string
  enabled: boolean
  warnings: string[]
}

interface SubmitUploadExtendInput {
  uploadUrl: string
  model: string
  callBackUrl: string
  defaultParamFlag: boolean
  instrumental: boolean
  title: string
  style: string
  prompt?: string
  continueAt?: number
  negativeTags?: string
  audioWeight?: number
}

interface SubmitUploadExtendResult {
  ok: boolean
  taskId?: string
  raw: unknown
}

interface SubmitUploadCoverInput {
  uploadUrl: string
  customMode: boolean
  instrumental: boolean
  model: string
  callBackUrl: string
  prompt: string
  style: string
  title: string
  negativeTags?: string
  vocalGender?: "m" | "f"
  styleWeight?: number
  weirdnessConstraint?: number
  audioWeight?: number
}

interface SubmitUploadCoverResult {
  ok: boolean
  taskId?: string
  raw: unknown
}

export interface SunoTrack {
  id?: string
  audioUrl?: string
  streamAudioUrl?: string
  imageUrl?: string
  title?: string
  tags?: string
  duration?: number
  sourceAudioUrl?: string
  modelName?: string
}

export interface SunoTaskSnapshot {
  ok: boolean
  taskId: string
  status: string
  tracks: SunoTrack[]
  errorCode?: string
  errorMessage?: string
  raw: unknown
}

interface PollTaskInput {
  intervalMs?: number
  maxAttempts?: number
}

interface PollTaskResult extends SunoTaskSnapshot {
  attempts: number
  timedOut: boolean
}

function trimEnv(name: string): string {
  return (process.env[name] || "").trim()
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

function pickString(input: unknown): string {
  return typeof input === "string" ? input.trim() : ""
}

function pickNumber(input: unknown): number | undefined {
  const n = Number(input)
  if (!Number.isFinite(n)) return undefined
  return n
}

function normalizeSunoTrack(raw: unknown): SunoTrack {
  if (!raw || typeof raw !== "object") return {}
  const row = raw as Record<string, unknown>
  return {
    id: pickString(row.id),
    audioUrl: pickString(row.audioUrl) || pickString(row.audio_url),
    streamAudioUrl: pickString(row.streamAudioUrl) || pickString(row.stream_audio_url),
    imageUrl: pickString(row.imageUrl) || pickString(row.image_url),
    title: pickString(row.title),
    tags: pickString(row.tags),
    duration: pickNumber(row.duration),
    sourceAudioUrl: pickString(row.sourceAudioUrl) || pickString(row.source_audio_url),
    modelName: pickString(row.modelName) || pickString(row.model_name),
  }
}

function extractTracks(payload: unknown): SunoTrack[] {
  if (!payload || typeof payload !== "object") return []
  const root = payload as Record<string, unknown>
  const data = (root.data || {}) as Record<string, unknown>
  const response = (data.response || {}) as Record<string, unknown>
  const responseSunoData = response.sunoData || response.suno_data
  const dataSunoData = data.sunoData || data.suno_data
  const callbackData = data.data
  const sourceArray = [responseSunoData, dataSunoData, callbackData].find(Array.isArray)
  if (!sourceArray || !Array.isArray(sourceArray)) return []

  return sourceArray
    .map((item) => normalizeSunoTrack(item))
    .filter((track) => Boolean(track.audioUrl || track.id))
}

function normalizeStatus(status: string): string {
  return status.trim().toUpperCase()
}

function requestJsonWithNode<T>(
  url: string,
  init: RequestInit,
): Promise<{ statusCode: number; payload: T }> {
  return new Promise((resolve, reject) => {
    const target = new URL(url)
    const body =
      typeof init.body === "string" || Buffer.isBuffer(init.body)
        ? init.body
        : init.body
          ? String(init.body)
          : undefined
    const headers: Record<string, string | number> = {}

    Object.entries((init.headers || {}) as Record<string, string>).forEach(([key, value]) => {
      headers[key] = value
    })

    if (body && !Object.keys(headers).some((key) => key.toLowerCase() === "content-length")) {
      headers["Content-Length"] = Buffer.byteLength(body)
    }

    const transport = target.protocol === "http:" ? http : https
    const request = transport.request(
      {
        protocol: target.protocol,
        hostname: target.hostname,
        port: target.port || (target.protocol === "http:" ? 80 : 443),
        path: `${target.pathname}${target.search}`,
        method: init.method || "GET",
        headers,
        family: 4,
        timeout: 90000,
      },
      (response) => {
        const chunks: Buffer[] = []

        response.on("data", (chunk) => {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
        })
        response.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8")
          try {
            resolve({
              statusCode: response.statusCode || 0,
              payload: (text ? JSON.parse(text) : {}) as T,
            })
          } catch {
            resolve({
              statusCode: response.statusCode || 0,
              payload: { raw: text } as T,
            })
          }
        })
      },
    )

    request.on("timeout", () => {
      request.destroy(new Error(`Suno API request timed out: ${url}`))
    })
    request.on("error", reject)

    if (body) {
      request.write(body)
    }
    request.end()
  })
}

function requestJsonWithCurl<T>(
  url: string,
  init: RequestInit,
): Promise<{ statusCode: number; payload: T }> {
  return new Promise((resolve, reject) => {
    const body =
      typeof init.body === "string" || Buffer.isBuffer(init.body)
        ? init.body
        : init.body
          ? String(init.body)
          : ""
    const curlBin = process.platform === "win32" ? "curl.exe" : "curl"
    const args = ["-sS", "-X", init.method || "GET", "--max-time", "180", url]

    Object.entries((init.headers || {}) as Record<string, string>).forEach(([key, value]) => {
      args.push("-H", `${key}: ${value}`)
    })

    if (body) {
      args.push("--data-binary", "@-")
    }

    args.push("-w", "\n__HTTP_STATUS__:%{http_code}")

    const child = spawn(curlBin, args, {
      stdio: ["pipe", "pipe", "pipe"],
    })
    const stdout: Buffer[] = []
    const stderr: Buffer[] = []

    child.stdout.on("data", (chunk) => {
      stdout.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
    })
    child.stderr.on("data", (chunk) => {
      stderr.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
    })
    child.on("error", reject)
    child.on("close", (code) => {
      const errorText = Buffer.concat(stderr).toString("utf8").trim()
      const output = Buffer.concat(stdout).toString("utf8")

      if (code !== 0) {
        reject(new Error(`curl failed(${code}): ${errorText || output.slice(0, 300)}`))
        return
      }

      const marker = "\n__HTTP_STATUS__:"
      const markerIndex = output.lastIndexOf(marker)
      if (markerIndex < 0) {
        reject(new Error(`curl response missing status marker: ${output.slice(0, 300)}`))
        return
      }

      const text = output.slice(0, markerIndex)
      const statusCode = Number(output.slice(markerIndex + marker.length).trim())

      try {
        resolve({
          statusCode,
          payload: (text ? JSON.parse(text) : {}) as T,
        })
      } catch {
        resolve({
          statusCode,
          payload: { raw: text } as T,
        })
      }
    })

    if (body) {
      child.stdin.write(body)
    }
    child.stdin.end()
  })
}

export function isSunoFinalSuccessStatus(status: string): boolean {
  const normalized = normalizeStatus(status)
  return normalized === "SUCCESS" || normalized === "FIRST_SUCCESS"
}

export function isSunoFinalFailedStatus(status: string): boolean {
  const normalized = normalizeStatus(status)
  return [
    "CREATE_TASK_FAILED",
    "GENERATE_AUDIO_FAILED",
    "CALLBACK_EXCEPTION",
    "SENSITIVE_WORD_ERROR",
    "FAILED",
    "ERROR",
  ].includes(normalized)
}

export function resolveSunoApiConfigFromEnv(): SunoApiConfig {
  const apiKey =
    trimEnv("SUNO_API_KEY") ||
    trimEnv("SUNOAPI_API_KEY") ||
    trimEnv("SUNO_API_TOKEN")

  const baseUrl = (trimEnv("SUNO_API_BASE_URL") || "https://api.sunoapi.org").replace(/\/+$/, "")
  const callbackUrl = trimEnv("SUNO_CALLBACK_URL") || "https://example.com/suno-callback"
  const defaultModel = trimEnv("SUNO_MODEL") || trimEnv("SUNO_UPLOAD_EXTEND_MODEL") || "V5"

  const warnings: string[] = []
  if (!trimEnv("SUNO_CALLBACK_URL")) {
    warnings.push("未配置 SUNO_CALLBACK_URL，当前使用占位回调 URL（建议尽快配置真实回调地址）。")
  }

  return {
    apiKey,
    baseUrl,
    callbackUrl,
    defaultModel,
    enabled: Boolean(apiKey),
    warnings,
  }
}

async function sunoRequest<T>(
  config: SunoApiConfig,
  path: string,
  init: RequestInit,
): Promise<T> {
  const requestInit = {
    ...init,
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      ...(init.headers || {}),
    },
  }
  let statusCode: number
  let payload: T

  try {
    const result = await requestJsonWithCurl<T>(`${config.baseUrl}${path}`, requestInit)
    statusCode = result.statusCode
    payload = result.payload
  } catch {
    const result = await requestJsonWithNode<T>(`${config.baseUrl}${path}`, requestInit)
    statusCode = result.statusCode
    payload = result.payload
  }

  if (statusCode < 200 || statusCode >= 300) {
    const text = typeof payload === "object" ? JSON.stringify(payload).slice(0, 280) : String(payload)
    throw new Error(`Suno API 请求失败(${statusCode}): ${text}`)
  }
  return payload
}

export async function submitUploadExtendTask(
  config: SunoApiConfig,
  input: SubmitUploadExtendInput,
): Promise<SubmitUploadExtendResult> {
  const payload = await sunoRequest<Record<string, unknown>>(config, "/api/v1/generate/upload-extend", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(input),
  })

  const code = Number(payload.code ?? -1)
  const data = (payload.data || {}) as Record<string, unknown>
  const taskId = pickString(data.taskId || data.task_id)

  if (code !== 200) {
    const msg = pickString(payload.msg) || "unknown"
    throw new Error(`Suno upload-extend 返回异常: code=${code}, msg=${msg}`)
  }

  return {
    ok: Boolean(taskId),
    taskId,
    raw: payload,
  }
}

export async function submitUploadCoverTask(
  config: SunoApiConfig,
  input: SubmitUploadCoverInput,
): Promise<SubmitUploadCoverResult> {
  const payload = await sunoRequest<Record<string, unknown>>(config, "/api/v1/generate/upload-cover", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(input),
  })

  const code = Number(payload.code ?? -1)
  const data = (payload.data || {}) as Record<string, unknown>
  const taskId = pickString(data.taskId || data.task_id)

  if (code !== 200) {
    const msg = pickString(payload.msg) || "unknown"
    throw new Error(`Suno upload-cover 返回异常: code=${code}, msg=${msg}`)
  }

  return {
    ok: Boolean(taskId),
    taskId,
    raw: payload,
  }
}

export async function getSunoTaskDetails(
  config: SunoApiConfig,
  taskId: string,
): Promise<SunoTaskSnapshot> {
  const query = new URLSearchParams({ taskId }).toString()
  const payload = await sunoRequest<Record<string, unknown>>(
    config,
    `/api/v1/generate/record-info?${query}`,
    {
      method: "GET",
    },
  )

  const code = Number(payload.code ?? -1)
  const data = (payload.data || {}) as Record<string, unknown>
  const status = pickString(data.status) || (code === 200 ? "PENDING" : "ERROR")
  const errorCode = pickString(data.errorCode || data.error_code)
  const errorMessage = pickString(data.errorMessage || data.error_message || payload.msg)
  const normalizedTaskId = pickString(data.taskId || data.task_id) || taskId

  return {
    ok: code === 200,
    taskId: normalizedTaskId,
    status,
    tracks: extractTracks(payload),
    errorCode: errorCode || undefined,
    errorMessage: errorMessage || undefined,
    raw: payload,
  }
}

export async function pollSunoTaskUntilDone(
  config: SunoApiConfig,
  taskId: string,
  input: PollTaskInput = {},
): Promise<PollTaskResult> {
  const maxAttempts = Math.max(1, Math.floor(input.maxAttempts ?? 24))
  const intervalMs = Math.max(1000, Math.floor(input.intervalMs ?? 5000))
  let latest: SunoTaskSnapshot | null = null

  for (let index = 1; index <= maxAttempts; index += 1) {
    latest = await getSunoTaskDetails(config, taskId)
    const status = latest.status
    const hasTracks = latest.tracks.length > 0

    if (isSunoFinalSuccessStatus(status) || (status.toUpperCase() === "FIRST_SUCCESS" && hasTracks)) {
      return {
        ...latest,
        attempts: index,
        timedOut: false,
      }
    }

    if (isSunoFinalFailedStatus(status)) {
      return {
        ...latest,
        attempts: index,
        timedOut: false,
      }
    }

    if (index < maxAttempts) {
      await sleep(intervalMs)
    }
  }

  if (!latest) {
    latest = {
      ok: false,
      taskId,
      status: "PENDING",
      tracks: [],
      errorCode: "POLL_EMPTY",
      errorMessage: "未获取到任务状态",
      raw: null,
    }
  }

  return {
    ...latest,
    attempts: maxAttempts,
    timedOut: true,
  }
}

