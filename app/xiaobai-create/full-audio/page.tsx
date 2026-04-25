"use client"

import { useRouter } from "next/navigation"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import { useEscapeShortcut } from "@/hooks/use-escape-shortcut"
import { useSpaceShortcut } from "@/hooks/use-space-shortcut"
import styles from "./page.module.css"

interface FullAudioItem {
  id: string
  name: string
  style: string
  bpm: number
  description: string
  audioUrl: string
}

type FullAudioBatch = [FullAudioItem, FullAudioItem, FullAudioItem]

interface FullAudioState {
  history: FullAudioBatch[]
  currentIndex: number
  selectedAudioId: string | null
  hydrated: boolean
}

interface HummingTrackSnapshot {
  id?: unknown
  title?: unknown
  style?: unknown
  arrangement?: unknown
  audioPreviewUrl?: unknown
}

const STORAGE_KEY = "xiaobai-creation-full-audio-v2"
const HUMMING_RESULT_STORAGE_KEY = "xiaobai-creation-humming-definition-v1"
const MAX_HISTORY_COUNT = 60
const VERSION_LABELS = ["完整版本 A", "完整版本 B", "完整版本 C"] as const
const AUDIO_FALLBACKS = ["/audio/KickBass.wav", "/audio/Snare.wav", "/audio/HitHat close.wav"] as const
const KEY_LABELS = ["F", "G", "H"] as const

const NOTES = [
  { key: "n1", symbol: "\u266A", className: styles.noteOne },
  { key: "n2", symbol: "\u266C", className: styles.noteTwo },
  { key: "n3", symbol: "\u266B", className: styles.noteThree },
  { key: "n4", symbol: "\u266A", className: styles.noteFour },
]

const CATS = [
  { key: "drum", label: "敲鼓小猫", src: "/start/cats/drum-cat.mp4", position: styles.catTopLeft },
  { key: "guitar", label: "弹吉他小猫", src: "/start/cats/guitar-cat.mp4", position: styles.catTopRight },
  { key: "piano", label: "弹钢琴小猫", src: "/start/cats/piano-cat.mp4", position: styles.catBottomLeft },
]

const DEFAULT_BATCHES: FullAudioBatch[] = [
  [
    {
      id: "full-pop-a",
      name: "晴空节拍 · 完整版本 A",
      style: "流行 Pop",
      bpm: 96,
      description: "主歌清晰，副歌逐步推进，适合标准流行结构。",
      audioUrl: AUDIO_FALLBACKS[0],
    },
    {
      id: "full-pop-b",
      name: "晴空节拍 · 完整版本 B",
      style: "流行 Pop",
      bpm: 100,
      description: "增强副歌和声与打击乐，整体更明亮。",
      audioUrl: AUDIO_FALLBACKS[1],
    },
    {
      id: "full-pop-c",
      name: "晴空节拍 · 完整版本 C",
      style: "流行 Pop",
      bpm: 104,
      description: "强化间奏与桥段，舞台推进感更强。",
      audioUrl: AUDIO_FALLBACKS[2],
    },
  ],
  [
    {
      id: "full-folk-a",
      name: "路灯下的低语 · 完整版本 A",
      style: "民谣 Folk",
      bpm: 82,
      description: "木吉他主导，保留叙事感与空间感。",
      audioUrl: AUDIO_FALLBACKS[0],
    },
    {
      id: "full-folk-b",
      name: "路灯下的低语 · 完整版本 B",
      style: "民谣 Folk",
      bpm: 86,
      description: "低频和鼓层更厚，副歌包裹感更足。",
      audioUrl: AUDIO_FALLBACKS[1],
    },
    {
      id: "full-folk-c",
      name: "路灯下的低语 · 完整版本 C",
      style: "民谣 Folk",
      bpm: 90,
      description: "加入律动打击，段落推进更明显。",
      audioUrl: AUDIO_FALLBACKS[2],
    },
  ],
  [
    {
      id: "full-dance-a",
      name: "夜航频率 · 完整版本 A",
      style: "电子 Dance",
      bpm: 122,
      description: "低频突出，适合强节奏聆听。",
      audioUrl: AUDIO_FALLBACKS[0],
    },
    {
      id: "full-dance-b",
      name: "夜航频率 · 完整版本 B",
      style: "电子 Dance",
      bpm: 126,
      description: "Drop 前后对比更明显，能量释放更快。",
      audioUrl: AUDIO_FALLBACKS[1],
    },
    {
      id: "full-dance-c",
      name: "夜航频率 · 完整版本 C",
      style: "电子 Dance",
      bpm: 130,
      description: "节奏层更密集，适合高能段落。",
      audioUrl: AUDIO_FALLBACKS[2],
    },
  ],
]

