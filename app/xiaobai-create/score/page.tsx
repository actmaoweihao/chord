"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect, useMemo, useState } from "react"
import { ArrowLeft, Copy, RotateCcw, Share2 } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { useEscapeShortcut } from "@/hooks/use-escape-shortcut"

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

const RESULT_STORAGE_KEY = "xiaobai-creation-performance-result-v1"

function formatCompletedAt(timestamp: number): string {
  if (!Number.isFinite(timestamp)) {
    return "未知时间"
  }
  return new Date(timestamp).toLocaleString("zh-CN", { hour12: false })
}

function getGrade(score: number, accuracy: number): "SSS" | "SS" | "S" | "A" | "B" | "C" {
  if (accuracy >= 95 && score >= 15000) return "SSS"
  if (accuracy >= 90 && score >= 12000) return "SS"
  if (accuracy >= 85) return "S"
  if (accuracy >= 75) return "A"
  if (accuracy >= 65) return "B"
  return "C"
}

function getComment(grade: ReturnType<typeof getGrade>): string {
  if (grade === "SSS") return "演奏非常稳，节奏感很强。"
  if (grade === "SS") return "完成度很高，再来一次有机会冲 SSS。"
  if (grade === "S") return "很不错，细节再准一点会更好。"
  if (grade === "A") return "节奏已经跟上了，继续练会提升很快。"
  if (grade === "B") return "基础很好，多练几轮就能明显进步。"
  return "刚开始很正常，先把连击稳定住。"
}

