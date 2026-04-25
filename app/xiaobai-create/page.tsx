"use client"

import { useRouter } from "next/navigation"
import { useEffect, useState } from "react"

import { useEscapeShortcut } from "@/hooks/use-escape-shortcut"
import { useSpaceShortcut } from "@/hooks/use-space-shortcut"
import styles from "./page.module.css"

const STORAGE_KEY = "xiaobai-creation-lyrics-v1"
const MAX_HISTORY_COUNT = 100

const DEFAULT_LYRICS = `小白兔白又白，
爱吃萝卜和青菜。
蹦蹦跳跳真可爱，
阳光下面笑开怀。`

const RANDOM_LYRICS_POOL = [
  "风从操场吹过来，\n书包轻轻在摇摆。\n我把烦恼都唱开，\n今天心情像云彩。",
  "星星落在玻璃窗，\n晚风把梦轻轻晃。\n一句歌词一束光，\n陪我走过小巷长。",
  "雨点敲着旧门牌，\n节奏滴答像告白。\n你在伞下笑起来，\n整条街都亮起来。",
  "地铁穿过清晨海，\n人群像浪涌过来。\n我把旋律装口袋，\n一路哼到站台外。",
  "夜色慢慢铺下来，\n霓虹悄悄把心摘。\n这一拍接下一拍，\n把平凡唱成舞台。",
  "球鞋踩在跑道白，\n呼吸跟着鼓点摆。\n每一步都很痛快，\n青春就是不等待。",
  "海风吹皱一片蓝，\n贝壳藏着小答案。\n你说未来很简单，\n一起唱就不孤单。",
  "灯塔守着远方岸，\n潮声写了好多晚。\n我把名字写进伴，\n副歌一响就勇敢。",
]

const NOTES = [
  { key: "n1", symbol: "♪", className: styles.noteOne },
  { key: "n2", symbol: "♫", className: styles.noteTwo },
  { key: "n3", symbol: "♬", className: styles.noteThree },
  { key: "n4", symbol: "♪", className: styles.noteFour },
  { key: "n5", symbol: "♫", className: styles.noteFive },
]

const CATS = [
  { key: "sing", label: "唱歌小猫", src: "/start/cats/sing-cat.mp4", position: styles.catBottomRight },
]

interface LyricsPageState {
  history: string[]
  currentIndex: number
  currentLyrics: string
  hydrated: boolean
}

const initialState: LyricsPageState = {
  history: [DEFAULT_LYRICS],
  currentIndex: 0,
  currentLyrics: DEFAULT_LYRICS,
  hydrated: false,
}

function pickRandom<T>(items: T[]): T {
  return items[Math.floor(Math.random() * items.length)]
}

function generateRandomLyrics(): string {
  const seed = pickRandom(RANDOM_LYRICS_POOL)
  const tags = ["[主歌]", "[副歌]", "[桥段]", "[自由段落]"]

  if (Math.random() < 0.4) {
    return `${pickRandom(tags)}\n${seed}`
  }

  return seed
}

function appendHistory(state: LyricsPageState, lyrics: string): LyricsPageState {
  if (!lyrics.trim()) {
    return state
  }

  const latest = state.history[state.history.length - 1]
  if (latest === lyrics) {
    return {
      ...state,
      currentIndex: state.history.length - 1,
      currentLyrics: lyrics,
    }
  }

  const appended = [...state.history, lyrics]
  const trimmed =
    appended.length > MAX_HISTORY_COUNT
      ? appended.slice(appended.length - MAX_HISTORY_COUNT)
      : appended

  return {
    ...state,
    history: trimmed,
    currentIndex: trimmed.length - 1,
    currentLyrics: lyrics,
  }
}

function commitCurrentInput(state: LyricsPageState): LyricsPageState {
  if (!state.currentLyrics.trim()) {
    return state
  }

  if (state.history[state.currentIndex] === state.currentLyrics) {
    return state
  }

  return appendHistory(state, state.currentLyrics)
}