const initialState: FullAudioState = {
  history: [],
  currentIndex: 0,
  selectedAudioId: null,
  hydrated: false,
}

function getNonEmptyString(value: unknown, fallback: string): string {
  if (typeof value !== "string") {
    return fallback
  }

  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : fallback
}

function shuffleArray<T>(array: T[]): T[] {
  const copied = [...array]
  for (let i = copied.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[copied[i], copied[j]] = [copied[j], copied[i]]
  }
  return copied
}

function serializeBatch(batch: FullAudioBatch): string {
  return batch.map((item) => item.id).join("|")
}

function getBatchSignature(batches: FullAudioBatch[]): string {
  return batches.map((batch) => serializeBatch(batch)).join("||")
}

function isValidItem(item: unknown): item is FullAudioItem {
  if (!item || typeof item !== "object") {
    return false
  }

  const target = item as Partial<FullAudioItem>
  return (
    typeof target.id === "string" &&
    typeof target.name === "string" &&
    typeof target.style === "string" &&
    typeof target.bpm === "number" &&
    Number.isFinite(target.bpm) &&
    typeof target.description === "string" &&
    typeof target.audioUrl === "string"
  )
}

function isValidBatch(batch: unknown): batch is FullAudioBatch {
  return Array.isArray(batch) && batch.length === 3 && batch.every((item) => isValidItem(item))
}

function pickDifferentBatch(candidates: FullAudioBatch[], currentBatch?: FullAudioBatch): FullAudioBatch {
  if (candidates.length === 0) {
    return DEFAULT_BATCHES[0]
  }

  if (!currentBatch || candidates.length === 1) {
    return candidates[Math.floor(Math.random() * candidates.length)]
  }

  const currentSerialized = serializeBatch(currentBatch)
  const filtered = candidates.filter((batch) => serializeBatch(batch) !== currentSerialized)

  if (filtered.length === 0) {
    return candidates[0]
  }

  return filtered[Math.floor(Math.random() * filtered.length)]
}

function appendHistory(state: FullAudioState, nextBatch: FullAudioBatch): FullAudioState {
  const historyBeforeCurrent = state.history.slice(0, state.currentIndex + 1)
  const currentBatch = historyBeforeCurrent[historyBeforeCurrent.length - 1]

  if (currentBatch && serializeBatch(currentBatch) === serializeBatch(nextBatch)) {
    return {
      ...state,
      history: historyBeforeCurrent,
      currentIndex: historyBeforeCurrent.length - 1,
      selectedAudioId: nextBatch[0]?.id || state.selectedAudioId,
    }
  }

  const appended = [...historyBeforeCurrent, nextBatch]
  const finalHistory = appended.length > MAX_HISTORY_COUNT ? appended.slice(appended.length - MAX_HISTORY_COUNT) : appended

  return {
    ...state,
    history: finalHistory,
    currentIndex: finalHistory.length - 1,
    selectedAudioId: nextBatch[0]?.id || state.selectedAudioId,
  }
}

