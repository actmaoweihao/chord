"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { ArrowLeft, Pause, Play, RotateCcw, Trophy } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { useEscapeShortcut } from "@/hooks/use-escape-shortcut"
import { cn } from "@/lib/utils"
import { useAudio } from "@/lib/audio"

interface FullAudioItem {
  id: string
  name: string
  style: string
  bpm: number
  description: string
  audioUrl: string
}

type FullAudioBatch = [FullAudioItem, FullAudioItem, FullAudioItem]

interface ShowcaseSong {
  title: string
  lyrics: string
  audioUrl: string
  bpm: number
}

interface RhythmEvent {
  id: string
  lineId: string
  triggerMs: number
  signal: number
  chord: string
  key: string
}

interface RhythmLine {
  id: string
  text: string
  startMs: number
  endMs: number
  prompts: RhythmEvent[]
}

interface RhythmChart {
  lines: RhythmLine[]
  events: RhythmEvent[]
  durationMs: number
}

interface PerformanceResultSnapshot {
  title: string
  bpm: number
  score: number
  accuracy: number
  maxCombo: number
  perfectCount: number
  goodCount: number
  missCount: number
  totalJudged: number
  totalEvents: number
  completedAt: number
}

type JudgeType = "perfect" | "good" | "miss" | "free"

interface JudgeFeedback {
  token: number
  type: JudgeType
  text: string
}

const LYRICS_STORAGE_KEY = "xiaobai-creation-lyrics-v1"
const FULL_AUDIO_STORAGE_KEY = "xiaobai-creation-full-audio-v2"
const SHOWCASE_CACHE_KEY = "xiaobai-creation-showcase-current-v1"
const PERFORMANCE_RESULT_STORAGE_KEY = "xiaobai-creation-performance-result-v1"
const DEFAULT_LYRICS = "还没有检测到歌词，请先回到前面的步骤生成歌词。"
const DEFAULT_SONG_TITLE = "我的创作歌曲"
const DEFAULT_AUDIO_URL = ""
const DEFAULT_BPM = 96

const PERFECT_WINDOW_MS = 70
const GOOD_WINDOW_MS = 140

const KEYBOARD_MAPPING = [
  { key: "Q", signal: 1, label: "点左", chord: "Em" },
  { key: "W", signal: 2, label: "点右", chord: "C" },
  { key: "E", signal: 3, label: "踏左", chord: "G" },
  { key: "R", signal: 4, label: "踏右", chord: "D" },
  { key: "T", signal: 5, label: "跺左", chord: "Am" },
  { key: "Y", signal: 6, label: "跺右", chord: "F" },
] as const

const SIGNAL_TO_CHORD: Record<number, string> = Object.fromEntries(
  KEYBOARD_MAPPING.map((item) => [item.signal, item.chord]),
) as Record<number, string>

const KEY_TO_SIGNAL: Record<string, number> = Object.fromEntries(
  KEYBOARD_MAPPING.map((item) => [item.key, item.signal]),
) as Record<string, number>

const SIGNAL_PATTERNS: number[][] = [
  [1, 2, 3, 4, 2, 5, 3, 6],
  [2, 4, 1, 3, 2, 6, 1, 5],
  [1, 3, 5, 2, 4, 6, 2, 3],
  [3, 1, 4, 2, 6, 4, 5, 2],
]

function isValidAudioItem(item: unknown): item is FullAudioItem {
  if (!item || typeof item !== "object") {
    return false
  }

  const record = item as Partial<FullAudioItem>
  return (
    typeof record.id === "string" &&
    typeof record.name === "string" &&
    typeof record.style === "string" &&
    typeof record.bpm === "number" &&
    typeof record.description === "string" &&
    typeof record.audioUrl === "string"
  )
}

function isValidBatch(batch: unknown): batch is FullAudioBatch {
  return Array.isArray(batch) && batch.length === 3 && batch.every((item) => isValidAudioItem(item))
}

function getNonEmptyString(value: unknown, fallback: string): string {
  if (typeof value !== "string") {
    return fallback
  }
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : fallback
}

function getFiniteNumber(value: unknown, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallback
  }
  return value
}

