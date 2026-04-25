"use client"

import { useRouter } from "next/navigation"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import styles from "./page.module.css"
import { useEscapeShortcut } from "@/hooks/use-escape-shortcut"
import { useSpaceShortcut } from "@/hooks/use-space-shortcut"
import { BEAT_PRESETS, renderPresetBeatToFile } from "@/lib/beatLibrary"

interface BeatMappingSnapshot {
  bpm?: number
  recordingDataUrl?: string
  recordingDurationMs?: number
}

interface DrumAudioItem {
  id: string
  presetId: string
  name: string
  style: string
  bpm: number
  bars: number
  description: string
  audioUrl: string
}

const STORAGE_KEY = "xiaobai-creation-drum-audio-v1"
const BEAT_MAPPING_STORAGE_KEY = "xiaobai-creation-beat-definition-v1"
const DEFAULT_BPM = 96
const PRESET_BARS = 2
const BATCH_SIZE = 3
const TARGET_RECORDING_DURATION_MS = 3000
const AUTO_PREVIEW_BEAT_DURATION_SEC = 6
const CATS = [{ key: "drum", label: "敲鼓小猫", src: "/start/cats/drum-cat.mp4", position: styles.catTopLeft }]

function shuffleArray<T>(array: T[]): T[] {
  const copied = [...array]
  for (let i = copied.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[copied[i], copied[j]] = [copied[j], copied[i]]
  }
  return copied
}

function pickPresetBatch(previousPresetIds: string[] = []): typeof BEAT_PRESETS {
  const findByIdOrPredicate = (id: string, predicate: (preset: (typeof BEAT_PRESETS)[number]) => boolean) => {
    return BEAT_PRESETS.find((preset) => preset.id === id) || BEAT_PRESETS.find(predicate) || null
  }

  const preferredFirst = findByIdOrPredicate("8beat-basic", (preset) => preset.id.includes("8beat"))
  const preferredSecond = findByIdOrPredicate("16beat-pop", (preset) => preset.id.includes("16beat"))

  const selected: (typeof BEAT_PRESETS)[number][] = []
  if (preferredFirst) {
    selected.push(preferredFirst)
  }
  if (preferredSecond && !selected.some((preset) => preset.id === preferredSecond.id)) {
    selected.push(preferredSecond)
  }

  const remaining = shuffleArray(BEAT_PRESETS.filter((preset) => !selected.some((picked) => picked.id === preset.id)))
  const previousThirdId = previousPresetIds[2]
  const thirdCandidate =
    remaining.find((preset) => preset.id !== previousThirdId) || remaining[0] || selected[0] || BEAT_PRESETS[0]

  if (thirdCandidate && !selected.some((preset) => preset.id === thirdCandidate.id)) {
    selected.push(thirdCandidate)
  }

  if (selected.length < BATCH_SIZE) {
    const fallback = shuffleArray(BEAT_PRESETS).filter((preset) => !selected.some((picked) => picked.id === preset.id))
    selected.push(...fallback.slice(0, BATCH_SIZE - selected.length))
  }

  return selected.slice(0, BATCH_SIZE)
}

function getBeatMappingSnapshot(): BeatMappingSnapshot {
  if (typeof window === "undefined") {
    return { bpm: DEFAULT_BPM }
  }

  try {
    const raw = window.localStorage.getItem(BEAT_MAPPING_STORAGE_KEY)
    if (!raw) {
      return { bpm: DEFAULT_BPM }
    }

    const parsed = JSON.parse(raw) as BeatMappingSnapshot
    const parsedBpm =
      typeof parsed.bpm === "number" && Number.isFinite(parsed.bpm) ? Math.round(parsed.bpm) : DEFAULT_BPM
    const recordingDataUrl =
      typeof parsed.recordingDataUrl === "string" && parsed.recordingDataUrl.length > 0
        ? parsed.recordingDataUrl
        : undefined
    const recordingDurationMs =
      typeof parsed.recordingDurationMs === "number" && Number.isFinite(parsed.recordingDurationMs)
        ? Math.max(0, Math.min(TARGET_RECORDING_DURATION_MS, Math.round(parsed.recordingDurationMs)))
        : TARGET_RECORDING_DURATION_MS

    return {
      bpm: Math.max(40, Math.min(220, parsedBpm)),
      recordingDataUrl,
      recordingDurationMs,
    }
  } catch (error) {
    console.error("读取鼓点定义缓存失败:", error)
    return { bpm: DEFAULT_BPM }
  }
}