function buildBatchesFromHummingResult(): FullAudioBatch[] {
  if (typeof window === "undefined") {
    return DEFAULT_BATCHES
  }

  try {
    const raw = window.localStorage.getItem(HUMMING_RESULT_STORAGE_KEY)
    if (!raw) {
      return DEFAULT_BATCHES
    }

    const parsed = JSON.parse(raw) as { tracks?: unknown }
    if (!Array.isArray(parsed.tracks) || parsed.tracks.length === 0) {
      return DEFAULT_BATCHES
    }

    const generatedBatches: FullAudioBatch[] = []

    parsed.tracks.forEach((track, trackIndex) => {
      if (!track || typeof track !== "object") {
        return
      }

      const record = track as HummingTrackSnapshot
      const trackId = getNonEmptyString(record.id, `track-${trackIndex + 1}`)
      const title = getNonEmptyString(record.title, `作品 ${trackIndex + 1}`)
      const style = getNonEmptyString(record.style, "未命名风格")
      const arrangement = getNonEmptyString(record.arrangement, "完整编曲版本")
      const rawAudioUrl = getNonEmptyString(record.audioPreviewUrl, AUDIO_FALLBACKS[trackIndex % AUDIO_FALLBACKS.length])
      const baseAudioUrl = rawAudioUrl.startsWith("blob:") ? AUDIO_FALLBACKS[trackIndex % AUDIO_FALLBACKS.length] : rawAudioUrl

      const batch: FullAudioBatch = VERSION_LABELS.map((label, versionIndex) => ({
        id: `${trackId}-full-${versionIndex + 1}`,
        name: `${title} · ${label}`,
        style,
        bpm: 88 + ((trackIndex * 9 + versionIndex * 4) % 44),
        description: `${arrangement}，${label}。`,
        audioUrl: baseAudioUrl,
      })) as FullAudioBatch

      generatedBatches.push(batch)
    })

    if (generatedBatches.length > 0) {
      return shuffleArray(generatedBatches)
    }
  } catch (error) {
    console.error("读取哼唱生成结果失败:", error)
  }

  return DEFAULT_BATCHES
}

function getAudioMimeType(audioUrl: string): string {
  if (audioUrl.startsWith("data:")) {
    const matched = /^data:([^;,]+)[;,]/i.exec(audioUrl)
    if (matched?.[1]) {
      return matched[1].toLowerCase()
    }
  }

  const normalized = audioUrl.toLowerCase()
  if (normalized.endsWith(".mp3")) {
    return "audio/mpeg"
  }
  if (normalized.endsWith(".wav")) {
    return "audio/wav"
  }
  if (normalized.endsWith(".ogg")) {
    return "audio/ogg"
  }
  return "audio/wav"
}

function compactHistoryForStorage(history: FullAudioBatch[]): FullAudioBatch[] {
  return history.map(
    (batch) =>
      batch.map((item) => ({
        ...item,
        audioUrl: item.audioUrl.startsWith("data:") ? "" : item.audioUrl,
      })) as FullAudioBatch,
  )
}

