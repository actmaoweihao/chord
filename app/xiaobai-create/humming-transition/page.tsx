"use client"

import Link from "next/link"
import { useEffect, useMemo, useState } from "react"
import { ArrowLeft, ArrowRight, Check, Database, Loader2, Music2, RefreshCw, Zap } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"

interface GenerateTransitionResponse {
  ok: boolean
  error?: string
  sourceUrl?: string
  outputUrl?: string
  introUrl?: string
  transitionUrl?: string
  sourceDurationSeconds?: number
  hummingDurationSeconds?: number
  transitionDurationSeconds?: number
  introDurationSeconds?: number
  melodyDurationSeconds?: number
  totalDurationSeconds?: number
  targetDurationSeconds?: number
  introTargetDurationSeconds?: number
  style?: string
  melody?: {
    id: string
    requestedBpm: number
    selectedBpm: number
    bpmDelta: number | null
    title: string
    style: string
    key: string
    energy: number
    source: "manifest" | "fallback"
    matchedBy: "selected" | "nearest" | "fallback"
    ossUrl?: string
    localUrl?: string
  }
  generatedAt?: string
  warnings?: string[]
}

interface MelodyLibraryAsset {
  id: string
  title: string
  bpm: number
  style: string
  key: string
  energy: number
  bpmDelta: number
  matchScore: number
  localUrl?: string
  ossUrl?: string
}

interface MelodyLibraryResponse {
  ok: boolean
  hasLibrary?: boolean
  manifest?: {
    count: number
    bpmRange: [number, number]
    generatedAt: string
  } | null
  recommendedAssets?: MelodyLibraryAsset[]
  selectedAsset?: MelodyLibraryAsset | null
  error?: string
}

const FULL_AUDIO_STORAGE_KEY = "xiaobai-creation-full-audio-v2"
const BEAT_DEFINITION_STORAGE_KEY = "xiaobai-creation-beat-definition-v1"
const DRUM_AUDIO_STORAGE_KEY = "xiaobai-creation-drum-audio-v1"
const SOURCE_AUDIO_URL = "/%E5%BD%95%E9%9F%B3.mp3"

function formatDuration(seconds?: number): string {
  if (typeof seconds !== "number" || !Number.isFinite(seconds)) {
    return "--"
  }

  return `${seconds.toFixed(3)}s`
}

function clampBpm(value: number): number {
  if (!Number.isFinite(value)) {
    return 120
  }

  return Math.min(220, Math.max(40, Math.round(value)))
}

function formatMatchMode(mode?: "selected" | "nearest" | "fallback"): string {
  if (mode === "selected") {
    return "手动锁定"
  }
  if (mode === "nearest") {
    return "自动最近 BPM"
  }
  return "本地兜底"
}

function getStoredBeatBpm(): number {
  if (typeof window === "undefined") {
    return 120
  }

  try {
    const rawBeat = window.localStorage.getItem(BEAT_DEFINITION_STORAGE_KEY)
    if (rawBeat) {
      const parsed = JSON.parse(rawBeat) as { bpm?: unknown }
      if (typeof parsed.bpm === "number" && Number.isFinite(parsed.bpm)) {
        return Math.round(parsed.bpm)
      }
    }
  } catch (error) {
    console.error("读取鼓点 BPM 失败:", error)
  }

  try {
    const rawDrumAudio = window.localStorage.getItem(DRUM_AUDIO_STORAGE_KEY)
    if (rawDrumAudio) {
      const parsed = JSON.parse(rawDrumAudio) as { history?: unknown; currentIndex?: unknown }
      const history = Array.isArray(parsed.history) ? parsed.history : []
      const index = typeof parsed.currentIndex === "number" ? parsed.currentIndex : history.length - 1
      const batch = history[Math.min(Math.max(0, index), Math.max(0, history.length - 1))]
      if (Array.isArray(batch)) {
        const bpms = batch
          .map((item) => (item && typeof item === "object" ? (item as { bpm?: unknown }).bpm : null))
          .filter((value): value is number => typeof value === "number" && Number.isFinite(value))
        if (bpms.length > 0) {
          return Math.round(bpms.reduce((sum, bpm) => sum + bpm, 0) / bpms.length)
        }
      }
    }
  } catch (error) {
    console.error("读取鼓点音频 BPM 失败:", error)
  }

  return 120
}

function saveAsShowcaseAudio(audioUrl: string, bpm: number) {
  const audioItem = {
    id: `humming-transition-${Date.now()}`,
    name: "哼唱电音衔接 30 秒片段",
    style: "电子 Electro",
    bpm,
    description: "10 秒哼唱电音衔接后接入相近 BPM 的 20 秒旋律。",
    audioUrl,
  }

  window.localStorage.setItem(
    FULL_AUDIO_STORAGE_KEY,
    JSON.stringify({
      history: [[audioItem, audioItem, audioItem]],
      currentIndex: 0,
      selectedAudioId: audioItem.id,
      batchesSignature: audioItem.id,
    }),
  )
}

