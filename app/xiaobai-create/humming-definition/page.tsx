"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { ArrowLeft, Loader2, Mic, RotateCcw, Square, Upload } from "lucide-react"
import { useEscapeShortcut } from "@/hooks/use-escape-shortcut"
import { useSpaceShortcut } from "@/hooks/use-space-shortcut"
import { BEAT_PRESETS, renderPresetBeatToFile } from "@/lib/beatLibrary"
import styles from "./page.module.css"

type Stage = "countdown" | "recording" | "processing" | "done" | "error"
type StopReason = "none" | "auto" | "manual" | "reset"

interface DrumAudioItem {
  id: string
  presetId?: string
  name: string
  style: string
  bpm: number
  bars?: number
  description: string
  audioUrl: string
}

interface CreationContext {
  lyricsText: string
  drumBatch: DrumAudioItem[]
  selectedBeatIndex: number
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

const LYRICS_STORAGE_KEY = "xiaobai-creation-lyrics-v1"
const DRUM_AUDIO_STORAGE_KEY = "xiaobai-creation-drum-audio-v1"
const RESULT_STORAGE_KEY = "xiaobai-creation-humming-definition-v1"
const HUMMING_RAW_STORAGE_KEY = "xiaobai-creation-humming-raw-v1"
const AUTO_STOP_RECORD_MS = 3000
const AUTO_NEXT_STEP_DELAY_MS = 200
const MAX_MELODY_UPLOAD_BYTES = 50 * 1024 * 1024
const AUDIO_PREVIEW_FALLBACKS = ["/audio/KickBass.wav", "/audio/Snare.wav", "/audio/HitHat close.wav"] as const

const LOCAL_STYLE_PRESETS = [
  {
    style: "流行 Pop",
    titleSeed: "晴空节拍",
    melodyConcept: "主歌中音区起步，副歌上行三度，整体亲和易唱。",
    arrangement: "钢琴 + 轻鼓 + 电贝斯，副歌增加和声垫。",
  },
  {
    style: "民谣 Folk",
    titleSeed: "路灯下的哼唱",
    melodyConcept: "旋律以级进为主，尾句拉长，强调讲述感。",
    arrangement: "木吉他 + 手鼓 + 口风琴，段落层次简洁。",
  },
  {
    style: "电子 Dance",
    titleSeed: "夜航频率",
    melodyConcept: "短句重复配合切分节奏，hook 段落更抓耳。",
    arrangement: "合成器 Bass + 电子鼓 + 氛围 Pad，Drop 前做滤波推进。",
  },
]

const CATS = [
  { key: "drum", label: "敲鼓小猫", src: "/start/cats/drum-cat.mp4", position: styles.catTopLeft },
  { key: "sing", label: "唱歌小猫", src: "/start/cats/sing-cat.mp4", position: styles.catBottomRight },
]

const NOTES = [
  { key: "n1", symbol: "♪", className: styles.noteOne },
  { key: "n2", symbol: "♫", className: styles.noteTwo },
  { key: "n3", symbol: "♬", className: styles.noteThree },
  { key: "n4", symbol: "♪", className: styles.noteFour },
  { key: "n5", symbol: "♩", className: styles.noteFive },
]

function getCreationContextFromStorage(): CreationContext {
  let lyricsText = ""
  let drumBatch: DrumAudioItem[] = []
  let selectedBeatIndex = 0

  if (typeof window === "undefined") {
    return { lyricsText, drumBatch, selectedBeatIndex }
  }

  try {
    const rawLyrics = window.localStorage.getItem(LYRICS_STORAGE_KEY)
    if (rawLyrics) {
      const parsed = JSON.parse(rawLyrics) as { currentLyrics?: unknown }
      if (typeof parsed.currentLyrics === "string") {
        lyricsText = parsed.currentLyrics.trim()
      }
    }
  } catch (error) {
    console.error("读取歌词缓存失败:", error)
  }

  try {
    const rawDrumAudio = window.localStorage.getItem(DRUM_AUDIO_STORAGE_KEY)
    if (rawDrumAudio) {
      const parsed = JSON.parse(rawDrumAudio) as {
        history?: unknown
        currentIndex?: unknown
      }

      if (Array.isArray(parsed.history) && parsed.history.length > 0) {
        const index = typeof parsed.currentIndex === "number" ? parsed.currentIndex : parsed.history.length - 1
        const boundedIndex = Math.min(Math.max(0, Math.floor(index)), parsed.history.length - 1)
        const batch = parsed.history[boundedIndex]
        const rawSelectedBeatIndex =
          typeof (parsed as { selectedBeatIndex?: unknown }).selectedBeatIndex === "number"
            ? (parsed as { selectedBeatIndex: number }).selectedBeatIndex
            : 0
        const selectedBeatId =
          typeof (parsed as { selectedBeatId?: unknown }).selectedBeatId === "string"
            ? (parsed as { selectedBeatId: string }).selectedBeatId
            : ""

        if (
          Array.isArray(batch) &&
          batch.every(
            (item) =>
              item &&
              typeof item.id === "string" &&
              typeof item.name === "string" &&
              typeof item.style === "string" &&
              typeof item.bpm === "number" &&
              typeof item.description === "string" &&
              typeof item.audioUrl === "string",
          )
        ) {
          drumBatch = batch as DrumAudioItem[]
          const idMatchedIndex = selectedBeatId ? drumBatch.findIndex((item) => item.id === selectedBeatId) : -1
          if (idMatchedIndex >= 0) {
            selectedBeatIndex = idMatchedIndex
          } else if (drumBatch.length > 0) {
            selectedBeatIndex = Math.min(Math.max(0, Math.floor(rawSelectedBeatIndex)), drumBatch.length - 1)
          }
        }
      }
    }
  } catch (error) {
    console.error("读取鼓点音频缓存失败:", error)
  }

  return { lyricsText, drumBatch, selectedBeatIndex }
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onloadend = () => {
      if (typeof reader.result !== "string") {
        reject(new Error("无法生成音频预览"))
        return
      }
      resolve(reader.result)
    }
    reader.onerror = () => reject(reader.error || new Error("无法生成音频预览"))
    reader.readAsDataURL(blob)
  })
}

