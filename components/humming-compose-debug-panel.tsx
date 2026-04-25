"use client"

import { useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"

type ApiResult = {
  ok: boolean
  pipelineVersion?: string
  requestId?: string
  error?: string
  strictProfile?: {
    targetSeconds: number
    strictBeat: boolean
    bpm: number
    durationControl?: "model-only" | "model-plus-post-mix" | "template-pipeline"
  }
  assets?: {
    humming?: { fileName: string; url: string }
    beat?: { fileName: string; url: string }
    warnings: string[]
  }
  template?: {
    ok: boolean
    engine: string
    key: string
    mode: "major" | "minor"
    style: string
    description: string
    promptUsed: string
    arrangement: {
      bars: number
      beatsPerChord: number
      progression: string[]
      previewEvents: Array<{
        index: number
        chord: string
        startSec: number
        durationSec: number
      }>
    }
  }
  postMix?: {
    ok: boolean
    targetSeconds: number
    beatLabel: string
    tunedHummingUrl?: string
    chordBedUrl?: string
    beatAlignedUrl?: string
    mixedAudioUrl?: string
    warnings: string[]
  } | null
  debug?: {
    templateSelectedBy?: string
    templateStyle?: string
    hasTemplate?: boolean
    hasPostMix?: boolean
  }
}

type HummingComposeDebugPanelProps = {
  presetBeatFile?: File | null
  presetBeatLabel?: string
}

function getSupportedRecordingMimeType() {
  if (typeof MediaRecorder === "undefined") return ""
  const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"]
  return candidates.find((type) => MediaRecorder.isTypeSupported(type)) ?? ""
}

function getAudioExtension(mimeType: string) {
  if (mimeType.includes("mp4")) return "m4a"
  if (mimeType.includes("ogg")) return "ogg"
  if (mimeType.includes("wav")) return "wav"
  return "webm"
}

function formatSeconds(totalSeconds: number) {
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`
}

const DEFAULT_COMPOSE_PROMPT =
  "把我的哼唱整理成约1分钟的好听流行段落：主旋律清晰、和弦自然、结构完整，最后叠上节拍。"

export function HummingComposeDebugPanel({
  presetBeatFile = null,
  presetBeatLabel = "",
}: HummingComposeDebugPanelProps) {
  const [hummingFile, setHummingFile] = useState<File | null>(null)
  const [bpm, setBpm] = useState(110)
  const [recordingState, setRecordingState] = useState<"idle" | "recording" | "ready">("idle")
  const [recordedFile, setRecordedFile] = useState<File | null>(null)
  const [recordedAudioUrl, setRecordedAudioUrl] = useState("")
  const [recordingElapsedSec, setRecordingElapsedSec] = useState(0)
  const [recordingError, setRecordingError] = useState("")
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState("")
  const [result, setResult] = useState<ApiResult | null>(null)
  const [prompt, setPrompt] = useState(DEFAULT_COMPOSE_PROMPT)

  const mediaRecorderRef = useRef<MediaRecorder | null>(null)
  const mediaStreamRef = useRef<MediaStream | null>(null)
  const recordingChunksRef = useRef<Blob[]>([])
  const recordingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const recordedAudioUrlRef = useRef("")

  useEffect(() => {
    return () => {
      if (recordingTimerRef.current) {
        clearInterval(recordingTimerRef.current)
      }
      mediaRecorderRef.current?.stream.getTracks().forEach((track) => track.stop())
      mediaStreamRef.current?.getTracks().forEach((track) => track.stop())
      if (recordedAudioUrlRef.current) {
        URL.revokeObjectURL(recordedAudioUrlRef.current)
      }
    }
  }, [])

  const clearRecordingTimer = () => {
    if (!recordingTimerRef.current) return
    clearInterval(recordingTimerRef.current)
    recordingTimerRef.current = null
  }

  const updateRecordedAudioUrl = (nextUrl: string) => {
    recordedAudioUrlRef.current = nextUrl
    setRecordedAudioUrl(nextUrl)
  }

  const handleStartRecording = async () => {
    setRecordingError("")

    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setRecordingError("当前浏览器不支持麦克风录音")
      return
    }
    if (typeof MediaRecorder === "undefined") {
      setRecordingError("当前浏览器不支持 MediaRecorder")
      return
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const mimeType = getSupportedRecordingMimeType()
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined)

      recordingChunksRef.current = []
      mediaStreamRef.current = stream
      mediaRecorderRef.current = recorder

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          recordingChunksRef.current.push(event.data)
        }
      }

      recorder.onstop = () => {
        clearRecordingTimer()
        stream.getTracks().forEach((track) => track.stop())

        const finalMimeType = recorder.mimeType || mimeType || "audio/webm"
        const blob = new Blob(recordingChunksRef.current, { type: finalMimeType })
        const extension = getAudioExtension(finalMimeType)
        const file = new File([blob], `humming-recording-${Date.now()}.${extension}`, {
          type: finalMimeType,
        })

        if (recordedAudioUrlRef.current) {
          URL.revokeObjectURL(recordedAudioUrlRef.current)
        }

        setRecordedFile(file)
        updateRecordedAudioUrl(URL.createObjectURL(file))
        setRecordingState("ready")
        mediaRecorderRef.current = null
        mediaStreamRef.current = null
      }

      setRecordedFile(null)
      if (recordedAudioUrlRef.current) {
        URL.revokeObjectURL(recordedAudioUrlRef.current)
        updateRecordedAudioUrl("")
      }
      setRecordingElapsedSec(0)
      setRecordingState("recording")
      recorder.start()
      recordingTimerRef.current = setInterval(() => {
        setRecordingElapsedSec((seconds) => seconds + 1)
      }, 1000)
    } catch (error) {
      setRecordingError(error instanceof Error ? error.message : "麦克风授权或录音失败")
      setRecordingState("idle")
      mediaStreamRef.current?.getTracks().forEach((track) => track.stop())
      mediaStreamRef.current = null
    }
  }

  const handleStopRecording = () => {
    const recorder = mediaRecorderRef.current
    if (!recorder || recorder.state === "inactive") return
    recorder.stop()
  }

  const handleUseRecordingAsHumming = () => {
    if (!recordedFile) return
    setHummingFile(recordedFile)
  }

  const handleGenerate = async () => {
    setErrorMessage("")
    setResult(null)

    if (!hummingFile) {
      setErrorMessage("请先准备哼唱音频")
      return
    }
    if (!presetBeatFile) {
      setErrorMessage("请先在 2 区内置 Beat 库中点击“设为当前 Beat”")
      return
    }

    try {
      setIsSubmitting(true)
      const formData = new FormData()
      formData.append("hummingFile", hummingFile)
      formData.append("beatFile", presetBeatFile)
      formData.append("beatLabel", presetBeatLabel || presetBeatFile.name)
      formData.append("prompt", prompt)
      formData.append("bpm", String(Math.max(60, Math.min(220, bpm))))

      const response = await fetch("/api/debug/humming-compose", {
        method: "POST",
        body: formData,
      })
      const payload = (await response.json()) as ApiResult
      if (!response.ok || !payload.ok) {
        throw new Error(payload.error || `请求失败(${response.status})`)
      }
      setResult(payload)
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "请求失败")
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <>
      <div className="mb-6 rounded-lg border border-purple-100 bg-purple-50/70 p-6 shadow-sm">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_auto] lg:items-center">
          <div>
            <p className="font-medium text-gray-800">0) 录音与保存</p>
            <p className="mt-1 text-xs text-gray-500">
              录一段哼唱，停止后可试听、下载保存，也可以直接填入下面的哼唱音频。
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button
                type="button"
                onClick={handleStartRecording}
                disabled={recordingState === "recording"}
                className="bg-red-600 hover:bg-red-700"
              >
                {recordingState === "recording"
                  ? `录音中 ${formatSeconds(recordingElapsedSec)}`
                  : "开始录音"}
              </Button>
              <Button
                type="button"
                onClick={handleStopRecording}
                disabled={recordingState !== "recording"}
                variant="outline"
              >
                停止录音
              </Button>
              {recordedFile && recordedAudioUrl && (
                <a
                  href={recordedAudioUrl}
                  download={recordedFile.name}
                  className="inline-flex h-10 items-center rounded-md border border-gray-300 bg-white px-4 text-sm font-medium text-gray-800 hover:bg-gray-50"
                >
                  保存到本地
                </a>
              )}
            </div>
            {recordingError && <p className="mt-2 text-sm text-red-600">{recordingError}</p>}
          </div>

          {recordedFile && (
            <div className="min-w-0 rounded-md border bg-white p-3 lg:w-[420px]">
              <p className="mb-2 truncate text-xs text-gray-500">
                {recordedFile.name} ({Math.round(recordedFile.size / 1024)} KB)
              </p>
              <audio controls src={recordedAudioUrl} className="w-full" />
              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                <Button type="button" onClick={handleUseRecordingAsHumming} variant="outline">
                  作为哼唱音频
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="bg-white rounded-lg shadow-md p-6 mb-6">
        <h2 className="text-xl font-semibold mb-1">🎙️ 哼唱模板编曲（旋律 + 和弦 + Beat）</h2>
        <p className="text-sm text-gray-600 mb-5">
          不再调用 AI 作曲模型，改为本地“万能模板编曲”管线：哼唱调音 + 模板和弦 + 当前 Beat 叠加，输出约 1 分钟成品。
        </p>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-md border p-4">
            <label className="font-medium text-gray-800 block mb-2">1) 上传哼唱音频</label>
            <input
              type="file"
              accept="audio/*"
              onChange={(event) => setHummingFile(event.target.files?.[0] ?? null)}
              className="block w-full text-sm"
            />
            {hummingFile && (
              <p className="text-xs text-gray-500 mt-2">
                {hummingFile.name} ({Math.round(hummingFile.size / 1024)} KB)
              </p>
            )}
          </div>

          <div className="rounded-md border p-4 space-y-3">
            <label className="font-medium text-gray-800 block">2) 目标 BPM</label>
            <input
              type="number"
              min={60}
              max={220}
              value={bpm}
              onChange={(event) => setBpm(Number(event.target.value) || 110)}
              className="block w-full rounded-md border px-3 py-2 text-sm"
            />
            {presetBeatFile ? (
              <p className="text-xs text-gray-600">对齐基准：{presetBeatLabel || presetBeatFile.name}</p>
            ) : (
              <p className="text-xs text-amber-600">尚未选择对齐基准 Beat（请在 2 区点击“设为当前 Beat”）</p>
            )}
          </div>
        </div>

        <div className="mt-5 rounded-md border p-4">
          <label htmlFor="compose-prompt" className="font-medium text-gray-800 block mb-2">
            3) Prompt（可编辑）
          </label>
          <Textarea
            id="compose-prompt"
            value={prompt}
            onChange={(event) => setPrompt(event.target.value)}
            placeholder="输入你希望控制的生成提示词"
            rows={3}
            className="resize-y"
          />
          <p className="mt-2 text-xs text-gray-500">会随本次请求一并发送到后端作为生成 prompt。</p>
        </div>

        <div className="mt-5 flex items-center gap-3">
          <Button
            onClick={handleGenerate}
            disabled={isSubmitting}
            className="bg-purple-600 hover:bg-purple-700"
          >
            {isSubmitting ? "生成中..." : "开始快速生成"}
          </Button>
          {errorMessage && <span className="text-sm text-red-600">{errorMessage}</span>}
        </div>

        {result?.ok && (
          <div className="mt-6 border rounded-lg p-4 bg-gray-50 space-y-4">
            <div>
              <p className="font-semibold text-gray-800">请求结果</p>
              <p className="text-xs text-gray-500 mt-1">Request ID: {result.requestId}</p>
              {result.pipelineVersion && (
                <p className="text-xs text-gray-500 mt-1">pipeline: {result.pipelineVersion}</p>
              )}
              {result.strictProfile && (
                <p className="text-xs text-gray-600 mt-1">
                  严格配置: targetSeconds={result.strictProfile.targetSeconds}, strictBeat=
                  {String(result.strictProfile.strictBeat)}, bpm={result.strictProfile.bpm}, durationControl=
                  {result.strictProfile.durationControl || "template-pipeline"}
                </p>
              )}
            </div>

            {(result.assets?.humming || result.assets?.beat || (result.assets?.warnings?.length ?? 0) > 0) && (
              <div>
                <p className="font-semibold text-gray-800">上传资产</p>
                <div className="text-xs text-gray-700 mt-1 space-y-1">
                  {result.assets?.humming && (
                    <div>
                      humming:{" "}
                      <a
                        className="text-blue-600 underline"
                        href={result.assets.humming.url}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {result.assets.humming.url}
                      </a>
                    </div>
                  )}
                  {result.assets?.beat && (
                    <div>
                      beat(base):{" "}
                      <a
                        className="text-blue-600 underline"
                        href={result.assets.beat.url}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {result.assets.beat.url}
                      </a>
                    </div>
                  )}
                  {result.assets?.warnings?.map((warning) => (
                    <div key={warning} className="text-amber-600">
                      warning: {warning}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {result.template && (
              <div>
                <p className="font-semibold text-gray-800">模板编曲结果</p>
                <div className="text-xs text-gray-700 mt-1 space-y-1">
                  <div>引擎: {result.template.engine}</div>
                  <div>风格模板: {result.template.style}</div>
                  <div>调式: {result.template.key} / {result.template.mode}</div>
                  <div>说明: {result.template.description}</div>
                  <div>和弦循环: {result.template.arrangement.progression.join(" - ")}</div>
                  <div>小节数: {result.template.arrangement.bars}</div>
                  <div>每和弦拍数: {result.template.arrangement.beatsPerChord}</div>
                  <div className="pt-1">prompt: {result.template.promptUsed}</div>
                </div>
              </div>
            )}

            {result.postMix && (
              <div>
                <p className="font-semibold text-gray-800">模板混音产物</p>
                <div className="text-xs text-gray-700 mt-1 space-y-1">
                  <div>状态: {result.postMix.ok ? "成功" : "失败/部分完成"}</div>
                  <div>时长: target={result.postMix.targetSeconds}s</div>
                  <div>基准 beat: {result.postMix.beatLabel}</div>
                  {result.postMix.tunedHummingUrl && (
                    <div>
                      humming(tuned):{" "}
                      <a
                        className="text-blue-600 underline"
                        href={result.postMix.tunedHummingUrl}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {result.postMix.tunedHummingUrl}
                      </a>
                    </div>
                  )}
                  {result.postMix.chordBedUrl && (
                    <div>
                      chord(bed):{" "}
                      <a
                        className="text-blue-600 underline"
                        href={result.postMix.chordBedUrl}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {result.postMix.chordBedUrl}
                      </a>
                    </div>
                  )}
                  {result.postMix.beatAlignedUrl && (
                    <div>
                      beat(aligned):{" "}
                      <a
                        className="text-blue-600 underline"
                        href={result.postMix.beatAlignedUrl}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {result.postMix.beatAlignedUrl}
                      </a>
                    </div>
                  )}
                  {result.postMix.mixedAudioUrl && (
                    <div className="space-y-1">
                      <div>
                        mix:{" "}
                        <a
                          className="text-blue-600 underline"
                          href={result.postMix.mixedAudioUrl}
                          target="_blank"
                          rel="noreferrer"
                        >
                          {result.postMix.mixedAudioUrl}
                        </a>
                      </div>
                      <audio controls src={result.postMix.mixedAudioUrl} className="w-full" />
                    </div>
                  )}
                  {result.postMix.warnings.map((warning) => (
                    <div key={warning} className="text-amber-600">
                      warning: {warning}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {!result.template && !result.postMix && (
              <div className="rounded-md border border-amber-200 bg-amber-50 p-3">
                <p className="text-sm font-medium text-amber-800">未收到 template/postMix 字段</p>
                <p className="mt-1 text-xs text-amber-700">
                  通常是本地 dev 服务或浏览器缓存仍在使用旧代码。请重启 `pnpm dev`，并在浏览器强制刷新（Cmd/Ctrl+Shift+R）。
                </p>
                <pre className="mt-2 overflow-x-auto rounded bg-white p-2 text-[11px] text-gray-700">
                  {JSON.stringify(result, null, 2)}
                </pre>
              </div>
            )}
          </div>
        )}
      </div>
    </>
  )
}