export default function HummingTransitionPage() {
  const [isGenerating, setIsGenerating] = useState(false)
  const [isSeedingLibrary, setIsSeedingLibrary] = useState(false)
  const [result, setResult] = useState<GenerateTransitionResponse | null>(null)
  const [libraryStatus, setLibraryStatus] = useState<MelodyLibraryResponse | null>(null)
  const [beatBpm, setBeatBpm] = useState(120)
  const [selectedMelodyId, setSelectedMelodyId] = useState<string | null>(null)
  const [libraryRefreshKey, setLibraryRefreshKey] = useState(0)
  const [saved, setSaved] = useState(false)

  const outputUrlWithCacheBust = useMemo(() => {
    if (!result?.outputUrl) {
      return ""
    }

    return `${result.outputUrl}?v=${encodeURIComponent(result.generatedAt || "")}`
  }, [result])

  const transitionUrlWithCacheBust = useMemo(() => {
    if (!result?.transitionUrl) {
      return ""
    }

    return `${result.transitionUrl}?v=${encodeURIComponent(result.generatedAt || "")}`
  }, [result])

  const introUrlWithCacheBust = useMemo(() => {
    if (!result?.introUrl) {
      return ""
    }

    return `${result.introUrl}?v=${encodeURIComponent(result.generatedAt || "")}`
  }, [result])

  useEffect(() => {
    setBeatBpm(getStoredBeatBpm())
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    const params = new URLSearchParams({
      bpm: String(clampBpm(beatBpm)),
      limit: "6",
    })

    if (selectedMelodyId) {
      params.set("melodyId", selectedMelodyId)
    }

    void fetch(`/api/xiaobai-create/melody-library?${params.toString()}`, {
      signal: controller.signal,
    })
      .then((response) => response.json())
      .then((payload: MelodyLibraryResponse) => {
        setLibraryStatus(payload)
        if (selectedMelodyId && !payload.selectedAsset) {
          setSelectedMelodyId(null)
        }
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") {
          return
        }
        setLibraryStatus({ ok: false, error: "旋律库状态读取失败" })
      })

    return () => controller.abort()
  }, [beatBpm, selectedMelodyId, libraryRefreshKey])

  const handleGenerate = async () => {
    setIsGenerating(true)
    setResult(null)
    setSaved(false)

    try {
      const response = await fetch("/api/xiaobai-create/humming-transition", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bpm: clampBpm(beatBpm),
          ...(selectedMelodyId ? { melodyId: selectedMelodyId } : {}),
        }),
      })
      const payload = (await response.json()) as GenerateTransitionResponse

      if (!response.ok || !payload.ok) {
        throw new Error(payload.error || `生成失败(${response.status})`)
      }

      setResult(payload)
    } catch (error) {
      setResult({
        ok: false,
        error: error instanceof Error ? error.message : "生成失败",
      })
    } finally {
      setIsGenerating(false)
    }
  }

  const handleSaveForShowcase = () => {
    if (!result?.outputUrl) {
      return
    }

    saveAsShowcaseAudio(result.outputUrl, result.melody?.requestedBpm || beatBpm)
    setSaved(true)
  }

  const handleSeedLibrary = async () => {
    setIsSeedingLibrary(true)
    setLibraryStatus(null)

    try {
      const response = await fetch("/api/xiaobai-create/melody-library", {
        method: "POST",
      })
      const payload = (await response.json()) as MelodyLibraryResponse
      if (!response.ok || !payload.ok) {
        throw new Error(payload.error || `旋律库初始化失败(${response.status})`)
      }
      setLibraryStatus(payload)
      setLibraryRefreshKey((value) => value + 1)
    } catch (error) {
      setLibraryStatus({
        ok: false,
        error: error instanceof Error ? error.message : "旋律库初始化失败",
      })
    } finally {
      setIsSeedingLibrary(false)
    }
  }

  return (
    <main className="min-h-screen bg-[radial-gradient(circle_at_top,_#10233f_0%,_#111827_46%,_#020617_100%)] px-4 py-8 text-slate-100">
      <div className="mx-auto w-full max-w-5xl space-y-6">
        <div className="flex items-center justify-between gap-3">
          <Button asChild variant="outline" className="border-slate-600 bg-slate-900/60 hover:bg-slate-800/80">
            <Link href="/xiaobai-create">
              <ArrowLeft className="mr-2 h-4 w-4" />
              返回小白创作
            </Link>
          </Button>
          <p className="text-sm text-slate-400">小白创作 · 哼唱过渡生成</p>
        </div>

        <section className="grid gap-5 lg:grid-cols-[1.1fr_0.9fr]">
          <div className="space-y-5">
            <div>
              <Badge className="mb-3 border-cyan-400/40 bg-cyan-500/15 text-cyan-100">本地 FFmpeg 合成</Badge>
              <h1 className="text-4xl font-black tracking-tight text-slate-50">哼唱接电音过渡，再拼 20 秒旋律</h1>
              <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-300">
                输入固定读取 public 文件夹里的 录音.mp3。系统先合成 10 秒“哼唱 + 电音衔接”，再根据鼓点 BPM 从 50 条旋律库里选最接近的一条 20 秒旋律，拼成总长 30 秒。
              </p>
            </div>

            <Card className="border-slate-700/80 bg-slate-900/70 shadow-2xl shadow-slate-950/40 backdrop-blur-md">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-slate-50">
                  <Music2 className="h-5 w-5 text-cyan-300" />
                  原始哼唱
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="text-sm text-slate-400">public/录音.mp3</p>
                <audio controls className="w-full" preload="metadata" src={SOURCE_AUDIO_URL} />
              </CardContent>
            </Card>

            <Card className="border-slate-700/80 bg-slate-900/70 shadow-2xl shadow-slate-950/40 backdrop-blur-md">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-slate-50">
                  <Database className="h-5 w-5 text-emerald-300" />
                  20 秒旋律素材库
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="grid gap-3 text-sm sm:grid-cols-2">
                  <div className="rounded-lg border border-slate-700 bg-slate-950/60 p-3">
                    <p className="text-slate-400">鼓点 BPM</p>
                    <input
                      type="number"
                      min={40}
                      max={220}
                      value={beatBpm}
                      onChange={(event) => setBeatBpm(clampBpm(Number(event.target.value) || 120))}
                      className="mt-2 w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                    />
                  </div>
                  <div className="rounded-lg border border-slate-700 bg-slate-950/60 p-3">
                    <p className="text-slate-400">素材库状态</p>
                    <p className="mt-2 font-semibold text-slate-100">
                      {libraryStatus?.hasLibrary
                        ? `${libraryStatus.manifest?.count || 0} 条 / ${libraryStatus.manifest?.bpmRange?.join("-")} BPM`
                        : libraryStatus?.error || "尚未初始化"}
                    </p>
                  </div>
                </div>

                <Button
                  type="button"
                  onClick={handleSeedLibrary}
                  disabled={isSeedingLibrary}
                  variant="outline"
                  className="w-full border-emerald-500/50 bg-emerald-500/10 text-emerald-100 hover:bg-emerald-500/20"
                >
                  {isSeedingLibrary ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Database className="mr-2 h-4 w-4" />}
                  {isSeedingLibrary ? "正在生成并上传 50 条旋律..." : "初始化 / 重建 50 条 OSS 旋律库"}
                </Button>

                {libraryStatus?.recommendedAssets && libraryStatus.recommendedAssets.length > 0 && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <p className="text-sm font-semibold text-slate-100">推荐旋律</p>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setSelectedMelodyId(null)}
                        className="h-8 px-2 text-xs text-slate-300 hover:text-slate-100"
                      >
                        恢复自动匹配
                      </Button>
                    </div>
                    <div className="grid gap-2">
                      {libraryStatus.recommendedAssets.map((asset, index) => {
                        const isSelected = selectedMelodyId === asset.id
                        const isAutoTop = !selectedMelodyId && index === 0

                        return (
                          <button
                            key={asset.id}
                            type="button"
                            onClick={() => setSelectedMelodyId(asset.id)}
                            className={[
                              "rounded-xl border p-3 text-left transition-colors",
                              isSelected
                                ? "border-cyan-400 bg-cyan-500/10"
                                : isAutoTop
                                  ? "border-emerald-500/60 bg-emerald-500/10"
                                  : "border-slate-700 bg-slate-950/50 hover:border-slate-500",
                            ].join(" ")}
                          >
                            <div className="flex items-center justify-between gap-3">
                              <div>
                                <p className="font-semibold text-slate-100">{asset.title}</p>
                                <p className="mt-1 text-xs text-slate-400">
                                  {asset.style} · {asset.key} 调 · 能量 {Math.round(asset.energy * 100)}%
                                </p>
                              </div>
                              <div className="text-right text-xs">
                                <p className="font-semibold text-cyan-200">{asset.bpm} BPM</p>
                                <p className="text-slate-400">差值 {asset.bpmDelta}</p>
                              </div>
                            </div>
                            <div className="mt-2 text-xs text-slate-300">
                              {isSelected ? "已手动锁定这条旋律" : isAutoTop ? "当前自动匹配首选" : "点击改为手动锁定"}
                            </div>
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          <Card className="border-slate-700/80 bg-slate-900/70 shadow-2xl shadow-slate-950/40 backdrop-blur-md">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-slate-50">
                <Zap className="h-5 w-5 text-amber-300" />
                生成控制
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <Button
                type="button"
                onClick={handleGenerate}
                disabled={isGenerating}
                className="h-12 w-full bg-cyan-500 text-cyan-950 hover:bg-cyan-400"
              >
                {isGenerating ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
                {isGenerating ? "正在生成..." : "生成 30 秒音乐片段"}
              </Button>

              {result?.ok && (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-2 text-center text-xs sm:grid-cols-4">
                    <div className="rounded-lg border border-slate-700 bg-slate-950/60 p-3">
                      <p className="text-slate-400">哼唱段</p>
                      <p className="mt-1 font-semibold text-cyan-200">{formatDuration(result.hummingDurationSeconds)}</p>
                    </div>
                    <div className="rounded-lg border border-slate-700 bg-slate-950/60 p-3">
                      <p className="text-slate-400">过渡段</p>
                      <p className="mt-1 font-semibold text-amber-200">{formatDuration(result.transitionDurationSeconds)}</p>
                    </div>
                    <div className="rounded-lg border border-slate-700 bg-slate-950/60 p-3">
                      <p className="text-slate-400">旋律段</p>
                      <p className="mt-1 font-semibold text-violet-200">{formatDuration(result.melodyDurationSeconds)}</p>
                    </div>
                    <div className="rounded-lg border border-slate-700 bg-slate-950/60 p-3">
                      <p className="text-slate-400">总时长</p>
                      <p className="mt-1 font-semibold text-emerald-200">{formatDuration(result.totalDurationSeconds)}</p>
                    </div>
                  </div>

                  <div className="space-y-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4">
                    <p className="text-sm font-semibold text-emerald-100">最终 30 秒成片</p>
                    <audio controls className="w-full" preload="none" src={outputUrlWithCacheBust} />
                    <a className="text-xs text-cyan-200 underline" href={result.outputUrl} target="_blank" rel="noreferrer">
                      打开生成文件
                    </a>
                  </div>

                  {result.melody && (
                    <div className="rounded-xl border border-violet-500/30 bg-violet-500/10 p-4 text-xs text-violet-100">
                      <p className="font-semibold">{result.melody.title}</p>
                      <p className="mt-1">
                        鼓点 BPM {result.melody.requestedBpm}，匹配旋律 BPM {result.melody.selectedBpm}
                        {typeof result.melody.bpmDelta === "number" ? `，差值 ${result.melody.bpmDelta}` : ""}。
                      </p>
                      <p className="mt-1">
                        来源：{result.melody.source === "manifest" ? "OSS 旋律库" : "临时本地兜底旋律"} ·
                        匹配方式：{formatMatchMode(result.melody.matchedBy)} ·
                        {result.melody.key} 调 · 能量 {Math.round(result.melody.energy * 100)}%
                      </p>
                    </div>
                  )}

                  {introUrlWithCacheBust && (
                    <div className="space-y-2 rounded-xl border border-slate-700 bg-slate-950/50 p-4">
                      <p className="text-sm font-semibold text-slate-200">单独试听前 10 秒衔接段</p>
                      <audio controls className="w-full" preload="none" src={introUrlWithCacheBust} />
                    </div>
                  )}

                  {transitionUrlWithCacheBust && (
                    <div className="space-y-2 rounded-xl border border-slate-700 bg-slate-950/50 p-4">
                      <p className="text-sm font-semibold text-slate-200">单独试听电音过渡段</p>
                      <audio controls className="w-full" preload="none" src={transitionUrlWithCacheBust} />
                    </div>
                  )}

                  {(result.warnings?.length ?? 0) > 0 && (
                    <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-100">
                      {result.warnings?.join(" ")}
                    </div>
                  )}

                  <div className="grid gap-2 sm:grid-cols-2">
                    <Button
                      type="button"
                      onClick={handleSaveForShowcase}
                      variant="outline"
                      className="border-emerald-500/50 bg-emerald-500/10 text-emerald-100 hover:bg-emerald-500/20"
                    >
                      {saved ? <Check className="mr-2 h-4 w-4" /> : <Music2 className="mr-2 h-4 w-4" />}
                      {saved ? "已写入展示页" : "用于展示页"}
                    </Button>
                    <Button asChild className="bg-emerald-500 text-emerald-950 hover:bg-emerald-400">
                      <Link href="/xiaobai-create/showcase">
                        去展示页
                        <ArrowRight className="ml-2 h-4 w-4" />
                      </Link>
                    </Button>
                  </div>
                </div>
              )}

              {result && !result.ok && (
                <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-100">
                  {result.error || "生成失败"}
                </div>
              )}
            </CardContent>
          </Card>
        </section>
      </div>
    </main>
  )
}