function clampBpm(value: number): number {
  return Math.min(160, Math.max(60, Math.round(value)))
}

function getSongFromStorage(): ShowcaseSong {
  if (typeof window === "undefined") {
    return {
      title: DEFAULT_SONG_TITLE,
      lyrics: DEFAULT_LYRICS,
      audioUrl: DEFAULT_AUDIO_URL,
      bpm: DEFAULT_BPM,
    }
  }

  let title = DEFAULT_SONG_TITLE
  let lyrics = DEFAULT_LYRICS
  let audioUrl = DEFAULT_AUDIO_URL
  let bpm = DEFAULT_BPM

  try {
    const rawShowcase = window.localStorage.getItem(SHOWCASE_CACHE_KEY)
    if (rawShowcase) {
      const parsed = JSON.parse(rawShowcase) as {
        title?: unknown
        lyrics?: unknown
        audioUrl?: unknown
        bpm?: unknown
      }

      title = getNonEmptyString(parsed.title, title)
      lyrics = getNonEmptyString(parsed.lyrics, lyrics)
      audioUrl = getNonEmptyString(parsed.audioUrl, audioUrl)
      bpm = getFiniteNumber(parsed.bpm, bpm)
    }
  } catch (error) {
    console.error("读取展示缓存失败:", error)
  }

  try {
    const rawLyrics = window.localStorage.getItem(LYRICS_STORAGE_KEY)
    if (rawLyrics) {
      const parsedLyrics = JSON.parse(rawLyrics) as { currentLyrics?: unknown }
      lyrics = getNonEmptyString(parsedLyrics.currentLyrics, lyrics)
    }
  } catch (error) {
    console.error("读取歌词缓存失败:", error)
  }

  try {
    const rawFullAudio = window.localStorage.getItem(FULL_AUDIO_STORAGE_KEY)
    if (rawFullAudio) {
      const parsedFullAudio = JSON.parse(rawFullAudio) as {
        history?: unknown
        currentIndex?: unknown
        selectedAudioId?: unknown
      }

      const history = Array.isArray(parsedFullAudio.history)
        ? parsedFullAudio.history.filter((batch) => isValidBatch(batch))
        : []
      if (history.length > 0) {
        const rawIndex =
          typeof parsedFullAudio.currentIndex === "number" ? parsedFullAudio.currentIndex : history.length - 1
        const currentIndex = Math.min(Math.max(0, Math.floor(rawIndex)), history.length - 1)
        const batch = history[currentIndex]
        const selectedAudioId =
          typeof parsedFullAudio.selectedAudioId === "string" ? parsedFullAudio.selectedAudioId : null
        const selected = batch.find((item) => item.id === selectedAudioId) || batch[0]

        if (selected) {
          title = selected.name
          audioUrl = selected.audioUrl
          bpm = selected.bpm
        }
      }
    }
  } catch (error) {
    console.error("读取完整音频缓存失败:", error)
  }

  return {
    title,
    lyrics,
    audioUrl,
    bpm: clampBpm(bpm),
  }
}

function getAudioMimeType(audioUrl: string): string {
  const normalized = audioUrl.toLowerCase()
  if (normalized.endsWith(".mp3")) return "audio/mpeg"
  if (normalized.endsWith(".ogg")) return "audio/ogg"
  return "audio/wav"
}

