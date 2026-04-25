"use client"

import { useEffect, useMemo, useState } from "react"
import { Activity, Gauge, Music2, Upload } from "lucide-react"
import { Button } from "@/components/ui/button"
import { analyzeAudioBuffer, pickPreferredBpm, type BpmAnalysisResult } from "@/lib/audioBpm"
import { BEAT_PRESETS, renderPresetBeatToFile } from "@/lib/beatLibrary"

type GeneratedBeatItem = {
  key: string
  presetId: string
  presetName: string
  description: string
  bpm: number
  bars: number
  file: File
  url: string
}

type AudioBpmDebugPanelProps = {
  onBeatFileSelected?: (file: File, label: string) => void
}

export function AudioBpmDebugPanel({ onBeatFileSelected }: AudioBpmDebugPanelProps) {
  const [file, setFile] = useState<File | null>(null)
  const [audioUrl, setAudioUrl] = useState("")
  const [result, setResult] = useState<BpmAnalysisResult | null>(null)
  const [isAnalyzing, setIsAnalyzing] = useState(false)
  const [errorMessage, setErrorMessage] = useState("")

  const [beatBpm, setBeatBpm] = useState(96)
  const [beatBars, setBeatBars] = useState(4)
  const [selectedPresetIds, setSelectedPresetIds] = useState<string[]>([
    BEAT_PRESETS[0].id,
    BEAT_PRESETS[1].id,
    BEAT_PRESETS[2].id,
  ])
  const [generatedBeats, setGeneratedBeats] = useState<GeneratedBeatItem[]>([])
  const [activeBeatKey, setActiveBeatKey] = useState("")
  const [isGeneratingBeats, setIsGeneratingBeats] = useState(false)
  const [beatError, setBeatError] = useState("")

  useEffect(() => {
    if (!file) {
      setAudioUrl("")
      return
    }

    const nextUrl = URL.createObjectURL(file)
    setAudioUrl(nextUrl)
    return () => URL.revokeObjectURL(nextUrl)
  }, [file])

  useEffect(() => {
    return () => {
      for (const item of generatedBeats) {
        URL.revokeObjectURL(item.url)
      }
    }
  }, [generatedBeats])

  const resultLabel = useMemo(() => {
    if (!result) return "等待音频"
    if (result.bpm === null) return "未检测到稳定节拍"
    return `${result.bpm} BPM`
  }, [result])

  const handleAnalyze = async () => {
    if (!file) {
      setErrorMessage("请先选择一段音频")
      return
    }

    setIsAnalyzing(true)
    setErrorMessage("")
    setResult(null)

    const audioContext = new AudioContext()
    try {
      const arrayBuffer = await file.arrayBuffer()
      const audioBuffer = await audioContext.decodeAudioData(arrayBuffer)
      const analysis = analyzeAudioBuffer(audioBuffer)
      setResult(analysis)

      const preferredBpm = pickPreferredBpm(analysis, { minBpm: 70, maxBpm: 120 })
      if (preferredBpm) {
        setBeatBpm(preferredBpm)
      }
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "音频解码或分析失败")
    } finally {
      await audioContext.close()
      setIsAnalyzing(false)
    }
  }

  const togglePreset = (presetId: string) => {
    setSelectedPresetIds((prev) =>
      prev.includes(presetId) ? prev.filter((id) => id !== presetId) : [...prev, presetId],
    )
  }

  const handleGeneratePresetBeats = async () => {
    setBeatError("")

    if (selectedPresetIds.length === 0) {
      setBeatError("请至少选择一个节奏型")
      return
    }

    setIsGeneratingBeats(true)
    try {
      const nextItems = await Promise.all(
        BEAT_PRESETS.filter((preset) => selectedPresetIds.includes(preset.id)).map(async (preset) => {
          const beatFile = await renderPresetBeatToFile(preset, beatBpm, beatBars)
          const beatUrl = URL.createObjectURL(beatFile)
          return {
            key: `${preset.id}-${beatBpm}-${beatBars}`,
            presetId: preset.id,
            presetName: preset.name,
            description: preset.description,
            bpm: beatBpm,
            bars: beatBars,
            file: beatFile,
            url: beatUrl,
          } satisfies GeneratedBeatItem
        }),
      )

      setGeneratedBeats((prev) => {
        for (const item of prev) {
          URL.revokeObjectURL(item.url)
        }
        return nextItems
      })
      setActiveBeatKey("")
    } catch (error) {
      setBeatError(error instanceof Error ? error.message : "候选 Beat 生成失败")
    } finally {
      setIsGeneratingBeats(false)
    }
  }

  const handlePickBeat = (item: GeneratedBeatItem) => {
    const label = `${item.presetName} / ${item.bpm} BPM / ${item.bars} 小节`
    setActiveBeatKey(item.key)
    onBeatFileSelected?.(item.file, label)
  }

  return (
    <section className="bg-white rounded-lg shadow-md p-6 mb-6">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between mb-5">
        <div>
          <h2 className="text-xl font-semibold mb-1">🥁 音频 BPM 粗测</h2>
          <p className="text-sm text-gray-600">
            上传拍手、鼓点或键盘触发的节奏音，浏览器端用 Web Audio API 解码估算 BPM，并在这里批量产出内置 Beat 候选。
          </p>
        </div>
        <div className="rounded-md border bg-gray-50 px-4 py-3 min-w-[160px] text-center">
          <div className="text-xs text-gray-500 mb-1">估算结果</div>
          <div className="text-2xl font-bold text-gray-900">{resultLabel}</div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[1.1fr_0.9fr] gap-6">
        <div className="space-y-4">
          <label className="block rounded-md border border-dashed border-gray-300 bg-gray-50 p-5">
            <div className="flex items-center gap-3 mb-3">
              <Upload className="w-5 h-5 text-blue-600" />
              <span className="font-medium text-gray-800">选择音频文件</span>
            </div>
            <input
              type="file"
              accept="audio/*"
              onChange={(event) => {
                setFile(event.target.files?.[0] ?? null)
                setResult(null)
                setErrorMessage("")
              }}
              className="block w-full text-sm"
            />
            {file && (
              <p className="text-xs text-gray-500 mt-3">
                {file.name} · {Math.round(file.size / 1024)} KB
              </p>
            )}
          </label>

          {audioUrl && <audio controls src={audioUrl} className="w-full" />}

          <div className="flex flex-wrap gap-2">
            <Button
              onClick={handleAnalyze}
              disabled={!file || isAnalyzing}
              className="bg-blue-600 hover:bg-blue-700"
            >
              <Gauge className="w-4 h-4 mr-2" />
              {isAnalyzing ? "分析中..." : "分析 BPM"}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={!result?.bpm}
              onClick={() => {
                if (result) {
                  const preferredBpm = pickPreferredBpm(result, { minBpm: 70, maxBpm: 120 })
                  if (preferredBpm) {
                    setBeatBpm(preferredBpm)
                  }
                }
              }}
            >
              使用估算 BPM
            </Button>
          </div>

          {errorMessage && (
            <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              {errorMessage}
            </div>
          )}
        </div>

        <div className="rounded-md border p-4 space-y-4">
          <div className="flex items-center gap-2 font-medium text-gray-800">
            <Activity className="w-4 h-4 text-green-600" />
            分析细节
          </div>

          {result ? (
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div className="rounded bg-gray-50 p-3">
                <div className="text-gray-500">置信度</div>
                <div className="font-semibold">{Math.round(result.confidence * 100)}%</div>
              </div>
              <div className="rounded bg-gray-50 p-3">
                <div className="text-gray-500">检测峰值</div>
                <div className="font-semibold">{result.peakCount}</div>
              </div>
              <div className="rounded bg-gray-50 p-3">
                <div className="text-gray-500">时长</div>
                <div className="font-semibold">{result.durationSec.toFixed(2)}s</div>
              </div>
              <div className="rounded bg-gray-50 p-3">
                <div className="text-gray-500">采样率</div>
                <div className="font-semibold">{result.sampleRate} Hz</div>
              </div>
            </div>
          ) : (
            <div className="text-sm text-gray-500">选择音频后点击分析。</div>
          )}

          {result?.candidates.length ? (
            <div>
              <div className="flex items-center gap-2 text-sm font-medium text-gray-800 mb-2">
                <Music2 className="w-4 h-4 text-purple-600" />
                候选 BPM
              </div>
              <div className="space-y-2">
                {result.candidates.map((candidate) => (
                  <div key={candidate.bpm} className="flex items-center gap-3">
                    <div className="w-16 text-sm font-medium">{candidate.bpm}</div>
                    <div className="h-2 flex-1 rounded bg-gray-100 overflow-hidden">
                      <div
                        className="h-full bg-purple-500"
                        style={{
                          width: `${Math.max(
                            8,
                            (candidate.score / result.candidates[0].score) * 100,
                          )}%`,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </div>

      <div className="mt-6 rounded-md border p-4 bg-slate-50">
        <div className="flex flex-col gap-1 mb-4">
          <p className="font-medium text-gray-800">内置 Beat 库（从 1 并入 2）</p>
          <p className="text-xs text-gray-500">
            多选节奏型后，按当前 BPM 和小节数批量产出候选 Beat。可下载保存，也可设为当前 Beat 给上方生成面板使用。
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-[1fr_180px_180px_auto] gap-3">
          <div className="rounded border bg-white p-3 max-h-[172px] overflow-y-auto">
            <div className="text-xs text-gray-500 mb-2">节奏型（可多选）</div>
            <div className="space-y-2">
              {BEAT_PRESETS.map((preset) => (
                <label key={preset.id} className="flex items-center gap-2 text-sm cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selectedPresetIds.includes(preset.id)}
                    onChange={() => togglePreset(preset.id)}
                  />
                  <span>{preset.name}</span>
                </label>
              ))}
            </div>
          </div>

          <label className="text-sm">
            BPM
            <input
              type="number"
              min={40}
              max={220}
              value={beatBpm}
              onChange={(event) => setBeatBpm(Number(event.target.value))}
              className="mt-1 w-full rounded border px-2 py-2 bg-white"
            />
          </label>

          <label className="text-sm">
            小节数
            <input
              type="number"
              min={1}
              max={16}
              value={beatBars}
              onChange={(event) => setBeatBars(Number(event.target.value))}
              className="mt-1 w-full rounded border px-2 py-2 bg-white"
            />
          </label>

          <div className="md:pt-6">
            <Button
              type="button"
              variant="outline"
              onClick={handleGeneratePresetBeats}
              disabled={isGeneratingBeats}
              className="w-full"
            >
              {isGeneratingBeats ? "生成中..." : "批量产出候选 Beat"}
            </Button>
          </div>
        </div>

        {beatError && (
          <div className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            {beatError}
          </div>
        )}

        {generatedBeats.length > 0 && (
          <div className="mt-4 space-y-3">
            {generatedBeats.map((item) => (
              <div
                key={item.key}
                className={`rounded-md border p-3 ${
                  activeBeatKey === item.key ? "border-blue-500 bg-blue-50/50" : "bg-white"
                }`}
              >
                <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
                  <div>
                    <p className="text-sm font-medium text-gray-800">
                      {item.presetName} / {item.bpm} BPM / {item.bars} 小节
                    </p>
                    <p className="text-xs text-gray-500">{item.description}</p>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => handlePickBeat(item)}
                    >
                      设为当前 Beat
                    </Button>
                    <a
                      href={item.url}
                      download={item.file.name}
                      className="inline-flex h-9 items-center rounded-md border border-gray-300 bg-white px-3 text-sm font-medium hover:bg-gray-50"
                    >
                      保存音频
                    </a>
                  </div>
                </div>
                <audio controls src={item.url} className="w-full mt-3" />
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  )
}