function audioBufferToWav(buffer: AudioBuffer): ArrayBuffer {
  const channelCount = buffer.numberOfChannels
  const sampleCount = buffer.length
  const bytesPerSample = 2
  const dataSize = sampleCount * channelCount * bytesPerSample
  const wavBuffer = new ArrayBuffer(44 + dataSize)
  const view = new DataView(wavBuffer)

  const writeString = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i += 1) {
      view.setUint8(offset + i, value.charCodeAt(i))
    }
  }

  writeString(0, "RIFF")
  view.setUint32(4, 36 + dataSize, true)
  writeString(8, "WAVE")
  writeString(12, "fmt ")
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, channelCount, true)
  view.setUint32(24, buffer.sampleRate, true)
  view.setUint32(28, buffer.sampleRate * channelCount * bytesPerSample, true)
  view.setUint16(32, channelCount * bytesPerSample, true)
  view.setUint16(34, 16, true)
  writeString(36, "data")
  view.setUint32(40, dataSize, true)

  let offset = 44
  const channels = Array.from({ length: channelCount }, (_, index) => buffer.getChannelData(index))
  for (let i = 0; i < sampleCount; i += 1) {
    for (let channel = 0; channel < channelCount; channel += 1) {
      const sample = Math.max(-1, Math.min(1, channels[channel][i]))
      const intSample = sample < 0 ? sample * 0x8000 : sample * 0x7fff
      view.setInt16(offset, intSample, true)
      offset += 2
    }
  }

  return wavBuffer
}

async function createBeatUrlFromPreset(beat: DrumAudioItem): Promise<string | null> {
  if (!beat.presetId || !Number.isFinite(beat.bpm) || beat.bpm <= 0) {
    return null
  }

  const preset = BEAT_PRESETS.find((item) => item.id === beat.presetId)
  if (!preset) {
    return null
  }

  const bars = typeof beat.bars === "number" && Number.isFinite(beat.bars) && beat.bars > 0 ? beat.bars : 2
  const beatFile = await renderPresetBeatToFile(preset, Math.round(beat.bpm), Math.round(bars))
  return URL.createObjectURL(beatFile)
}