function buildChart(lyrics: string, bpm: number): RhythmChart {
  const beatMs = 60000 / clampBpm(bpm)
  const sourceLines = lyrics
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 40)

  const linesText = sourceLines.length > 0 ? sourceLines : ["让我们开始演奏吧"]
  const lines: RhythmLine[] = []
  const events: RhythmEvent[] = []

  let cursorMs = 0

  linesText.forEach((lineText, lineIndex) => {
    const chars = lineText.replace(/\s+/g, "").split("")
    const pattern = SIGNAL_PATTERNS[lineIndex % SIGNAL_PATTERNS.length]
    const eventCount = Math.min(12, Math.max(6, chars.length))
    const lineEvents: RhythmEvent[] = []
    const lineId = `line-${lineIndex}`

    for (let i = 0; i < eventCount; i += 1) {
      const signal = pattern[i % pattern.length]
      const chord = SIGNAL_TO_CHORD[signal] || "C"
      const key = KEYBOARD_MAPPING.find((item) => item.signal === signal)?.key || "Q"

      const event: RhythmEvent = {
        id: `${lineId}-event-${i}`,
        lineId,
        triggerMs: Math.round(cursorMs + i * beatMs),
        signal,
        chord,
        key,
      }

      lineEvents.push(event)
      events.push(event)
    }

    const lineStartMs = Math.round(cursorMs)
    const lineEndMs = Math.round(cursorMs + eventCount * beatMs + beatMs)
    const prompts = lineEvents.filter((_, index) => index % 2 === 0).slice(0, 4)

    lines.push({
      id: lineId,
      text: lineText,
      startMs: lineStartMs,
      endMs: lineEndMs,
      prompts,
    })

    cursorMs = lineEndMs + beatMs
  })

  const durationMs = Math.round(cursorMs + beatMs * 3)
  return { lines, events, durationMs }
}