export default function DrumAudioSelectionPage() {
  const router = useRouter()
  const [currentBatch, setCurrentBatch] = useState<DrumAudioItem[]>([])
  const [targetBpm, setTargetBpm] = useState(DEFAULT_BPM)
  const [recordingDataUrl, setRecordingDataUrl] = useState("")
  const [recordingDurationMs, setRecordingDurationMs] = useState(TARGET_RECORDING_DURATION_MS)
  const [recordingCurrentSec, setRecordingCurrentSec] = useState(0)
  const [recordingDurationSec, setRecordingDurationSec] = useState(Math.round(TARGET_RECORDING_DURATION_MS / 1000))
  const [selectedBeatIndex, setSelectedBeatIndex] = useState(0)
  const [isAutoPreviewing, setIsAutoPreviewing] = useState(false)
  const [autoPreviewError, setAutoPreviewError] = useState("")
  const [isGenerating, setIsGenerating] = useState(true)
  const [errorMessage, setErrorMessage] = useState("")
  const [initialized, setInitialized] = useState(false)

  const activeUrlsRef = useRef<string[]>([])
  const currentBatchRef = useRef<DrumAudioItem[]>([])
  const recordingAudioRef = useRef<HTMLAudioElement | null>(null)
  const beatAudioElementRef = useRef<Record<string, HTMLAudioElement | null>>({})
  const audioContextRef = useRef<AudioContext | null>(null)
  const previewRecordingBufferRef = useRef<AudioBuffer | null>(null)
  const previewBeatBuffersRef = useRef<AudioBuffer[]>([])
  const previewSignatureRef = useRef("")
  const previewSourcesRef = useRef<AudioBufferSourceNode[]>([])
  const previewTokenRef = useRef(0)
  const previewLoopTimerRef = useRef<number | null>(null)
  const currentBeatIndexRef = useRef(0)

  const stopAllBeatAudioElements = useCallback(() => {
    for (const audioElement of Object.values(beatAudioElementRef.current)) {
      if (!audioElement) {
        continue
      }
      try {
        audioElement.pause()
        audioElement.currentTime = 0
      } catch {
        // ignore
      }
    }
  }, [])

  const clearPreviewSources = useCallback(() => {
    if (previewLoopTimerRef.current) {
      window.clearTimeout(previewLoopTimerRef.current)
      previewLoopTimerRef.current = null
    }

    previewTokenRef.current += 1

    for (const source of previewSourcesRef.current) {
      try {
        source.stop()
      } catch {
        // ignore
      }
      try {
        source.disconnect()
      } catch {
        // ignore
      }
    }
    previewSourcesRef.current = []
    setIsAutoPreviewing(false)
    stopAllBeatAudioElements()
  }, [stopAllBeatAudioElements])

  const getAudioContext = useCallback(() => {
    if (audioContextRef.current) {
      return audioContextRef.current
    }

    const AudioContextCtor =
      window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioContextCtor) {
      throw new Error("当前浏览器不支持 WebAudio")
    }

    audioContextRef.current = new AudioContextCtor()
    return audioContextRef.current
  }, [])

  const decodeAudioFromUrl = useCallback(async (audioUrl: string, context: AudioContext) => {
    const response = await fetch(audioUrl)
    const arrayBuffer = await response.arrayBuffer()
    return await context.decodeAudioData(arrayBuffer.slice(0))
  }, [])

  const ensurePreviewBuffers = useCallback(async () => {
    if (!recordingDataUrl || currentBatch.length === 0) {
      return false
    }

    const signature = `${recordingDataUrl}|${currentBatch.map((item) => item.audioUrl).join("|")}`
    if (
      previewSignatureRef.current === signature &&
      previewRecordingBufferRef.current &&
      previewBeatBuffersRef.current.length === currentBatch.length
    ) {
      return true
    }

    const context = getAudioContext()
    const recordingBuffer = await decodeAudioFromUrl(recordingDataUrl, context)
    const beatBuffers = await Promise.all(currentBatch.map((item) => decodeAudioFromUrl(item.audioUrl, context)))

    previewSignatureRef.current = signature
    previewRecordingBufferRef.current = recordingBuffer
    previewBeatBuffersRef.current = beatBuffers
    return true
  }, [currentBatch, decodeAudioFromUrl, getAudioContext, recordingDataUrl])

  const schedulePreviewCycle = useCallback((startAt: number, token: number) => {
    if (token !== previewTokenRef.current) {
      return
    }

    const context = audioContextRef.current
    const recordingBuffer = previewRecordingBufferRef.current
    const beatBuffers = previewBeatBuffersRef.current
    const beatIndex = currentBeatIndexRef.current
    const beatBuffer = beatBuffers[beatIndex]

    if (!context || !recordingBuffer || !beatBuffer) {
      setIsAutoPreviewing(false)
      return
    }

    const recordingSource = context.createBufferSource()
    recordingSource.buffer = recordingBuffer
    recordingSource.connect(context.destination)

    const beatSource = context.createBufferSource()
    beatSource.buffer = beatBuffer
    beatSource.connect(context.destination)

    const beatDurationSec = Math.min(AUTO_PREVIEW_BEAT_DURATION_SEC, beatBuffer.duration)
    const chainDurationSec = recordingBuffer.duration + beatDurationSec

    recordingSource.start(startAt)
    beatSource.start(startAt + recordingBuffer.duration, 0, beatDurationSec)

    previewSourcesRef.current.push(recordingSource, beatSource)

    const releaseSource = (source: AudioBufferSourceNode) => {
      source.onended = null
      try {
        source.disconnect()
      } catch {
        // ignore
      }
      previewSourcesRef.current = previewSourcesRef.current.filter((item) => item !== source)
    }

    recordingSource.onended = () => releaseSource(recordingSource)
    beatSource.onended = () => releaseSource(beatSource)

    const nextStartAt = startAt + chainDurationSec
    const scheduleDelayMs = Math.max(0, (nextStartAt - context.currentTime - 0.25) * 1000)

    previewLoopTimerRef.current = window.setTimeout(() => {
      if (token !== previewTokenRef.current) {
        return
      }
      schedulePreviewCycle(nextStartAt, token)
    }, scheduleDelayMs)
  }, [])

  const startAutoPreviewWithBeat = useCallback(async (beatIndex: number) => {
    if (!recordingDataUrl || currentBatch.length === 0) {
      return
    }

    const safeIndex = Math.min(Math.max(0, beatIndex), currentBatch.length - 1)
    const selectedBeat = currentBatch[safeIndex]
    currentBeatIndexRef.current = safeIndex
    setSelectedBeatIndex(safeIndex)
    setAutoPreviewError("")

    if (typeof window !== "undefined") {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          history: [currentBatch],
          currentIndex: 0,
          selectedBeatIndex: safeIndex,
          selectedBeatId: selectedBeat?.id ?? null,
          generatedBy: "auto-bpm",
          sourceBpm: targetBpm,
          createdAt: Date.now(),
        }),
      )
    }

    clearPreviewSources()
    const token = previewTokenRef.current

    try {
      const context = getAudioContext()
      await ensurePreviewBuffers()
      if (context.state === "suspended") {
        await context.resume()
      }

      if (token !== previewTokenRef.current) {
        return
      }
      const startAt = context.currentTime + 0.03
      setIsAutoPreviewing(true)
      schedulePreviewCycle(startAt, token)
    } catch (error) {
      setIsAutoPreviewing(false)
      setAutoPreviewError(error instanceof Error ? error.message : "自动播放失败，请按 F/G/H 重试")
    }
  }, [clearPreviewSources, currentBatch, ensurePreviewBuffers, getAudioContext, recordingDataUrl, schedulePreviewCycle, targetBpm])

  const persistBatch = useCallback((batch: DrumAudioItem[], selectedIndex = 0) => {
    if (typeof window === "undefined") {
      return
    }

    const safeIndex = Math.min(Math.max(0, selectedIndex), Math.max(0, batch.length - 1))
    const selectedBeat = batch[safeIndex]

    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        history: [batch],
        currentIndex: 0,
        selectedBeatIndex: safeIndex,
        selectedBeatId: selectedBeat?.id ?? null,
        generatedBy: "auto-bpm",
        sourceBpm: targetBpm,
        createdAt: Date.now(),
      }),
    )
  }, [targetBpm])

  const generateBatch = useCallback(async () => {
    setIsGenerating(true)
    setErrorMessage("")

    try {
      const previousPresetIds = currentBatchRef.current.map((item) => item.presetId)
      const selectedPresets = pickPresetBatch(previousPresetIds)

      const nextBatch = await Promise.all(
        selectedPresets.map(async (preset, index) => {
          const beatFile = await renderPresetBeatToFile(preset, targetBpm, PRESET_BARS)
          const beatUrl = URL.createObjectURL(beatFile)

          return {
            id: `${preset.id}-${targetBpm}-${Date.now()}-${index}`,
            presetId: preset.id,
            name: preset.name,
            style: "内置 Beat",
            bpm: targetBpm,
            bars: PRESET_BARS,
            description: preset.description,
            audioUrl: beatUrl,
          } satisfies DrumAudioItem
        }),
      )

      for (const staleUrl of activeUrlsRef.current) {
        URL.revokeObjectURL(staleUrl)
      }
      activeUrlsRef.current = nextBatch.map((item) => item.audioUrl)

      setCurrentBatch(nextBatch)
      currentBatchRef.current = nextBatch
      persistBatch(nextBatch, 0)
    } catch (error) {
      console.error("生成鼓点候选失败:", error)
      setErrorMessage(error instanceof Error ? error.message : "候选 Beat 生成失败，请重试")
    } finally {
      setIsGenerating(false)
    }
  }, [persistBatch, targetBpm])

  useEffect(() => {
    const snapshot = getBeatMappingSnapshot()
    const nextBpm = snapshot.bpm ?? DEFAULT_BPM
    setTargetBpm(nextBpm)
    setRecordingDataUrl(snapshot.recordingDataUrl || "")
    setRecordingDurationMs(snapshot.recordingDurationMs ?? TARGET_RECORDING_DURATION_MS)
    setRecordingCurrentSec(0)
    setRecordingDurationSec(Math.max(1, Math.round((snapshot.recordingDurationMs ?? TARGET_RECORDING_DURATION_MS) / 1000)))
    setInitialized(true)
  }, [])

  useEffect(() => {
    if (!recordingDataUrl) {
      return
    }

    const audio = recordingAudioRef.current
    if (!audio) {
      return
    }

    const fallbackDurationSec = Math.max(1, Math.round(recordingDurationMs / 1000))

    const handleLoadedMetadata = () => {
      const duration = Number.isFinite(audio.duration) && audio.duration > 0
        ? Math.round(audio.duration)
        : fallbackDurationSec
      setRecordingDurationSec(Math.max(1, duration))
    }

    const handleTimeUpdate = () => {
      setRecordingCurrentSec(Math.max(0, Math.floor(audio.currentTime)))
    }

    const handleEnded = () => {
      setRecordingCurrentSec(0)
    }

    audio.addEventListener("loadedmetadata", handleLoadedMetadata)
    audio.addEventListener("timeupdate", handleTimeUpdate)
    audio.addEventListener("ended", handleEnded)

    handleLoadedMetadata()

    return () => {
      audio.removeEventListener("loadedmetadata", handleLoadedMetadata)
      audio.removeEventListener("timeupdate", handleTimeUpdate)
      audio.removeEventListener("ended", handleEnded)
    }
  }, [recordingDataUrl, recordingDurationMs])

  useEffect(() => {
    if (!initialized || isGenerating) {
      return
    }
    if (!recordingDataUrl || currentBatch.length === 0) {
      return
    }

    void startAutoPreviewWithBeat(0)
  }, [currentBatch, initialized, isGenerating, recordingDataUrl, startAutoPreviewWithBeat])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat) {
        return
      }

      const key = event.key.toUpperCase()
      if (key === "F") {
        event.preventDefault()
        void startAutoPreviewWithBeat(0)
        return
      }
      if (key === "G") {
        event.preventDefault()
        void startAutoPreviewWithBeat(1)
        return
      }
      if (key === "H") {
        event.preventDefault()
        void startAutoPreviewWithBeat(2)
      }
    }

    window.addEventListener("keydown", onKeyDown)
    return () => {
      window.removeEventListener("keydown", onKeyDown)
    }
  }, [startAutoPreviewWithBeat])

  useEffect(() => {
    return () => {
      clearPreviewSources()
      if (audioContextRef.current) {
        void audioContextRef.current.close()
        audioContextRef.current = null
      }
    }
  }, [clearPreviewSources])

  useEffect(() => {
    if (!initialized) {
      return
    }
    void generateBatch()
  }, [generateBatch, initialized])

  const pageHint = useMemo(() => {
    if (isGenerating) {
      return "系统已自动根据你的录音 BPM 生成候选 Beat..."
    }
    return `已按 ${targetBpm} BPM 自动生成候选，可直接试听并按空格进入下一步。`
  }, [isGenerating, targetBpm])

  const recordingTimeLabel = useMemo(() => {
    const format = (sec: number) => {
      const m = Math.floor(sec / 60)
      const s = sec % 60
      return `${m}:${String(s).padStart(2, "0")}`
    }

    return `${format(recordingCurrentSec)}/${format(recordingDurationSec)}`
  }, [recordingCurrentSec, recordingDurationSec])

  const goNextStep = useCallback(() => {
    router.push("/xiaobai-create/humming-definition")
  }, [router])

  const goToPrevStep = useCallback(() => {
    router.push("/xiaobai-create/beat-definition")
  }, [router])

  const handleMouseDownWithoutFocus = useCallback((event: React.MouseEvent<HTMLButtonElement>) => {
    event.preventDefault()
  }, [])

  useSpaceShortcut(goNextStep, { enabled: !isGenerating && currentBatch.length > 0 })
  useEscapeShortcut(goToPrevStep)

  return (
    <main className={styles.page}>
      <div className={styles.board}>
        <div className={styles.topRow}>
          <h1 className={styles.paperTitle}>选一个鼓吧</h1>
          <button
            type="button"
            onMouseDown={handleMouseDownWithoutFocus}
            onClick={() => void generateBatch()}
            disabled={isGenerating}
            className={`${styles.paperButton} ${styles.switchButton}`}
          >
            {isGenerating ? "生成中" : "切换"}
          </button>
        </div>

        <div className={styles.mainRow}>
          <section className={styles.beatColumn}>
            {(currentBatch.length === 0 ? Array.from({ length: BATCH_SIZE }, (_, idx) => idx) : currentBatch).map(
              (entry, index) => {
                if (typeof entry === "number") {
                  return <div key={`placeholder-${entry}`} className={styles.beatCardPlaceholder} />
                }

                const item = entry
                const keyLabel = index === 0 ? "F" : index === 1 ? "G" : "H"

                return (
                  <button
                    key={item.id}
                    type="button"
                    onMouseDown={handleMouseDownWithoutFocus}
                    onClick={() => void startAutoPreviewWithBeat(index)}
                    className={`${styles.beatCard} ${selectedBeatIndex === index ? styles.beatCardActive : ""}`}
                  >
                    <div className={styles.beatCardHeader}>
                      <span className={styles.beatName}>{item.name}</span>
                      <span className={styles.beatBpm}>
                        {item.bpm} BPM · {item.bars} 小节
                      </span>
                    </div>
                    <p className={styles.beatDesc}>{item.description}</p>
                    <p className={styles.beatMeta}>键位 {keyLabel}</p>
                    <audio
                      ref={(element) => {
                        beatAudioElementRef.current[item.id] = element
                      }}
                      preload="none"
                      className={styles.hiddenAudio}
                    >
                      <source src={item.audioUrl} type="audio/wav" />
                    </audio>
                  </button>
                )
              },
            )}
          </section>

          <aside className={styles.catColumn}>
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
          </aside>
        </div>

        <div className={styles.bottomRow}>
          <button
            type="button"
            onMouseDown={handleMouseDownWithoutFocus}
            onClick={goToPrevStep}
            className={`${styles.paperButton} ${styles.preButton}`}
          >
            pre
          </button>
          <p className={styles.statusLine}>
            {pageHint} · 预听：{isAutoPreviewing ? "播放中" : "等待"} {autoPreviewError ? `· ${autoPreviewError}` : ""}
            {recordingDataUrl ? ` · 录音 ${recordingTimeLabel}` : ""}
            {errorMessage ? ` · ${errorMessage}` : ""}
          </p>
          <button
            type="button"
            onMouseDown={handleMouseDownWithoutFocus}
            onClick={goNextStep}
            className={`${styles.paperButton} ${styles.nextButton}`}
          >
            next
          </button>
        </div>

        {recordingDataUrl ? (
          <audio ref={recordingAudioRef} preload="metadata" src={recordingDataUrl} className={styles.hiddenAudio} />
        ) : null}
      </div>
    </main>
  )
}