async function mixHummingWithBeatPreview(hummingBlob: Blob, beat: DrumAudioItem, fallbackAudioUrl: string): Promise<string> {
  if (typeof window === "undefined") {
    return fallbackAudioUrl
  }

  const AudioContextCtor =
    window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!AudioContextCtor) {
    return fallbackAudioUrl
  }

  let context: AudioContext | null = null
  let tempBeatUrl = ""
  try {
    let normalizedBeatAudioUrl = beat.audioUrl
    if (normalizedBeatAudioUrl.startsWith("blob:")) {
      const regenerated = await createBeatUrlFromPreset(beat)
      if (regenerated) {
        tempBeatUrl = regenerated
        normalizedBeatAudioUrl = regenerated
      }
    }

    context = new AudioContextCtor()
    const hummingArrayBuffer = await hummingBlob.arrayBuffer()
    const beatResponse = await fetch(normalizedBeatAudioUrl)
    if (!beatResponse.ok) {
      throw new Error(`加载 beat 失败: ${beatResponse.status}`)
    }
    const beatArrayBuffer = await beatResponse.arrayBuffer()

    const [hummingBuffer, beatBuffer] = await Promise.all([
      context.decodeAudioData(hummingArrayBuffer.slice(0)),
      context.decodeAudioData(beatArrayBuffer.slice(0)),
    ])

    const sampleRate = Math.max(hummingBuffer.sampleRate, beatBuffer.sampleRate)
    const channelCount = 1
    const beatPreviewDuration = Math.min(6, Math.max(1, beatBuffer.duration))
    const outputDuration = Math.min(8, Math.max(4, hummingBuffer.duration, beatPreviewDuration))
    const frameCount = Math.max(1, Math.ceil(outputDuration * sampleRate))
    const offline = new OfflineAudioContext(channelCount, frameCount, sampleRate)

    const hummingSource = offline.createBufferSource()
    const hummingGain = offline.createGain()
    hummingSource.buffer = hummingBuffer
    hummingGain.gain.value = 1
    hummingSource.connect(hummingGain)
    hummingGain.connect(offline.destination)

    const beatSource = offline.createBufferSource()
    const beatGain = offline.createGain()
    beatSource.buffer = beatBuffer
    beatSource.loop = true
    beatGain.gain.value = 0.42
    beatSource.connect(beatGain)
    beatGain.connect(offline.destination)

    hummingSource.start(0)
    beatSource.start(0)
    beatSource.stop(outputDuration)
    hummingSource.stop(Math.min(outputDuration, hummingBuffer.duration))

    const rendered = await offline.startRendering()
    const wav = new Blob([audioBufferToWav(rendered)], { type: "audio/wav" })
    return await blobToDataUrl(wav)
  } catch (error) {
    console.warn("本地混音失败，降级为稳定 beat 预览:", error)
    return fallbackAudioUrl
  } finally {
    if (tempBeatUrl) {
      URL.revokeObjectURL(tempBeatUrl)
    }
    if (context) {
      try {
        await context.close()
      } catch {
        // ignore close errors
      }
    }
  }
}

function buildLyricsExcerpt(lyricsText: string): string {
  const lines = lyricsText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)

  if (lines.length === 0) {
    return "[主歌]\n用输入旋律和歌词进行人声合成。"
  }

  return lines.slice(0, 4).join("\n")
}

async function buildLocalMockTracks(lyricsText: string, drumBatch: DrumAudioItem[], hummingBlob: Blob): Promise<GeneratedTrack[]> {
  const fallbackBatch: DrumAudioItem[] = AUDIO_PREVIEW_FALLBACKS.map((audioUrl, index) => ({
    id: `fallback-beat-${index + 1}`,
    name: `默认 Beat ${index + 1}`,
    style: "内置 Beat",
    bpm: 96 + index * 4,
    description: "本地兜底节奏",
    audioUrl,
  }))
  const availableBeats = drumBatch.length > 0 ? drumBatch : fallbackBatch
  const drumSummary = availableBeats.map((item) => item.name || item.style || "鼓点").join(" / ") || "默认节奏"
  const lyricsExcerpt = buildLyricsExcerpt(lyricsText)

  return await Promise.all(
    LOCAL_STYLE_PRESETS.map(async (preset, index) => {
      const beat = availableBeats[index % availableBeats.length]
      const fallbackBeatUrl = AUDIO_PREVIEW_FALLBACKS[index % AUDIO_PREVIEW_FALLBACKS.length]
      const mixedPreview = await mixHummingWithBeatPreview(hummingBlob, beat, fallbackBeatUrl)
      return {
        id: `local-track-${index + 1}`,
        style: preset.style,
        title: `${preset.titleSeed} · ${index + 1}`,
        lyricsExcerpt,
        melodyConcept: `${preset.melodyConcept}（参考节奏：${drumSummary}）`,
        arrangement: `${preset.arrangement}（本地预览：人声 + ${beat.name}）`,
        audioPreviewUrl: mixedPreview,
      }
    }),
  )
}