export default function XiaobaiPerformancePage() {
  const router = useRouter()
  const { initializeAudio, playChord } = useAudio()
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const frameRef = useRef<number | null>(null)
  const playbackStartRef = useRef<number | null>(null)
  const currentMsRef = useRef(0)
  const judgedSetRef = useRef<Set<string>>(new Set())
  const autoMissCursorRef = useRef(0)
  const activeKeyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const scoreRef = useRef(0)
  const comboRef = useRef(0)
  const maxComboRef = useRef(0)
  const perfectCountRef = useRef(0)
  const goodCountRef = useRef(0)
  const missCountRef = useRef(0)

  const [song, setSong] = useState<ShowcaseSong>({
    title: DEFAULT_SONG_TITLE,
    lyrics: DEFAULT_LYRICS,
    audioUrl: DEFAULT_AUDIO_URL,
    bpm: DEFAULT_BPM,
  })
  const [isPlaying, setIsPlaying] = useState(false)
  const [hasFinished, setHasFinished] = useState(false)
  const [currentMs, setCurrentMs] = useState(0)
  const [activeKey, setActiveKey] = useState<string | null>(null)
  const [audioReady, setAudioReady] = useState(false)
  const [feedback, setFeedback] = useState<JudgeFeedback | null>(null)

  const [score, setScore] = useState(0)
  const [combo, setCombo] = useState(0)
  const [maxCombo, setMaxCombo] = useState(0)
  const [perfectCount, setPerfectCount] = useState(0)
  const [goodCount, setGoodCount] = useState(0)
  const [missCount, setMissCount] = useState(0)

  useEffect(() => {
    setSong(getSongFromStorage())
  }, [])

  const chart = useMemo(() => buildChart(song.lyrics, song.bpm), [song.lyrics, song.bpm])

  useEffect(() => {
    currentMsRef.current = currentMs
  }, [currentMs])

  const totalJudged = perfectCount + goodCount + missCount
  const accuracy = totalJudged === 0 ? 100 : Math.round(((perfectCount + goodCount * 0.7) / totalJudged) * 100)
  const progress = chart.durationMs <= 0 ? 0 : Math.min(100, (currentMs / chart.durationMs) * 100)

  const activeLineIndex = useMemo(() => {
    if (chart.lines.length === 0) {
      return 0
    }
    const found = chart.lines.findIndex((line) => currentMs >= line.startMs && currentMs < line.endMs)
    if (found >= 0) {
      return found
    }
    if (currentMs < chart.lines[0].startMs) {
      return 0
    }
    return chart.lines.length - 1
  }, [chart.lines, currentMs])

  const visibleLines = useMemo(() => {
    const start = Math.max(0, activeLineIndex - 1)
    return chart.lines.slice(start, start + 3)
  }, [activeLineIndex, chart.lines])

  const pushFeedback = useCallback((type: JudgeType, text: string) => {
    setFeedback({ token: Date.now(), type, text })
  }, [])

  const persistResult = useCallback(() => {
    if (typeof window === "undefined") {
      return
    }

    const judged = perfectCountRef.current + goodCountRef.current + missCountRef.current
    const resultAccuracy =
      judged === 0 ? 100 : Math.round(((perfectCountRef.current + goodCountRef.current * 0.7) / judged) * 100)

    const payload: PerformanceResultSnapshot = {
      title: song.title,
      bpm: song.bpm,
      score: scoreRef.current,
      accuracy: resultAccuracy,
      maxCombo: maxComboRef.current,
      perfectCount: perfectCountRef.current,
      goodCount: goodCountRef.current,
      missCount: missCountRef.current,
      totalJudged: judged,
      totalEvents: chart.events.length,
      completedAt: Date.now(),
    }

    window.localStorage.setItem(PERFORMANCE_RESULT_STORAGE_KEY, JSON.stringify(payload))
  }, [chart.events.length, song.bpm, song.title])

  const resetGame = useCallback(() => {
    setIsPlaying(false)
    setHasFinished(false)
    setCurrentMs(0)
    currentMsRef.current = 0
    playbackStartRef.current = null
    judgedSetRef.current = new Set()
    autoMissCursorRef.current = 0
    setFeedback(null)

    scoreRef.current = 0
    comboRef.current = 0
    maxComboRef.current = 0
    perfectCountRef.current = 0
    goodCountRef.current = 0
    missCountRef.current = 0

    setScore(0)
    setCombo(0)
    setMaxCombo(0)
    setPerfectCount(0)
    setGoodCount(0)
    setMissCount(0)

    if (audioRef.current) {
      audioRef.current.pause()
      audioRef.current.currentTime = 0
    }
  }, [])

  const applyJudgeResult = useCallback(
    (result: Exclude<JudgeType, "free">, event: RhythmEvent) => {
      if (judgedSetRef.current.has(event.id)) {
        return
      }
      judgedSetRef.current.add(event.id)

      if (result === "perfect") {
        setPerfectCount((prev) => {
          const next = prev + 1
          perfectCountRef.current = next
          return next
        })
        setScore((prev) => {
          const next = prev + 1000
          scoreRef.current = next
          return next
        })
        setCombo((prev) => {
          const next = prev + 1
          comboRef.current = next
          setMaxCombo((maxPrev) => {
            const nextMax = Math.max(maxPrev, next)
            maxComboRef.current = nextMax
            return nextMax
          })
          return next
        })
        pushFeedback("perfect", "PERFECT")
        return
      }

      if (result === "good") {
        setGoodCount((prev) => {
          const next = prev + 1
          goodCountRef.current = next
          return next
        })
        setScore((prev) => {
          const next = prev + 600
          scoreRef.current = next
          return next
        })
        setCombo((prev) => {
          const next = prev + 1
          comboRef.current = next
          setMaxCombo((maxPrev) => {
            const nextMax = Math.max(maxPrev, next)
            maxComboRef.current = nextMax
            return nextMax
          })
          return next
        })
        pushFeedback("good", "GOOD")
        return
      }

      setMissCount((prev) => {
        const next = prev + 1
        missCountRef.current = next
        return next
      })
      comboRef.current = 0
      setCombo(0)
      pushFeedback("miss", "MISS")
    },
    [pushFeedback],
  )

  const startPlayback = useCallback(async () => {
    const initialized = await initializeAudio()
    setAudioReady(initialized)

    if (currentMsRef.current >= chart.durationMs) {
      resetGame()
    }

    setHasFinished(false)
    playbackStartRef.current = performance.now() - currentMsRef.current
    setIsPlaying(true)

    if (audioRef.current && song.audioUrl) {
      audioRef.current.currentTime = Math.max(0, currentMsRef.current / 1000)
      audioRef.current.play().catch(() => {
        // 用户可能未授予自动播放权限，游戏仍可继续
      })
    }
  }, [chart.durationMs, initializeAudio, resetGame, song.audioUrl])

  const pausePlayback = useCallback(() => {
    setIsPlaying(false)
    if (audioRef.current) {
      audioRef.current.pause()
    }
  }, [])

  useEffect(() => {
    if (!isPlaying) {
      if (frameRef.current !== null) {
        cancelAnimationFrame(frameRef.current)
        frameRef.current = null
      }
      return
    }

    const step = () => {
      if (playbackStartRef.current === null) {
        return
      }

      const nowMs = performance.now() - playbackStartRef.current
      currentMsRef.current = nowMs
      setCurrentMs(nowMs)

      while (autoMissCursorRef.current < chart.events.length) {
        const event = chart.events[autoMissCursorRef.current]
        if (judgedSetRef.current.has(event.id)) {
          autoMissCursorRef.current += 1
          continue
        }
        if (event.triggerMs + GOOD_WINDOW_MS < nowMs) {
          applyJudgeResult("miss", event)
          autoMissCursorRef.current += 1
          continue
        }
        break
      }

      if (nowMs >= chart.durationMs) {
        setCurrentMs(chart.durationMs)
        currentMsRef.current = chart.durationMs
        setIsPlaying(false)
        setHasFinished(true)
        pushFeedback("good", "演奏结束")
        persistResult()
        if (audioRef.current) {
          audioRef.current.pause()
        }
        return
      }

      frameRef.current = requestAnimationFrame(step)
    }

    frameRef.current = requestAnimationFrame(step)

    return () => {
      if (frameRef.current !== null) {
        cancelAnimationFrame(frameRef.current)
        frameRef.current = null
      }
    }
  }, [applyJudgeResult, chart.durationMs, chart.events, isPlaying, persistResult, pushFeedback])

  useEffect(() => {
    const init = async () => {
      const initialized = await initializeAudio()
      setAudioReady(initialized)
    }

    const handleFirstInteraction = () => {
      void init()
    }

    document.addEventListener("click", handleFirstInteraction, { once: true })
    document.addEventListener("keydown", handleFirstInteraction, { once: true })

    return () => {
      document.removeEventListener("click", handleFirstInteraction)
      document.removeEventListener("keydown", handleFirstInteraction)
    }
  }, [initializeAudio])

  const handleSignalInput = useCallback(
    (signal: number, key: string) => {
      const matchedChord = SIGNAL_TO_CHORD[signal] || "C"
      playChord(matchedChord, 0.35, 1.1)

      if (activeKeyTimerRef.current) {
        clearTimeout(activeKeyTimerRef.current)
      }
      setActiveKey(key)
      activeKeyTimerRef.current = setTimeout(() => setActiveKey(null), 140)

      if (!isPlaying) {
        pushFeedback("free", `${key} 演奏`)
        return
      }

      const nowMs = currentMsRef.current
      let nearest: { event: RhythmEvent; delta: number } | null = null

      for (let i = autoMissCursorRef.current; i < Math.min(chart.events.length, autoMissCursorRef.current + 10); i += 1) {
        const event = chart.events[i]
        if (judgedSetRef.current.has(event.id)) {
          continue
        }
        const delta = Math.abs(event.triggerMs - nowMs)
        if (delta > GOOD_WINDOW_MS) {
          if (event.triggerMs > nowMs && delta > GOOD_WINDOW_MS * 2) {
            break
          }
          continue
        }
        if (!nearest || delta < nearest.delta) {
          nearest = { event, delta }
        }
      }

      if (!nearest) {
        return
      }

      if (nearest.event.signal !== signal) {
        applyJudgeResult("miss", nearest.event)
        return
      }

      if (nearest.delta <= PERFECT_WINDOW_MS) {
        applyJudgeResult("perfect", nearest.event)
      } else {
        applyJudgeResult("good", nearest.event)
      }
    },
    [applyJudgeResult, chart.events, isPlaying, playChord, pushFeedback],
  )

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const key = event.key.toUpperCase()

      if (key === " ") {
        event.preventDefault()
        if (isPlaying) {
          pausePlayback()
        } else {
          void startPlayback()
        }
        return
      }

      if (event.repeat) {
        return
      }

      const signal = KEY_TO_SIGNAL[key]
      if (!signal) {
        return
      }

      event.preventDefault()
      handleSignalInput(signal, key)
    }

    document.addEventListener("keydown", onKeyDown)
    return () => {
      document.removeEventListener("keydown", onKeyDown)
    }
  }, [handleSignalInput, isPlaying, pausePlayback, startPlayback])

  useEffect(() => {
    return () => {
      if (activeKeyTimerRef.current) {
        clearTimeout(activeKeyTimerRef.current)
      }
      if (frameRef.current !== null) {
        cancelAnimationFrame(frameRef.current)
      }
    }
  }, [])

  const goToPrevStep = useCallback(() => {
    router.push("/xiaobai-create/showcase")
  }, [router])

  useEscapeShortcut(goToPrevStep)

  return (
    <main className="min-h-screen bg-[radial-gradient(circle_at_top,_#0b2745_0%,_#111827_42%,_#020617_100%)] px-4 py-8 text-slate-100">
      <div className="mx-auto w-full max-w-6xl space-y-6">
        <div className="flex items-center justify-between">
          <Button asChild variant="outline" className="border-slate-600 bg-slate-900/60 hover:bg-slate-800/80">
            <Link href="/xiaobai-create/showcase">
              <ArrowLeft className="mr-2 h-4 w-4" />
              返回第六步
            </Link>
          </Button>
          <p className="text-sm text-slate-400">小白创作 · 第七步</p>
        </div>

        <Card className="border-slate-700/80 bg-slate-900/70 shadow-2xl shadow-slate-950/40 backdrop-blur-md">
          <CardHeader className="space-y-2">
            <CardTitle className="text-3xl text-slate-50">演奏自己的音乐</CardTitle>
            <div className="flex flex-wrap items-center gap-2 text-sm text-slate-300">
              <Badge variant="secondary" className="bg-slate-800 text-slate-200">
                {song.bpm} BPM
              </Badge>
              <span>{song.title}</span>
              <span className="text-slate-500">|</span>
              <span>{audioReady ? "合成器就绪" : "等待音频初始化"}</span>
            </div>
          </CardHeader>

          <CardContent className="grid gap-6 lg:grid-cols-[2fr_1fr]">
            <section className="rounded-[2.4rem] border border-slate-600 bg-gradient-to-b from-blue-950/85 to-blue-900/75 p-4 shadow-inner shadow-blue-950/60">
              <div className="rounded-[2rem] border border-slate-500/70 bg-blue-950/95 p-4 md:p-6">
                <div className="space-y-5">
                  {visibleLines.map((line) => {
                    const isActiveLine = line.id === chart.lines[activeLineIndex]?.id

                    return (
                      <div
                        key={line.id}
                        className={cn(
                          "rounded-xl border px-3 py-3 transition-all",
                          isActiveLine
                            ? "border-cyan-300/60 bg-cyan-900/20 shadow-lg shadow-cyan-500/20"
                            : "border-slate-600/70 bg-slate-900/40",
                        )}
                      >
                        <div className="mb-2 flex flex-wrap items-center gap-2">
                          {line.prompts.map((prompt) => (
                            <span
                              key={prompt.id}
                              className="inline-flex items-center gap-1 rounded-md border border-cyan-300/40 bg-cyan-900/30 px-2 py-0.5 text-xs font-semibold text-cyan-200"
                            >
                              {prompt.chord}
                              <span className="rounded bg-cyan-100 px-1 text-[10px] font-bold text-cyan-900">{prompt.key}</span>
                            </span>
                          ))}
                          {line.prompts.length === 0 && <span className="text-xs text-slate-500">· · · ·</span>}
                        </div>
                        <p
                          className={cn(
                            "whitespace-pre-wrap text-lg leading-7 md:text-2xl md:leading-10",
                            isActiveLine ? "text-slate-100" : "text-slate-400",
                          )}
                        >
                          {line.text}
                        </p>
                      </div>
                    )
                  })}
                </div>
              </div>
            </section>

            <section className="space-y-4">
              <Card className="border-slate-700 bg-slate-950/60">
                <CardContent className="space-y-4 p-4">
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-lg bg-slate-900/80 p-2">
                      <p className="text-xs text-slate-400">分数</p>
                      <p className="text-lg font-bold text-yellow-300">{score.toLocaleString()}</p>
                    </div>
                    <div className="rounded-lg bg-slate-900/80 p-2">
                      <p className="text-xs text-slate-400">连击</p>
                      <p className="text-lg font-bold text-cyan-300">{combo}</p>
                    </div>
                    <div className="rounded-lg bg-slate-900/80 p-2">
                      <p className="text-xs text-slate-400">准确率</p>
                      <p className="text-lg font-bold text-emerald-300">{accuracy}%</p>
                    </div>
                  </div>

                  <div className="h-2 overflow-hidden rounded-full bg-slate-800">
                    <div className="h-full bg-gradient-to-r from-cyan-400 to-emerald-400 transition-all" style={{ width: `${progress}%` }} />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      type="button"
                      className="bg-emerald-500 text-emerald-950 hover:bg-emerald-400"
                      onClick={() => {
                        if (isPlaying) {
                          pausePlayback()
                          return
                        }
                        void startPlayback()
                      }}
                    >
                      {isPlaying ? <Pause className="mr-2 h-4 w-4" /> : <Play className="mr-2 h-4 w-4" />}
                      {isPlaying ? "暂停" : "开始"}
                    </Button>

                    <Button
                      type="button"
                      variant="outline"
                      className="border-slate-600 bg-slate-900/70 hover:bg-slate-800/80"
                      onClick={resetGame}
                    >
                      <RotateCcw className="mr-2 h-4 w-4" />
                      重置
                    </Button>
                  </div>

                  {hasFinished && (
                    <Button asChild className="w-full bg-amber-400 text-amber-950 hover:bg-amber-300">
                      <Link href="/xiaobai-create/score">
                        <Trophy className="mr-2 h-4 w-4" />
                        第八步：查看评分
                      </Link>
                    </Button>
                  )}

                  <p className="text-xs text-slate-400">空格键可快速开始/暂停，Q/W/E/R/T/Y 对应 6 个动作键。</p>
                </CardContent>
              </Card>

              <Card className="border-slate-700 bg-slate-950/60">
                <CardHeader className="pb-3">
                  <CardTitle className="text-base">键盘演奏区</CardTitle>
                </CardHeader>
                <CardContent className="grid grid-cols-2 gap-2">
                  {KEYBOARD_MAPPING.map((item) => (
                    <div
                      key={item.key}
                      className={cn(
                        "rounded-lg border bg-slate-900/80 p-3 text-center transition-all",
                        activeKey === item.key ? "border-cyan-300 bg-cyan-900/30 shadow-lg shadow-cyan-500/30" : "border-slate-700",
                      )}
                    >
                      <p className="text-lg font-bold text-slate-100">{item.key}</p>
                      <p className="text-xs text-slate-400">{item.label}</p>
                      <p className="text-xs text-cyan-300">{item.chord}</p>
                    </div>
                  ))}
                </CardContent>
              </Card>

              <Card className="border-slate-700 bg-slate-950/60">
                <CardContent className="space-y-2 p-4 text-sm">
                  <p className="text-slate-300">最高连击：{maxCombo}</p>
                  <p className="text-slate-300">
                    Perfect / Good / Miss：{perfectCount} / {goodCount} / {missCount}
                  </p>
                  <p
                    key={feedback?.token ?? "empty"}
                    className={cn(
                      "rounded-md border px-3 py-2 text-center font-semibold transition-all",
                      feedback?.type === "perfect" && "border-yellow-400/60 bg-yellow-500/15 text-yellow-200",
                      feedback?.type === "good" && "border-emerald-400/60 bg-emerald-500/15 text-emerald-200",
                      feedback?.type === "miss" && "border-rose-400/60 bg-rose-500/15 text-rose-200",
                      feedback?.type === "free" && "border-cyan-400/60 bg-cyan-500/15 text-cyan-200",
                      !feedback && "border-slate-700 bg-slate-900/50 text-slate-400",
                    )}
                  >
                    {feedback ? feedback.text : "等待输入"}
                  </p>
                </CardContent>
              </Card>
            </section>
          </CardContent>
        </Card>
      </div>

      {song.audioUrl && (
        <audio ref={audioRef} preload="none">
          <source src={song.audioUrl} type={getAudioMimeType(song.audioUrl)} />
        </audio>
      )}
    </main>
  )
}