export default function FullAudioSelectionPage() {
  const router = useRouter()
  const [state, setState] = useState<FullAudioState>(initialState)
  const [batches, setBatches] = useState<FullAudioBatch[]>(DEFAULT_BATCHES)
  const [playbackHint, setPlaybackHint] = useState("")
  const audioElementRef = useRef<Record<string, HTMLAudioElement | null>>({})
  const autoPlayedBatchRef = useRef("")

  const stopAllAudioElements = useCallback(() => {
    for (const audioElement of Object.values(audioElementRef.current)) {
      if (!audioElement) {
        continue
      }
      try {
        audioElement.pause()
        audioElement.currentTime = 0
      } catch {
        // ignore pause/reset errors
      }
    }
  }, [])

  useEffect(() => {
    if (typeof window === "undefined") {
      return
    }

    const availableBatches = buildBatchesFromHummingResult()
    setBatches(availableBatches)

    const batchesSignature = getBatchSignature(availableBatches)

    try {
      const raw = window.localStorage.getItem(STORAGE_KEY)
      if (!raw) {
        const initialBatch = pickDifferentBatch(availableBatches)
        setState({
          history: [initialBatch],
          currentIndex: 0,
          selectedAudioId: initialBatch[0]?.id || null,
          hydrated: true,
        })
        return
      }

      const parsed = JSON.parse(raw) as {
        history?: unknown
        currentIndex?: unknown
        batchesSignature?: unknown
        selectedAudioId?: unknown
      }

      const signatureMatched = parsed.batchesSignature === batchesSignature
      const restoredHistory = Array.isArray(parsed.history) ? parsed.history.filter((batch) => isValidBatch(batch)) : []
      const availableAudioById = new Map<string, string>()
      for (const batch of availableBatches) {
        for (const item of batch) {
          availableAudioById.set(item.id, item.audioUrl)
        }
      }
      const hydratedHistory = restoredHistory.map(
        (batch) =>
          batch.map((item, index) => ({
            ...item,
            audioUrl: availableAudioById.get(item.id) || getNonEmptyString(item.audioUrl, AUDIO_FALLBACKS[index % AUDIO_FALLBACKS.length]),
          })) as FullAudioBatch,
      )

      if (!signatureMatched || hydratedHistory.length === 0) {
        const initialBatch = pickDifferentBatch(availableBatches)
        setState({
          history: [initialBatch],
          currentIndex: 0,
          selectedAudioId: initialBatch[0]?.id || null,
          hydrated: true,
        })
        return
      }

      const history = hydratedHistory.slice(-MAX_HISTORY_COUNT)
      const rawIndex = typeof parsed.currentIndex === "number" ? parsed.currentIndex : history.length - 1
      const currentIndex = Math.min(Math.max(0, Math.floor(rawIndex)), history.length - 1)
      const currentBatch = history[currentIndex]
      const selectedAudioId =
        typeof parsed.selectedAudioId === "string" && currentBatch?.some((item) => item.id === parsed.selectedAudioId)
          ? parsed.selectedAudioId
          : currentBatch?.[0]?.id || null

      setState({
        history,
        currentIndex,
        selectedAudioId,
        hydrated: true,
      })
    } catch (error) {
      console.error("恢复完整音频选择状态失败:", error)
      const initialBatch = pickDifferentBatch(availableBatches)
      setState({
        history: [initialBatch],
        currentIndex: 0,
        selectedAudioId: initialBatch[0]?.id || null,
        hydrated: true,
      })
    }
  }, [])

  useEffect(() => {
    if (!state.hydrated || typeof window === "undefined") {
      return
    }

    const payload = {
      history: state.history,
      currentIndex: state.currentIndex,
      selectedAudioId: state.selectedAudioId,
      batchesSignature: getBatchSignature(batches),
    }

    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload))
    } catch (error) {
      console.warn("完整音频缓存超额，降级为轻量缓存:", error)
      try {
        const currentBatch = state.history[state.currentIndex]
        const fallbackHistory = currentBatch ? [currentBatch] : state.history.slice(-1)
        window.localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({
            ...payload,
            history: compactHistoryForStorage(fallbackHistory),
            currentIndex: 0,
            selectedAudioId: fallbackHistory[0]?.[0]?.id || payload.selectedAudioId,
            storageMode: "compact",
          }),
        )
      } catch (compactError) {
        console.warn("写入轻量完整音频缓存仍失败，忽略缓存但不阻断页面:", compactError)
      }
    }
  }, [batches, state])

  const currentBatch = useMemo(() => state.history[state.currentIndex], [state.history, state.currentIndex])
  const selectedItem = useMemo(
    () => currentBatch?.find((item) => item.id === state.selectedAudioId) || currentBatch?.[0] || null,
    [currentBatch, state.selectedAudioId],
  )

  useEffect(() => {
    if (!currentBatch) {
      return
    }

    if (!state.selectedAudioId || !currentBatch.some((item) => item.id === state.selectedAudioId)) {
      setState((prev) => ({
        ...prev,
        selectedAudioId: currentBatch[0]?.id || null,
      }))
    }
  }, [currentBatch, state.selectedAudioId])

  const playItem = useCallback(
    async (item: FullAudioItem | null | undefined) => {
      if (!item) {
        return
      }

      const audioElement = audioElementRef.current[item.id]
      if (!audioElement) {
        return
      }

      stopAllAudioElements()
      audioElement.currentTime = 0
      try {
        await audioElement.play()
        setPlaybackHint("")
      } catch (error) {
        console.warn("自动播放受限:", error)
        setPlaybackHint("自动播放可能被浏览器拦截，可按 F/G/H 或点击卡片重试。")
      }
    },
    [stopAllAudioElements],
  )

  const selectAndPlayByIndex = useCallback(
    (index: number) => {
      if (!currentBatch) {
        return
      }

      const safeIndex = Math.min(Math.max(index, 0), currentBatch.length - 1)
      const target = currentBatch[safeIndex]
      if (!target) {
        return
      }

      setState((prev) => ({
        ...prev,
        selectedAudioId: target.id,
      }))
      void playItem(target)
    },
    [currentBatch, playItem],
  )

  useEffect(() => {
    if (!state.hydrated || !currentBatch) {
      return
    }

    const batchKey = currentBatch.map((item) => item.id).join("|")
    if (autoPlayedBatchRef.current === batchKey) {
      return
    }

    autoPlayedBatchRef.current = batchKey
    setState((prev) => ({
      ...prev,
      selectedAudioId: currentBatch[0]?.id || null,
    }))

    window.setTimeout(() => {
      void playItem(currentBatch[0])
    }, 0)
  }, [currentBatch, playItem, state.hydrated])

  useEffect(() => {
    if (!state.hydrated) {
      return
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat) {
        return
      }

      const key = event.key.toUpperCase()
      if (key === "F") {
        event.preventDefault()
        selectAndPlayByIndex(0)
        return
      }
      if (key === "G") {
        event.preventDefault()
        selectAndPlayByIndex(1)
        return
      }
      if (key === "H") {
        event.preventDefault()
        selectAndPlayByIndex(2)
      }
    }

    window.addEventListener("keydown", onKeyDown)
    return () => {
      window.removeEventListener("keydown", onKeyDown)
    }
  }, [selectAndPlayByIndex, state.hydrated])

  useEffect(() => {
    stopAllAudioElements()
  }, [state.currentIndex, stopAllAudioElements])

  useEffect(() => {
    return () => {
      stopAllAudioElements()
    }
  }, [stopAllAudioElements])

  const goToNextStep = useCallback(() => {
    router.push("/xiaobai-create/showcase")
  }, [router])

  const goToPrevStep = useCallback(() => {
    router.push("/xiaobai-create/humming-definition")
  }, [router])

  useSpaceShortcut(goToNextStep, { enabled: state.hydrated && Boolean(selectedItem) })
  useEscapeShortcut(goToPrevStep, { enabled: state.hydrated })

  return (
    <main className={styles.page}>
      <div className={styles.stage}>
        <header className={styles.topRow}>
          <h1 className={styles.paperTitle}>选一个歌吧</h1>
          <button
            type="button"
            onClick={() => {
              setState((prev) => {
                const current = prev.history[prev.currentIndex]
                const nextBatch = pickDifferentBatch(batches, current)
                return appendHistory(prev, nextBatch)
              })
            }}
            disabled={batches.length === 0}
            className={`${styles.paperButton} ${styles.switchButton}`}
          >
            切换
          </button>
        </header>

        <section className={styles.contentRow}>
          <div className={styles.contentGrid}>
            <aside className={styles.leftRail} aria-hidden="true">
              {CATS.filter((cat) => cat.key === "drum").map((cat) => (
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

            <div className={styles.songList}>
              {(currentBatch || []).map((item, index) => {
                const isSelected = state.selectedAudioId === item.id

                return (
                  <button
                    key={`${item.id}-${index}`}
                    type="button"
                    onClick={() => {
                      selectAndPlayByIndex(index)
                    }}
                    className={`${styles.songCard} ${isSelected ? styles.songCardActive : ""}`}
                  >
                    <div className={styles.songCardTop}>
                      <p className={styles.songName}>{item.name}</p>
                      <span className={styles.songTag}>
                        {item.style} · {item.bpm} BPM
                      </span>
                    </div>
                    <p className={styles.songDescription}>{item.description}</p>
                    <p className={styles.songMeta}>键位：{KEY_LABELS[index]}</p>
                    {isSelected ? <p className={styles.selectedHint}>已选中，将用于下一步展示</p> : null}

                    <audio
                      ref={(element) => {
                        audioElementRef.current[item.id] = element
                      }}
                      preload="metadata"
                      className={styles.hiddenAudio}
                    >
                      <source src={item.audioUrl} type={getAudioMimeType(item.audioUrl)} />
                    </audio>
                  </button>
                )
              })}
            </div>

            <aside className={styles.rightRail} aria-hidden="true">
              <div className={styles.notes}>
                {NOTES.map((note) => (
                  <span key={note.key} className={`${styles.note} ${note.className}`}>
                    {note.symbol}
                  </span>
                ))}
              </div>

              {CATS.filter((cat) => cat.key !== "drum").map((cat) => (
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
        </section>

        <div className={styles.bottomRow}>
          <button type="button" onClick={goToPrevStep} className={`${styles.paperButton} ${styles.navButton}`}>
            pre
          </button>
          <button
            type="button"
            onClick={goToNextStep}
            disabled={!selectedItem}
            className={`${styles.paperButton} ${styles.navButton}`}
          >
            next
          </button>
        </div>

        <div className={styles.metaRow}>
          <span>批次记录：{state.currentIndex + 1} / {state.history.length}</span>
          <span>快捷键：F/G/H 试听 · Space 下一步 · Esc 返回</span>
        </div>
        <div className={styles.historyTrack} aria-hidden="true" />
        {playbackHint ? <p className={styles.playbackHint}>{playbackHint}</p> : null}
      </div>
    </main>
  )
}
