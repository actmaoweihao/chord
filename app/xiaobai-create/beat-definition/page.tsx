"use client"

import { useRouter } from "next/navigation"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Mic } from "lucide-react"

import { useEscapeShortcut } from "@/hooks/use-escape-shortcut"
import { analyzeAudioBlob, pickPreferredBpm } from "@/lib/audioBpm"
import styles from "./page.module.css"

type Stage = "countdown" | "recording" | "processing" | "done" | "error"

interface DrumMapping {
  id: string
  name: string
  style: string
  targetBpm: number
  bpmRange: [number, number]
  description: string
}

interface MappingResponse {
  bpm: number
  matched: DrumMapping
  alternatives: DrumMapping[]
  matchedBy: string
}

type StopReason = "none" | "auto" | "manual" | "reset"

const STORAGE_KEY = "xiaobai-creation-beat-definition-v1"
const DEFAULT_EXTRACTED_BPM = 96
const AUTO_STOP_RECORD_MS = 3000
const CAT_VIDEO_SRC = "/start/cats/beat-clap-cat.mp4"

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onloadend = () => {
      if (typeof reader.result !== "string") {
        reject(new Error("录音读取失败"))
        return
      }
      resolve(reader.result)
    }
    reader.onerror = () => reject(reader.error || new Error("录音读取失败"))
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

async function normalizeRecordingBlobDuration(blob: Blob, targetDurationMs: number): Promise<Blob> {
  if (targetDurationMs <= 0 || typeof window === "undefined") {
    return blob
  }

  const AudioContextCtor = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!AudioContextCtor) {
    return blob
  }

  let context: AudioContext | null = null
  try {
    context = new AudioContextCtor()
    const arrayBuffer = await blob.arrayBuffer()
    const decoded = await context.decodeAudioData(arrayBuffer)

    const sampleRate = decoded.sampleRate
    const targetFrames = Math.max(1, Math.round((targetDurationMs / 1000) * sampleRate))
    const channelCount = Math.max(1, decoded.numberOfChannels)
    const offline = new OfflineAudioContext(channelCount, targetFrames, sampleRate)
    const normalized = offline.createBuffer(channelCount, targetFrames, sampleRate)
    const copyFrames = Math.min(decoded.length, targetFrames)

    for (let channel = 0; channel < channelCount; channel += 1) {
      const sourceChannel = decoded.getChannelData(Math.min(channel, decoded.numberOfChannels - 1))
      const targetChannel = normalized.getChannelData(channel)
      targetChannel.set(sourceChannel.subarray(0, copyFrames), 0)
    }

    const wavBuffer = audioBufferToWav(normalized)
    return new Blob([wavBuffer], { type: "audio/wav" })
  } catch (error) {
    console.error("标准化录音时长失败，回退原始录音:", error)
    return blob
  } finally {
    if (context) {
      try {
        await context.close()
      } catch {
        // ignore close error
      }
    }
  }
}