export default function HummingDefinitionPage() {
  const router = useRouter()
  const [stage, setStage] = useState<Stage>("countdown")
  const [countdown, setCountdown] = useState(3)
  const [recordingMs, setRecordingMs] = useState(0)
  const [audioUrl, setAudioUrl] = useState<string | null>(null)
  const [tracks, setTracks] = useState<GeneratedTrack[]>([])
  const [provider, setProvider] = useState<string>("")
  const [usedRealApi, setUsedRealApi] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [selectedMelodyName, setSelectedMelodyName] = useState("")
  const [round, setRound] = useState(0)

  const streamRef = useRef<MediaStream | null>(null)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const recordingBeatAudioRef = useRef<HTMLAudioElement | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const recordingMsRef = useRef(0)
  const audioUrlRef = useRef<string | null>(null)
  const shouldProcessOnStopRef = useRef(true)
  const autoStopTriggeredRef = useRef(false)
  const recordingStartAtRef = useRef<number | null>(null)
  const stopRequestedAtRef = useRef<number | null>(null)
  const stopReasonRef = useRef<StopReason>("none")
  const countdownSessionRef = useRef(0)
  const isRecordingRef = useRef(false)
  const uploadInputRef = useRef<HTMLInputElement | null>(null)
  const countdownTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const tickerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const autoStopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const autoJumpTimerRef = useRef<number | null>(null)
  const beatMonitorTokenRef = useRef(0)
  const revivedBeatUrlsRef = useRef<string[]>([])
  const [recordingBeatName, setRecordingBeatName] = useState("")

  const clearTimers = useCallback(() => {
    if (countdownTimerRef.current) {
      clearInterval(countdownTimerRef.current)
      countdownTimerRef.current = null
    }
    if (tickerRef.current) {
      clearInterval(tickerRef.current)
      tickerRef.current = null
    }
    if (autoStopTimerRef.current) {
      clearTimeout(autoStopTimerRef.current)
      autoStopTimerRef.current = null
    }
    if (autoJumpTimerRef.current) {
      window.clearTimeout(autoJumpTimerRef.current)
      autoJumpTimerRef.current = null
    }
  }, [])

  const stopStream = useCallback(() => {
    if (!streamRef.current) {
      return
    }

    streamRef.current.getTracks().forEach((track) => track.stop())
    streamRef.current = null
  }, [])

  const clearRevivedBeatUrls = useCallback(() => {
    for (const url of revivedBeatUrlsRef.current) {
      URL.revokeObjectURL(url)
    }
    revivedBeatUrlsRef.current = []
  }, [])

  const releaseRecordingBeatAudio = useCallback(() => {
    const currentBeatAudio = recordingBeatAudioRef.current
    if (!currentBeatAudio) {
      return
    }

    try {
      currentBeatAudio.pause()
      currentBeatAudio.currentTime = 0
      currentBeatAudio.src = ""
      currentBeatAudio.load()
    } catch {
      // ignore release errors
    }
    recordingBeatAudioRef.current = null
  }, [])

  const stopRecordingBeatMonitor = useCallback(() => {
    beatMonitorTokenRef.current += 1
    releaseRecordingBeatAudio()
    clearRevivedBeatUrls()
    setRecordingBeatName("")
  }, [clearRevivedBeatUrls, releaseRecordingBeatAudio])

  const startRecordingBeatMonitor = useCallback(async () => {
    const context = getCreationContextFromStorage()
    const selectedBeat = context.drumBatch[context.selectedBeatIndex] ?? context.drumBatch[0]
    let beatAudioUrl = selectedBeat?.audioUrl ?? AUDIO_PREVIEW_FALLBACKS[0]

    if (!beatAudioUrl) {
      setRecordingBeatName("")
      return
    }

    const nextToken = beatMonitorTokenRef.current + 1
    beatMonitorTokenRef.current = nextToken
    releaseRecordingBeatAudio()
    clearRevivedBeatUrls()

    if (beatAudioUrl.startsWith("blob:") && selectedBeat) {
      try {
        const regenerated = await createBeatUrlFromPreset(selectedBeat)
        if (regenerated) {
          revivedBeatUrlsRef.current.push(regenerated)
          beatAudioUrl = regenerated
        }
      } catch (error) {
        console.warn("重建用户已选鼓点失败，保留原始鼓点 URL:", error)
      }
    }

    const beatAudio = new Audio(beatAudioUrl)
    beatAudio.loop = true
    beatAudio.preload = "auto"
    // 监听音量降低，减少外放回灌导致的人声断续
    beatAudio.volume = 0.2
    beatAudio.currentTime = 0

    try {
      await beatAudio.play()
      if (beatMonitorTokenRef.current !== nextToken) {
        try {
          beatAudio.pause()
          beatAudio.currentTime = 0
        } catch {
          // ignore stale playback cleanup
        }
        return
      }
      recordingBeatAudioRef.current = beatAudio
      setRecordingBeatName(selectedBeat?.name ?? "内置 Beat")
    } catch (error) {
      console.warn("录音跟拍 beat 播放失败:", error)
      setRecordingBeatName("")
      releaseRecordingBeatAudio()
    }
  }, [clearRevivedBeatUrls, releaseRecordingBeatAudio])

  const stopRecording = useCallback((processOnStop = true, reason: StopReason = "manual") => {
    shouldProcessOnStopRef.current = processOnStop
    stopRecordingBeatMonitor()

    const recorder = recorderRef.current
    if (recorder && recorder.state !== "inactive") {
      stopReasonRef.current = reason
      if (stopRequestedAtRef.current === null) {
        stopRequestedAtRef.current = performance.now()
      }
      recorder.stop()
    }

    if (tickerRef.current) {
      clearInterval(tickerRef.current)
      tickerRef.current = null
    }
    if (autoStopTimerRef.current) {
      clearTimeout(autoStopTimerRef.current)
      autoStopTimerRef.current = null
    }
  }, [stopRecordingBeatMonitor])

  const processHumming = useCallback(async (audioBlob: Blob) => {
    setStage("processing")
    setErrorMessage(null)

    try {
      const context = getCreationContextFromStorage()
      if (!context.lyricsText) {
        throw new Error("请先在第一步输入歌词")
      }

      const hummingDurationSec = recordingMsRef.current > 0 ? Number((recordingMsRef.current / 1000).toFixed(1)) : undefined
      const hummingDataUrl = await blobToDataUrl(audioBlob)
      const mockTracks = await buildLocalMockTracks(context.lyricsText, context.drumBatch, audioBlob)

      setTracks(mockTracks)
      setProvider("style-selector")
      setUsedRealApi(false)
      setStage("done")

      try {
        window.localStorage.setItem(
          HUMMING_RAW_STORAGE_KEY,
          JSON.stringify({
            dataUrl: hummingDataUrl,
            mimeType: audioBlob.type || "audio/webm",
            durationSec: typeof hummingDurationSec === "number" ? hummingDurationSec : null,
            createdAt: Date.now(),
          }),
        )
        window.localStorage.setItem(
          RESULT_STORAGE_KEY,
          JSON.stringify({
            provider: "style-selector",
            usedRealApi: false,
            tracks: mockTracks,
            createdAt: Date.now(),
          }),
        )
      } catch (persistError) {
        console.warn("写入第四步结果缓存失败（不影响继续流程）:", persistError)
      }

      autoJumpTimerRef.current = window.setTimeout(() => {
        router.push("/xiaobai-create/humming-style")
      }, AUTO_NEXT_STEP_DELAY_MS)
    } catch (error) {
      console.error(error)
      setErrorMessage(error instanceof Error ? error.message : "生成失败，请重试")
      setStage("error")
    }
  }, [router])

  const handleMelodyUpload = useCallback(
    async (file: File) => {
      if (!file.type.startsWith("audio/")) {
        setErrorMessage("请上传音频文件")
        setStage("error")
        return
      }

      if (file.size > MAX_MELODY_UPLOAD_BYTES) {
        setErrorMessage("音频文件过大，最大支持 50MB")
        setStage("error")
        return
      }

      clearTimers()
      stopRecording(false, "reset")
      stopStream()
      isRecordingRef.current = false
      setRecordingMs(0)
      recordingMsRef.current = 0
      setTracks([])
      setProvider("")
      setUsedRealApi(false)
      setSelectedMelodyName(file.name)
      setErrorMessage(null)

      const nextUrl = URL.createObjectURL(file)
      setAudioUrl((prev) => {
        if (prev) {
          URL.revokeObjectURL(prev)
        }
        audioUrlRef.current = nextUrl
        return nextUrl
      })

      await processHumming(file)
    },
    [clearTimers, processHumming, stopRecording, stopStream],
  )

  const startRecording = useCallback(async () => {
    if (isRecordingRef.current) {
      return
    }

    isRecordingRef.current = true
    setErrorMessage(null)
    setRecordingMs(0)
    recordingMsRef.current = 0
    setTracks([])
    setProvider("")
    setUsedRealApi(false)
    setSelectedMelodyName("")

    setAudioUrl((prev) => {
      if (prev) {
        URL.revokeObjectURL(prev)
      }
      audioUrlRef.current = null
      return null
    })

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("当前浏览器不支持录音")
      }

      const musicOptimizedConstraints: MediaTrackConstraints = {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        channelCount: 1,
        sampleRate: 48000,
      }

      let stream: MediaStream
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: musicOptimizedConstraints,
        })
      } catch (constraintError) {
        console.warn("音乐场景录音约束申请失败，降级为默认麦克风约束:", constraintError)
        stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      }
      streamRef.current = stream

      const recorderOptions: MediaRecorderOptions = {}
      if (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported("audio/webm;codecs=opus")) {
        recorderOptions.mimeType = "audio/webm;codecs=opus"
      }

      const recorder = new MediaRecorder(stream, recorderOptions)
      recorderRef.current = recorder
      shouldProcessOnStopRef.current = true
      autoStopTriggeredRef.current = false
      stopReasonRef.current = "none"
      recordingStartAtRef.current = null
      stopRequestedAtRef.current = null
      chunksRef.current = []

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          chunksRef.current.push(event.data)
        }
      }

      recorder.onstart = () => {
        recordingStartAtRef.current = performance.now()
        stopRequestedAtRef.current = null
        autoStopTriggeredRef.current = false
        void startRecordingBeatMonitor()

        if (tickerRef.current) {
          clearInterval(tickerRef.current)
          tickerRef.current = null
        }
        if (autoStopTimerRef.current) {
          clearTimeout(autoStopTimerRef.current)
          autoStopTimerRef.current = null
        }

        tickerRef.current = setInterval(() => {
          const elapsedMs =
            recordingStartAtRef.current === null
              ? recordingMsRef.current
              : Math.max(0, performance.now() - recordingStartAtRef.current)
          const next = Math.min(AUTO_STOP_RECORD_MS, Math.round(elapsedMs))
          recordingMsRef.current = next
          setRecordingMs(next)

          if (next >= AUTO_STOP_RECORD_MS && !autoStopTriggeredRef.current) {
            autoStopTriggeredRef.current = true
            stopRecording(true, "auto")
          }
        }, 100)

        autoStopTimerRef.current = setTimeout(() => {
          if (!autoStopTriggeredRef.current) {
            autoStopTriggeredRef.current = true
            recordingMsRef.current = AUTO_STOP_RECORD_MS
            setRecordingMs(AUTO_STOP_RECORD_MS)
            stopRecording(true, "auto")
          }
        }, AUTO_STOP_RECORD_MS)
      }

      recorder.onstop = () => {
        stopRecordingBeatMonitor()
        const endAt = stopRequestedAtRef.current ?? performance.now()
        const elapsedMs =
          recordingStartAtRef.current === null
            ? recordingMsRef.current
            : Math.max(0, endAt - recordingStartAtRef.current)
        const computedDurationMs = Math.min(AUTO_STOP_RECORD_MS, Math.round(elapsedMs))
        const finalDurationMs = stopReasonRef.current === "auto" ? AUTO_STOP_RECORD_MS : computedDurationMs

        recordingMsRef.current = finalDurationMs
        setRecordingMs(finalDurationMs)
        recordingStartAtRef.current = null
        stopRequestedAtRef.current = null
        autoStopTriggeredRef.current = false
        stopReasonRef.current = "none"
        isRecordingRef.current = false

        if (!shouldProcessOnStopRef.current) {
          shouldProcessOnStopRef.current = true
          stopStream()
          return
        }

        if (chunksRef.current.length === 0) {
          setErrorMessage("没有采集到旋律音频，请重试")
          setStage("error")
          stopStream()
          return
        }

        const audioBlob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" })
        const nextUrl = URL.createObjectURL(audioBlob)
        setAudioUrl((prev) => {
          if (prev) {
            URL.revokeObjectURL(prev)
          }
          audioUrlRef.current = nextUrl
          return nextUrl
        })

        stopStream()
        void processHumming(audioBlob)
      }

      recorder.start(250)
      setStage("recording")
    } catch (error) {
      console.error(error)
      isRecordingRef.current = false
      stopStream()
      setErrorMessage("无法启动录音，请确认麦克风权限")
      setStage("error")
    }
  }, [processHumming, startRecordingBeatMonitor, stopRecording, stopRecordingBeatMonitor, stopStream])

  const startCountdown = useCallback(() => {
    const sessionId = countdownSessionRef.current + 1
    countdownSessionRef.current = sessionId

    clearTimers()
    stopRecording(false, "reset")
    stopStream()
    isRecordingRef.current = false
    autoStopTriggeredRef.current = false
    stopReasonRef.current = "none"
    recordingStartAtRef.current = null
    stopRequestedAtRef.current = null
    setStage("countdown")
    setCountdown(3)
    setRecordingMs(0)
    recordingMsRef.current = 0
    setTracks([])
    setProvider("")
    setUsedRealApi(false)
    setSelectedMelodyName("")
    setErrorMessage(null)
    chunksRef.current = []
    setAudioUrl((prev) => {
      if (prev) {
        URL.revokeObjectURL(prev)
      }
      audioUrlRef.current = null
      return null
    })

    countdownTimerRef.current = setInterval(() => {
      setCountdown((prev) => {
        if (countdownSessionRef.current !== sessionId) {
          return prev
        }

        if (prev <= 1) {
          if (countdownTimerRef.current) {
            clearInterval(countdownTimerRef.current)
            countdownTimerRef.current = null
          }
          if (!isRecordingRef.current) {
            void startRecording()
          }
          return 0
        }

        return prev - 1
      })
    }, 1000)
  }, [clearTimers, startRecording, stopRecording, stopStream])

  const cleanupResources = useCallback(() => {
    clearTimers()
    stopRecording(false, "reset")
    stopStream()
    clearRevivedBeatUrls()
    isRecordingRef.current = false

    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current)
      audioUrlRef.current = null
    }
  }, [clearRevivedBeatUrls, clearTimers, stopRecording, stopStream])

  useEffect(() => {
    startCountdown()
    return cleanupResources
  }, [round, startCountdown, cleanupResources])

  const stageTip = useMemo(() => {
    if (stage === "countdown") return "倒计时结束后会自动开始录音（3秒），你也可以直接上传旋律音频"
    if (stage === "recording") {
      return recordingBeatName
        ? `请跟着节奏轻声哼唱旋律（3秒后自动停止，当前跟拍：${recordingBeatName}，建议戴耳机避免回灌）`
        : "请跟着节奏轻声哼唱旋律（3秒后自动停止）"
    }
    if (stage === "processing") return "正在准备下一步：风格拼接选择"
    if (stage === "done") return "录音已完成，进入下一步选择拼接风格"
    return "生成失败，请重试"
  }, [recordingBeatName, stage])

  const goToNextStep = useCallback(() => {
    router.push("/xiaobai-create/humming-style")
  }, [router])

  const goToPrevStep = useCallback(() => {
    router.push("/xiaobai-create/drum-audio")
  }, [router])

  const panelValue = useMemo(() => {
    if (stage === "recording") {
      return `${(recordingMs / 1000).toFixed(1)}s`
    }

    if (stage === "processing") {
      return "..."
    }

    if (stage === "done") {
      return "OK"
    }

    if (stage === "error") {
      return "ERR"
    }

    return "0.0s"
  }, [recordingMs, stage])

  const canGoNext = stage === "done" && tracks.length > 0

  useSpaceShortcut(goToNextStep, { enabled: canGoNext })
  useEscapeShortcut(goToPrevStep)

  return (
    <main className={styles.page}>
      <section className={styles.canvas}>
        <Link href="/xiaobai-create/drum-audio" className={styles.backLink}>
          <ArrowLeft className={styles.backIcon} />
          返回鼓点音频选择
        </Link>
        <p className={styles.stepTag}>小白创作 · 第四步</p>

        <div className={styles.speechBubble}>唱歌，哼歌吧</div>

        <div className={styles.notes} aria-hidden="true">
          {NOTES.map((note) => (
            <span key={note.key} className={`${styles.note} ${note.className}`}>
              {note.symbol}
            </span>
          ))}
        </div>

        {CATS.map((cat) => (
          <figure key={cat.key} className={`${styles.catCard} ${cat.position}`}>
            <video
              className={styles.catVideo}
              src={cat.src}
              autoPlay
              loop
              muted
              playsInline
              preload="auto"
              aria-label={cat.label}
            />
          </figure>
        ))}

        <div className={`${styles.recordPanel} ${stage === "countdown" ? styles.recordPanelCountdown : ""}`}>
          {stage === "countdown" ? (
            <p className={styles.countdownOnPanel} aria-live="polite">
              {countdown}
            </p>
          ) : (
            <>
              <div className={styles.micCircle}>
                {stage === "processing" ? (
                  <Loader2 className={styles.processingIcon} />
                ) : (
                  <Mic className={`${styles.micIcon} ${stage === "recording" ? styles.micIconPulse : ""}`} />
                )}
              </div>
              <p className={styles.timeValue}>{panelValue}</p>
            </>
          )}

          <p className={styles.panelHint}>{stage === "error" ? errorMessage : stageTip}</p>
          {selectedMelodyName ? <p className={styles.fileName}>已选择：{selectedMelodyName}</p> : null}
        </div>

        <div className={styles.utilityRow}>
          <button
            type="button"
            onClick={() => stopRecording()}
            disabled={stage !== "recording"}
            className={styles.utilityButton}
          >
            <Square className={styles.utilityIcon} />
            停止录制
          </button>

          <button
            type="button"
            onClick={() => setRound((prev) => prev + 1)}
            disabled={stage === "processing"}
            className={styles.utilityButton}
          >
            <RotateCcw className={styles.utilityIcon} />
            重新录制
          </button>

          <button
            type="button"
            onClick={() => uploadInputRef.current?.click()}
            disabled={stage === "processing"}
            className={styles.utilityButton}
          >
            <Upload className={styles.utilityIcon} />
            上传旋律
          </button>
        </div>

        <button type="button" onClick={goToPrevStep} className={`${styles.paperButton} ${styles.preButton}`}>
          pre
        </button>

        <button
          type="button"
          onClick={goToNextStep}
          disabled={!canGoNext}
          className={`${styles.paperButton} ${styles.nextButton}`}
        >
          next
        </button>

        <input
          ref={uploadInputRef}
          type="file"
          accept="audio/*"
          className={styles.hiddenInput}
          onChange={(event) => {
            const file = event.target.files?.[0]
            if (file) {
              void handleMelodyUpload(file)
            }
            event.target.value = ""
          }}
        />

        {audioUrl ? <audio controls preload="metadata" src={audioUrl} className={styles.previewAudio} /> : null}
        {provider ? <p className={styles.providerTag}>生成来源：{provider}{usedRealApi ? "（真实）" : "（Mock）"}</p> : null}
      </section>
    </main>
  )
}
