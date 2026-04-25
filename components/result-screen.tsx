"use client"

import { useEffect, useMemo, useState } from "react"

import styles from "./result-screen.module.css"

type ResultGrade = "SSS" | "SS" | "S" | "A" | "B" | "C"

interface ResultSong {
  title: string
  artist: string
  coverImage?: string
}

interface ResultData {
  score: number
  accuracy: number
  combo: number
  grade: ResultGrade
}

interface ResultScreenProps {
  result: ResultData
  song: ResultSong
  onPlayAgain: () => void
  onBackToLibrary: () => void
}

const GRADE_META: Record<ResultGrade, { message: string }> = {
  SSS: { message: "节奏掌控非常稳，已经是顶级表现。" },
  SS: { message: "完成度很高，再冲一点就是满星。" },
  S: { message: "发挥优秀，节奏和动作都很在线。" },
  A: { message: "整体稳定，继续练习会更好。" },
  B: { message: "已经不错，再多几次会明显提升。" },
  C: { message: "成功完成演奏，继续加油。" },
}

const CATS = [
  { key: "drum", label: "敲鼓小猫", src: "/start/cats/drum-cat.mp4" },
  { key: "guitar", label: "弹吉他小猫", src: "/start/cats/guitar-cat.mp4" },
  { key: "piano", label: "弹钢琴小猫", src: "/start/cats/piano-cat.mp4" },
  { key: "sing", label: "唱歌小猫", src: "/start/cats/sing-cat.mp4" },
]

const scoreFormatter = new Intl.NumberFormat("zh-CN")

export function ResultScreen({ result, song, onPlayAgain, onBackToLibrary }: ResultScreenProps) {
  const [displayScore, setDisplayScore] = useState(0)
  const [displayAccuracy, setDisplayAccuracy] = useState(0)
  const [displayCombo, setDisplayCombo] = useState(0)
  const [shareState, setShareState] = useState<"idle" | "sharing" | "done" | "error">("idle")
  const [activeCatIndex, setActiveCatIndex] = useState(3)

  const meta = useMemo(() => GRADE_META[result.grade], [result.grade])

  useEffect(() => {
    let frameId = 0
    const durationMs = 900
    const start = performance.now()

    const animate = (now: number) => {
      const progress = Math.min((now - start) / durationMs, 1)
      setDisplayScore(Math.round(result.score * progress))
      setDisplayAccuracy(Math.round(result.accuracy * progress))
      setDisplayCombo(Math.round(result.combo * progress))

      if (progress < 1) {
        frameId = requestAnimationFrame(animate)
      }
    }

    frameId = requestAnimationFrame(animate)
    return () => cancelAnimationFrame(frameId)
  }, [result.score, result.accuracy, result.combo])

  useEffect(() => {
    const timer = window.setInterval(() => {
      setActiveCatIndex((prev) => (prev + 1) % CATS.length)
    }, 2200)

    return () => window.clearInterval(timer)
  }, [])

  const handleShare = async () => {
    const text = `我在音乐英雄演奏《${song.title}》，评分 ${result.grade}，得分 ${result.score.toLocaleString()}！`
    setShareState("sharing")

    try {
      if (navigator.share) {
        await navigator.share({
          title: `音乐英雄 - ${song.title}`,
          text,
          url: window.location.href,
        })
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text)
      } else {
        throw new Error("share not supported")
      }
      setShareState("done")
    } catch {
      setShareState("error")
    } finally {
      setTimeout(() => setShareState("idle"), 1800)
    }
  }

  const shareHint =
    shareState === "done"
      ? "已准备好分享内容"
      : shareState === "error"
        ? "分享失败，请重试"
        : shareState === "sharing"
          ? "正在准备分享..."
          : ""

  return (
    <div className={styles.root}>
      <div className={styles.canvas}>
        <button type="button" className={styles.backLink} onClick={onBackToLibrary}>
          返回曲库
        </button>

        <section className={styles.leftPane} aria-label="评分概览">
          <div className={styles.catWrap} aria-hidden="true">
            <div className={styles.catNotes}>
              <span>♪</span>
              <span>♫</span>
              <span>𝄞</span>
              <span>♩</span>
            </div>
            <video
              key={CATS[activeCatIndex].key}
              className={styles.catVideo}
              src={CATS[activeCatIndex].src}
              autoPlay
              loop
              muted
              playsInline
              preload="auto"
              aria-label={CATS[activeCatIndex].label}
            />
          </div>

          <div className={styles.grade} data-long={result.grade.length > 1}>
            {result.grade}
          </div>

          <p className={styles.message}>{meta.message}</p>
        </section>

        <section className={styles.rightPane} aria-label="分数详情">
          <div className={styles.metricRow}>
            <span className={styles.metricLabel}>总分</span>
            <div className={styles.metricBox}>{scoreFormatter.format(displayScore)}</div>
          </div>

          <div className={styles.metricRow}>
            <span className={styles.metricLabel}>准确</span>
            <div className={styles.metricBox}>{displayAccuracy}%</div>
          </div>

          <div className={styles.metricRow}>
            <span className={styles.metricLabel}>最高连击</span>
            <div className={styles.metricBox}>{displayCombo}</div>
          </div>
        </section>
      </div>

      {shareHint ? <p className={styles.shareHint}>{shareHint}</p> : null}

      <div className={styles.actions}>
        <button type="button" className={styles.actionButton} onClick={onPlayAgain}>
          再来一首
        </button>
        <button type="button" className={styles.actionButton} onClick={handleShare}>
          分享
        </button>
      </div>
    </div>
  )
}