export default function XiaobaiCreationPage() {
  const router = useRouter()
  const [state, setState] = useState<LyricsPageState>(initialState)

  useEffect(() => {
    if (typeof window === "undefined") {
      return
    }

    try {
      const raw = window.localStorage.getItem(STORAGE_KEY)
      if (!raw) {
        setState((prev) => ({ ...prev, hydrated: true }))
        return
      }

      const parsed = JSON.parse(raw) as {
        history?: unknown
        currentIndex?: unknown
        currentLyrics?: unknown
      }

      const restoredHistory = Array.isArray(parsed.history)
        ? parsed.history.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
        : []

      const history = restoredHistory.length > 0 ? restoredHistory.slice(-MAX_HISTORY_COUNT) : [DEFAULT_LYRICS]

      const rawIndex = typeof parsed.currentIndex === "number" ? parsed.currentIndex : history.length - 1
      const currentIndex = Math.min(Math.max(0, Math.floor(rawIndex)), history.length - 1)

      const currentLyrics =
        typeof parsed.currentLyrics === "string" && parsed.currentLyrics.trim().length > 0
          ? parsed.currentLyrics
          : history[currentIndex]

      setState({
        history,
        currentIndex,
        currentLyrics,
        hydrated: true,
      })
      return
    } catch (error) {
      console.error("恢复小白创作歌词失败:", error)
    }

    setState((prev) => ({ ...prev, hydrated: true }))
  }, [])

  useEffect(() => {
    if (!state.hydrated || typeof window === "undefined") {
      return
    }

    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        history: state.history,
        currentIndex: state.currentIndex,
        currentLyrics: state.currentLyrics,
      }),
    )
  }, [state])

  const canGoPrev = state.currentIndex > 0
  const canGoNext = state.currentIndex < state.history.length - 1

  const goToNextStep = () => {
    setState((prev) => {
      const committed = commitCurrentInput(prev)
      if (typeof window !== "undefined") {
        window.localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({
            history: committed.history,
            currentIndex: committed.currentIndex,
            currentLyrics: committed.currentLyrics,
          }),
        )
      }
      return committed
    })

    router.push("/xiaobai-create/beat-definition")
  }

  useSpaceShortcut(goToNextStep, { enabled: state.hydrated })

  const goToPrevStep = () => {
    router.push("/start")
  }

  useEscapeShortcut(goToPrevStep, { enabled: state.hydrated })

  return (
    <main className={styles.page}>
      <div className={styles.board}>
        <section className={styles.editorArea}>
          <div className={styles.editorPaper}>
            <h1 className={styles.editorTitle}>输入你的歌词呗</h1>
            <div className={styles.editorLyricsView} aria-label="歌词展示区">
              {state.currentLyrics}
            </div>
          </div>

          <div className={styles.metaInfo}>
            <span>历史记录：{state.currentIndex + 1} / {state.history.length}</span>
            <button type="button" onClick={goToPrevStep} className={styles.backLink}>
              返回
            </button>
          </div>
        </section>

        <aside className={styles.sideArea}>
          <button
            type="button"
            onClick={() => {
              setState((prev) => appendHistory(commitCurrentInput(prev), generateRandomLyrics()))
            }}
            className={`${styles.paperButton} ${styles.randomButton}`}
          >
            随机
          </button>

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
        </aside>

        <div className={styles.controlsRow}>
          <button
            type="button"
            onClick={() => {
              setState((prev) => {
                const committed = commitCurrentInput(prev)
                if (committed.currentIndex <= 0) {
                  return committed
                }

                const nextIndex = committed.currentIndex - 1
                return {
                  ...committed,
                  currentIndex: nextIndex,
                  currentLyrics: committed.history[nextIndex],
                }
              })
            }}
            disabled={!canGoPrev}
            className={`${styles.paperButton} ${styles.controlButton}`}
          >
            pre
          </button>

          <button
            type="button"
            onClick={() => {
              setState((prev) => {
                const committed = commitCurrentInput(prev)
                const existingIndex = committed.history.lastIndexOf(DEFAULT_LYRICS)

                if (existingIndex >= 0) {
                  return {
                    ...committed,
                    currentIndex: existingIndex,
                    currentLyrics: DEFAULT_LYRICS,
                  }
                }

                return appendHistory(committed, DEFAULT_LYRICS)
              })
            }}
            className={`${styles.paperButton} ${styles.controlButton}`}
          >
            默认
          </button>

          <button
            type="button"
            onClick={() => {
              setState((prev) => {
                const committed = commitCurrentInput(prev)
                if (committed.currentIndex >= committed.history.length - 1) {
                  return committed
                }

                const nextIndex = committed.currentIndex + 1
                return {
                  ...committed,
                  currentIndex: nextIndex,
                  currentLyrics: committed.history[nextIndex],
                }
              })
            }}
            disabled={!canGoNext}
            className={`${styles.paperButton} ${styles.controlButton}`}
          >
            next
          </button>
        </div>

        <button type="button" onClick={goToNextStep} className={styles.nextStepHint}>
          下一步：定义鼓点（空格）
        </button>
      </div>
    </main>
  )
}