export default function XiaobaiScorePage() {
  const router = useRouter()
  const [result, setResult] = useState<PerformanceResultSnapshot | null>(null)
  const [shareHint, setShareHint] = useState("可以分享你的成绩。")

  useEscapeShortcut(() => {
    router.push("/xiaobai-create/performance")
  })

  useEffect(() => {
    if (typeof window === "undefined") {
      return
    }

    const raw = window.localStorage.getItem(RESULT_STORAGE_KEY)
    if (!raw) {
      setResult(null)
      return
    }

    try {
      const parsed = JSON.parse(raw) as PerformanceResultSnapshot
      if (!parsed || typeof parsed.score !== "number") {
        setResult(null)
        return
      }
      setResult(parsed)
    } catch {
      setResult(null)
    }
  }, [])

  const grade = useMemo(() => (result ? getGrade(result.score, result.accuracy) : "C"), [result])
  const comment = useMemo(() => getComment(grade), [grade])

  const handleShare = async () => {
    if (!result) {
      return
    }

    const text = `我在小白创作第七步拿到了 ${result.score} 分（${grade}），准确率 ${result.accuracy}%！`

    try {
      if (navigator.share) {
        await navigator.share({
          title: "小白创作演奏成绩",
          text,
          url: typeof window !== "undefined" ? window.location.origin + "/xiaobai-create/score" : undefined,
        })
        setShareHint("已调起系统分享。")
        return
      }

      await navigator.clipboard.writeText(text)
      setShareHint("浏览器不支持系统分享，已复制成绩文案。")
    } catch {
      setShareHint("分享失败，请稍后重试。")
    }
  }

  if (!result) {
    return (
      <main className="min-h-screen bg-[radial-gradient(circle_at_top,_#2d1a4a_0%,_#111827_45%,_#020617_100%)] px-4 py-8 text-slate-100">
        <div className="mx-auto w-full max-w-3xl space-y-6">
          <div className="flex items-center justify-between">
            <Button asChild variant="outline" className="border-slate-600 bg-slate-900/60 hover:bg-slate-800/80">
              <Link href="/xiaobai-create/performance">
                <ArrowLeft className="mr-2 h-4 w-4" />
                返回第七步
              </Link>
            </Button>
            <p className="text-sm text-slate-400">小白创作 · 第八步</p>
          </div>

          <Card className="border-slate-700/80 bg-slate-900/70 shadow-2xl shadow-slate-950/40 backdrop-blur-md">
            <CardHeader>
              <CardTitle className="text-3xl text-slate-50">分数</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-slate-300">还没有可展示的评分结果，请先完成第七步演奏。</p>
              <Button asChild className="bg-emerald-500 text-emerald-950 hover:bg-emerald-400">
                <Link href="/xiaobai-create/performance">
                  <RotateCcw className="mr-2 h-4 w-4" />
                  去演奏
                </Link>
              </Button>
            </CardContent>
          </Card>
        </div>
      </main>
    )
  }

  return (
    <main className="min-h-screen bg-[radial-gradient(circle_at_top,_#2d1a4a_0%,_#111827_45%,_#020617_100%)] px-4 py-8 text-slate-100">
      <div className="mx-auto w-full max-w-3xl space-y-6">
        <div className="flex items-center justify-between">
          <Button asChild variant="outline" className="border-slate-600 bg-slate-900/60 hover:bg-slate-800/80">
            <Link href="/xiaobai-create/performance">
              <ArrowLeft className="mr-2 h-4 w-4" />
              返回第七步
            </Link>
          </Button>
          <p className="text-sm text-slate-400">小白创作 · 第八步</p>
        </div>

        <Card className="border-slate-700/80 bg-slate-900/70 shadow-2xl shadow-slate-950/40 backdrop-blur-md">
          <CardHeader className="space-y-3">
            <CardTitle className="text-4xl text-slate-50">分数</CardTitle>
            <div className="flex flex-wrap items-center gap-2 text-sm text-slate-300">
              <Badge variant="secondary" className="bg-slate-800 text-slate-200">
                {grade}
              </Badge>
              <span>{result.title}</span>
              <span className="text-slate-500">|</span>
              <span>{result.bpm} BPM</span>
            </div>
          </CardHeader>

          <CardContent className="space-y-6">
            <div className="rounded-2xl border border-slate-700 bg-slate-950/60 p-6 text-center">
              <p className="text-6xl font-black tracking-wide text-amber-300">{result.score.toLocaleString()}</p>
              <p className="mt-2 text-sm text-slate-400">{comment}</p>
            </div>

            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <div className="rounded-lg border border-slate-700 bg-slate-950/60 p-3 text-center">
                <p className="text-xs text-slate-400">准确率</p>
                <p className="text-lg font-bold text-emerald-300">{result.accuracy}%</p>
              </div>
              <div className="rounded-lg border border-slate-700 bg-slate-950/60 p-3 text-center">
                <p className="text-xs text-slate-400">最高连击</p>
                <p className="text-lg font-bold text-cyan-300">{result.maxCombo}</p>
              </div>
              <div className="rounded-lg border border-slate-700 bg-slate-950/60 p-3 text-center">
                <p className="text-xs text-slate-400">Perfect / Good</p>
                <p className="text-lg font-bold text-yellow-300">
                  {result.perfectCount} / {result.goodCount}
                </p>
              </div>
              <div className="rounded-lg border border-slate-700 bg-slate-950/60 p-3 text-center">
                <p className="text-xs text-slate-400">Miss</p>
                <p className="text-lg font-bold text-rose-300">{result.missCount}</p>
              </div>
            </div>

            <p className="text-xs text-slate-400">
              本次判定 {result.totalJudged}/{result.totalEvents}，完成时间：{formatCompletedAt(result.completedAt)}
            </p>

            <div className="flex items-center justify-end gap-3 pt-2">
              <Button asChild variant="outline" className="border-slate-600 bg-slate-900/70 hover:bg-slate-800/80">
                <Link href="/xiaobai-create/performance">
                  <RotateCcw className="mr-2 h-4 w-4" />
                  再来一次
                </Link>
              </Button>
              <Button onClick={handleShare} className="bg-cyan-500 text-cyan-950 hover:bg-cyan-400">
                <Share2 className="mr-2 h-4 w-4" />
                分享
              </Button>
            </div>

            <div className="rounded-lg border border-slate-700 bg-slate-950/60 px-3 py-2 text-xs text-slate-300">
              <Copy className="mr-1 inline h-3.5 w-3.5" />
              {shareHint}
            </div>
          </CardContent>
        </Card>
      </div>
    </main>
  )
}