export default function BeatDefinitionPage() {
  const router = useRouter()
  const [stage, setStage] = useState<Stage>("countdown")
  const [countdown, setCountdown] = useState(3)
  const [recordingMs, setRecordingMs] = useState(0)
  const [audioUrl, setAudioUrl] = useState<string | null>(null)
  const [bpm, setBpm] = useState<number | null>(null)
  const [result, setResult] = useState<MappingResponse | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const streamRef = useRef<MediaStream | null>(null)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const audioUrlRef = useRef<string | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const recordingMsRef = useRef(0)
  const shouldProcessOnStopRef = useRef(true)
  const autoStopTriggeredRef = useRef(false)
  const recordingStartAtRef = useRef<number | null>(null)
  const stopRequestedAtRef = useRef<number | null>(null)
  const stopReasonRef = useRef<StopReason>("none")
  const countdownSessionRef = useRef(0)
  const isRecordingRef = useRef(false)
  const countdownTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const autoStopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const tickerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const autoJumpTimerRef = useRef<number | null>(null)

  const clearTimers = useCallback(() => {
    if (countdownTimerRef.current) {
      clearInterval(countdownTimerRef.current)
      countdownTimerRef.current = null
    }
    if (autoStopTimerRef.current) {
      clearTimeout(autoStopTimerRef.current)
      autoStopTimerRef.current = null
    }
    if (tickerRef.current) {
      clearInterval(tickerRef.current)
      tickerRef.current = null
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

  const stopRecording = useCallback((processOnStop = true, reason: StopReason = "manual") => {
    shouldProcessOnStopRef.current = processOnStop

    const recorder = recorderRef.current
    if (recorder && recorder.state !== "inactive") {
      stopReasonRef.current = reason
      if (stopRequestedAtRef.current === null) {
        stopRequestedAtRef.current = performance.now()
      }
      recorder.stop()
    }

    if (autoStopTimerRef.current) {
      clearTimeout(autoStopTimerRef.current)
      autoStopTimerRef.current = null
    }
    if (tickerRef.current) {
      clearInterval(tickerRef.current)
      tickerRef.current = null
    }
  }, [])

  const processAudio = useCallback(
    async (audioBlob: Blob) => {
      setStage("processing")
      setErrorMessage(null)

      try {
        const analysis = await analyzeAudioBlob(audioBlob)
        const extracted =
          pickPreferredBpm(analysis, { minBpm: 70, maxBpm: 120, fallback: DEFAULT_EXTRACTED_BPM }) ??
          DEFAULT_EXTRACTED_BPM
        setBpm(extracted)

        const response = await fetch("/api/xiaobai-create/drum-mapping", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ bpm: extracted }),
        })

        if (!response.ok) {
          throw new Error(`接口异常: ${response.status}`)
        }

        const data = (await response.json()) as MappingResponse
        setResult(data)

        const payloadBase = {
          bpm: extracted,
          bpmConfidence: analysis.confidence,
          bpmCandidates: analysis.candidates,
          matched: data.matched,
          alternatives: data.alternatives,
          matchedBy: data.matchedBy,
          recordingDurationMs: recordingMsRef.current || AUTO_STOP_RECORD_MS,
          recordingMimeType: audioBlob.type || "audio/webm",
          audioSize: audioBlob.size,
          createdAt: Date.now(),
        }

        let recordingDataUrl = ""
        try {
          recordingDataUrl = await blobToDataUrl(audioBlob)
        } catch (persistError) {
          console.warn("录音 dataUrl 生成失败，降级为仅保存 BPM 与映射结果:", persistError)
        }

        try {
          window.localStorage.setItem(
            STORAGE_KEY,
            JSON.stringify({
              ...payloadBase,
              ...(recordingDataUrl ? { recordingDataUrl } : {}),
            }),
          )
        } catch (persistError) {
          console.warn("写入鼓点缓存失败，降级重试写入精简数据:", persistError)
          try {
            window.localStorage.setItem(
              STORAGE_KEY,
              JSON.stringify({
                ...payloadBase,
                cacheFallback: true,
              }),
            )
          } catch (compactPersistError) {
            console.warn("写入精简鼓点缓存仍失败，但不阻断后续流程:", compactPersistError)
          }
        }

        setStage("done")

        autoJumpTimerRef.current = window.setTimeout(() => {
          router.push("/xiaobai-create/drum-audio")
        }, 200)
      } catch (error) {
        console.error(error)
        setErrorMessage("鼓点映射失败，请重试。")
        setStage("error")
      }
    },
    [router],
  )

  const startRecording = useCallback(async () => {
    if (isRecordingRef.current) {
      return
    }

    isRecordingRef.current = true
    setErrorMessage(null)
    setRecordingMs(0)
    recordingMsRef.current = 0
    setBpm(null)
    setResult(null)

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("当前浏览器不支持录音")
      }

      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      streamRef.current = stream

      const recorder = new MediaRecorder(stream)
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

        if (tickerRef.current) {
          clearInterval(tickerRef.current)
          tickerRef.current = null
        }
        if (autoStopTimerRef.current) {
          clearTimeout(autoStopTimerRef.current)
          autoStopTimerRef.current = null
        }

        tickerRef.current = setInterval(() => {
          setRecordingMs((prev) => {
            const next = Math.min(prev + 100, AUTO_STOP_RECORD_MS)
            recordingMsRef.current = next

            if (next >= AUTO_STOP_RECORD_MS && !autoStopTriggeredRef.current) {
              autoStopTriggeredRef.current = true
              stopRecording(true, "auto")
            }

            return next
          })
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
        const endAt = stopRequestedAtRef.current ?? performance.now()
        const elapsedMs =
          recordingStartAtRef.current === null ? recordingMsRef.current : Math.max(0, endAt - recordingStartAtRef.current)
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

        stopStream()

        const rawBlob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" })
        void (async () => {
          const normalizedBlob = await normalizeRecordingBlobDuration(rawBlob, finalDurationMs)
          const nextUrl = URL.createObjectURL(normalizedBlob)
          setAudioUrl((prev) => {
            if (prev) {
              URL.revokeObjectURL(prev)
            }
            return nextUrl
          })
          await processAudio(normalizedBlob)
        })()
      }

      recorder.start(250)
      setStage("recording")
    } catch (error) {
      console.error(error)
      isRecordingRef.current = false
      stopStream()
      setErrorMessage("无法启动录音，请开启麦克风权限。")
      setStage("error")
    }
  }, [processAudio, stopRecording, stopStream])

  const startCountdown = useCallback(() => {
    const sessionId = countdownSessionRef.current + 1
    countdownSessionRef.current = sessionId

    clearTimers()
    stopRecording(false, "reset")
    stopStream()
    isRecordingRef.current = false
    setStage("countdown")
    setCountdown(3)
    setRecordingMs(0)
    recordingMsRef.current = 0
    recordingStartAtRef.current = null
    stopRequestedAtRef.current = null
    autoStopTriggeredRef.current = false
    stopReasonRef.current = "none"
    setBpm(null)
    setResult(null)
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

  useEffect(() => {
    audioUrlRef.current = audioUrl
  }, [audioUrl])

  useEffect(() => {
    startCountdown()
  }, [startCountdown])

  useEffect(() => {
    return () => {
      clearTimers()
      stopRecording(false, "reset")
      stopStream()
      isRecordingRef.current = false
      if (audioUrlRef.current) {
        URL.revokeObjectURL(audioUrlRef.current)
        audioUrlRef.current = null
      }
    }
  }, [clearTimers, stopRecording, stopStream])

  const stageTip = useMemo(() => {
    if (stage === "countdown") return "准备好了就开始拍手，倒计时结束自动录音"
    if (stage === "recording") return "正在录音，请保持节奏稳定"
    if (stage === "processing") return "正在提取节拍并匹配鼓点"
    if (stage === "done") return "识别完成，正在进入下一步"
    return errorMessage || "识别失败，点击 next 重新录制"
  }, [errorMessage, stage])

  const topCounter = useMemo(() => {
    if (stage === "countdown") return ""
    if (stage === "recording") return "REC"
    if (stage === "processing") return "..."
    if (stage === "done") return "OK"
    return "!"
  }, [stage])

  const panelValue = useMemo(() => {
    if (stage === "recording") {
      return `${(recordingMs / 1000).toFixed(1)}s`
    }

    if (stage === "countdown") {
      // 倒计时阶段只让右上角数字跳动，录音面板保持静态预览值
      return "0.0s"
    }

    if (stage === "processing") {
      return "..."
    }

    if (stage === "done") {
      return `${bpm ?? "--"}bpm`
    }

    return "ERR"
  }, [bpm, recordingMs, stage])

  const goToPrevStep = useCallback(() => {
    router.push("/xiaobai-create")
  }, [router])

  const handleNext = useCallback(() => {
    if (stage === "processing") {
      return
    }

    if (stage === "done") {
      router.push("/xiaobai-create/drum-audio")
      return
    }

    startCountdown()
  }, [router, stage, startCountdown])

  useEscapeShortcut(goToPrevStep)

  return (
    <main className={styles.page}>
      <section className={styles.canvas}>
        <div className={styles.speechBubble}>打鼓，拍掌吧</div>

        {topCounter ? (
          <div className={styles.topCounter} aria-live="polite">
            {topCounter}
          </div>
        ) : null}

        <div className={`${styles.recordPanel} ${stage === "countdown" ? styles.recordPanelCountdown : ""}`}>
          {stage === "countdown" ? (
            <p className={styles.countdownOnPanel} aria-live="polite">
              {countdown}
            </p>
          ) : (
            <>
              <div className={styles.micCircle}>
                <Mic className={styles.micIcon} />
              </div>
              <p className={styles.timeValue}>{panelValue}</p>
              <p className={styles.panelHint}>{stageTip}</p>
            </>
          )}
        </div>

        <figure className={styles.catStage}>
          <video
            className={styles.catVideo}
            src={CAT_VIDEO_SRC}
            autoPlay
            loop
            muted
            playsInline
            preload="auto"
            aria-label="拍掌小猫"
          />
        </figure>

        <button type="button" onClick={goToPrevStep} className={`${styles.paperButton} ${styles.preButton}`}>
          pre
        </button>

        <button
          type="button"
          onClick={handleNext}
          disabled={stage === "processing"}
          className={`${styles.paperButton} ${styles.nextButton}`}
        >
          next
        </button>

        {result && stage === "done" && (
          <div className={styles.resultTag}>
            <span>{result.matched.name}</span>
            <span>{result.matched.targetBpm} BPM</span>
          </div>
        )}
      </section>
    </main>
  )
}
