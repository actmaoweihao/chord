"use client"

import { useRouter } from "next/navigation"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { ArrowLeft, ArrowRight } from "lucide-react"

import { useEscapeShortcut } from "@/hooks/use-escape-shortcut"
import { useSpaceShortcut } from "@/hooks/use-space-shortcut"
import { BEAT_PRESETS, renderPresetBeatToFile } from "@/lib/beatLibrary"
import styles from "./page.module.css"

type StyleId = "sunny" | "dj" | "guofeng"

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

interface RawHummingCache {
  dataUrl: string
  mimeType?: string
  durationSec?: number | null
  createdAt?: number
}

interface RenderedStyleAudio {
  id: string
  name: string
  style: string
  bpm: number
  description: string
  audioUrl: string
  durationSec: number
  loopPlayback: boolean
}

const LYRICS_STORAGE_KEY = "xiaobai-creation-lyrics-v1"
const DRUM_AUDIO_STORAGE_KEY = "xiaobai-creation-drum-audio-v1"
const HUMMING_RAW_STORAGE_KEY = "xiaobai-creation-humming-raw-v1"
const HUMMING_RESULT_STORAGE_KEY = "xiaobai-creation-humming-definition-v1"
const FULL_AUDIO_STORAGE_KEY = "xiaobai-creation-full-audio-v2"

const SUNNY_MELODY_URL = "/generated/humming-melody-segment-1777037979373.wav"
const DJ_MELODY_URL_1 = "/dj1.mp3"
const DJ_MELODY_URL_ATTRAX = "/attrax.mp3"
const DJ_MELODY_URL_2 = "/dj2.mp3"
const GUOFENG_MELODY_CANDIDATES = [
  "/generate/古风-strong-electro-guofeng-suno.mp3",
  "/generate/古风-electro-guofeng-suno.mp3",
  "/古风.mp3",
  "/安静古风.mp3",
] as const

// 人声与旋律统一增益，保证两者音量权重一致
const STYLE_MIX_GAINS = {
  sunny: {
    hummingLead: 1.35,
    beatBed: 0.58,
    melodyTail: 0.64,
  },
  dj: {
    hummingPart: 1.2,
    beatBed: 0.56,
    djPartA: 0.6,
    // 按用户要求突出 attrax 段，音量显著提高。
    attraxPart: 2.4,
    djPartB: 0.6,
  },
  guofeng: {
    hummingPart: 1.35,
    beatBed: 0.58,
    guofengPart: 0.66,
  },
} as const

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

const STYLE_META: Record<StyleId, { name: string; description: string; loopPlayback: boolean }> = {
  sunny: {
    name: "欢快阳光风格",
    description: "哼唱与鼓点同步开场，鼓点循环，哼唱结束后衔接阳光旋律片段。",
    loopPlayback: false,
  },
  dj: {
    name: "DJ动感风格",
    description: "四段拼接：哼唱 + dj1 + attrax + dj2，用户鼓点全程同步循环。",
    loopPlayback: false,
  },
  guofeng: {
    name: "国风风格",
    description: "两段拼接：哼唱 + 古风，用户鼓点全程同步循环。",
    loopPlayback: false,
  },
}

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
  } catch {
    // ignore invalid lyrics cache
  }

  try {
    const rawDrumAudio = window.localStorage.getItem(DRUM_AUDIO_STORAGE_KEY)
    if (!rawDrumAudio) {
      return { lyricsText, drumBatch, selectedBeatIndex }
    }

    const parsed = JSON.parse(rawDrumAudio) as {
      history?: unknown
      currentIndex?: unknown
      selectedBeatIndex?: unknown
      selectedBeatId?: unknown
    }

    if (!Array.isArray(parsed.history) || parsed.history.length === 0) {
      return { lyricsText, drumBatch, selectedBeatIndex }
    }

    const currentIndex =
      typeof parsed.currentIndex === "number"
        ? Math.min(Math.max(0, Math.floor(parsed.currentIndex)), parsed.history.length - 1)
        : parsed.history.length - 1
    const batch = parsed.history[currentIndex]
    if (!Array.isArray(batch)) {
      return { lyricsText, drumBatch, selectedBeatIndex }
    }

    const validBatch = batch.filter(
      (item): item is DrumAudioItem =>
        Boolean(item) &&
        typeof item === "object" &&
        typeof (item as DrumAudioItem).id === "string" &&
        typeof (item as DrumAudioItem).name === "string" &&
        typeof (item as DrumAudioItem).style === "string" &&
        typeof (item as DrumAudioItem).bpm === "number" &&
        typeof (item as DrumAudioItem).description === "string" &&
        typeof (item as DrumAudioItem).audioUrl === "string",
    )

    drumBatch = validBatch
    if (drumBatch.length === 0) {
      return { lyricsText, drumBatch, selectedBeatIndex }
    }

    const selectedBeatId = typeof parsed.selectedBeatId === "string" ? parsed.selectedBeatId : ""
    const idMatchedIndex = selectedBeatId ? drumBatch.findIndex((item) => item.id === selectedBeatId) : -1
    if (idMatchedIndex >= 0) {
      selectedBeatIndex = idMatchedIndex
    } else if (typeof parsed.selectedBeatIndex === "number") {
      selectedBeatIndex = Math.min(Math.max(0, Math.floor(parsed.selectedBeatIndex)), drumBatch.length - 1)
    }
  } catch {
    // ignore invalid drum cache
  }

  return { lyricsText, drumBatch, selectedBeatIndex }
}

function getRawHummingCache(): RawHummingCache | null {
  if (typeof window === "undefined") return null

  try {
    const raw = window.localStorage.getItem(HUMMING_RAW_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as RawHummingCache
    if (!parsed || typeof parsed.dataUrl !== "string" || parsed.dataUrl.length === 0) return null
    return parsed
  } catch {
    return null
  }
}

function getBeatDurationSec(bpm: number): number {
  const safeBpm = Number.isFinite(bpm) && bpm > 0 ? bpm : 100
  return 60 / safeBpm
}

function alignToNextBeat(timeSec: number, bpm: number): number {
  const beatSec = getBeatDurationSec(bpm)
  if (!Number.isFinite(timeSec) || timeSec <= 0) return 0
  return Math.ceil(timeSec / beatSec) * beatSec
}

function getAudioContextCtor(): typeof AudioContext | null {
  if (typeof window === "undefined") return null
  return window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext || null
}

function audioBufferToWav(buffer: AudioBuffer): ArrayBuffer {
  const channelCount = buffer.numberOfChannels
  const sampleCount = buffer.length
  const bytesPerSample = 2
  const dataSize = sampleCount * channelCount * bytesPerSample
  const wavBuffer = new ArrayBuffer(44 + dataSize)
  const view = new DataView(wavBuffer)

  const writeString = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i += 1) view.setUint8(offset + i, value.charCodeAt(i))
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
  const channels = Array.from({ length: channelCount }, (_, idx) => buffer.getChannelData(idx))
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

async function decodeAudioFromUrl(url: string, context: AudioContext): Promise<AudioBuffer> {
  const response = await fetch(url)
  if (!response.ok) {
    throw new Error(`加载音频失败(${response.status}): ${url}`)
  }
  const arrayBuffer = await response.arrayBuffer()
  return await context.decodeAudioData(arrayBuffer.slice(0))
}

async function createBeatUrlFromPreset(beat: DrumAudioItem): Promise<string | null> {
  if (!beat.presetId || !Number.isFinite(beat.bpm) || beat.bpm <= 0) return null
  const preset = BEAT_PRESETS.find((item) => item.id === beat.presetId)
  if (!preset) return null

  const bars = typeof beat.bars === "number" && Number.isFinite(beat.bars) && beat.bars > 0 ? beat.bars : 2
  const beatFile = await renderPresetBeatToFile(preset, Math.round(beat.bpm), Math.round(bars))
  return URL.createObjectURL(beatFile)
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

function scheduleLoopSegment(
  offline: OfflineAudioContext,
  buffer: AudioBuffer,
  startSec: number,
  durationSec: number,
  gainValue: number,
): void {
  if (durationSec <= 0) return
  const source = offline.createBufferSource()
  const gain = offline.createGain()
  source.buffer = buffer
  source.loop = true
  source.connect(gain)
  gain.gain.value = gainValue
  gain.connect(offline.destination)
  source.start(startSec)
  source.stop(startSec + durationSec)
}

async function decodeAudioFromCandidates(urls: readonly string[], context: AudioContext): Promise<AudioBuffer> {
  let lastError: unknown = null
  for (const url of urls) {
    try {
      return await decodeAudioFromUrl(url, context)
    } catch (error) {
      lastError = error
    }
  }
  throw lastError instanceof Error ? lastError : new Error(`候选音频全部加载失败: ${urls.join(", ")}`)
}

function analyzeBufferLoudness(buffer: AudioBuffer): { peak: number; rms: number } {
  const channelCount = Math.max(1, buffer.numberOfChannels)
  const step = buffer.length > 200_000 ? 2 : 1
  let peak = 0
  let sumSquares = 0
  let samples = 0

  for (let channel = 0; channel < channelCount; channel += 1) {
    const channelData = buffer.getChannelData(channel)
    for (let idx = 0; idx < channelData.length; idx += step) {
      const sample = channelData[idx]
      const abs = Math.abs(sample)
      if (abs > peak) peak = abs
      sumSquares += sample * sample
      samples += 1
    }
  }

  if (samples === 0) {
    return { peak: 0, rms: 0 }
  }

  return {
    peak,
    rms: Math.sqrt(sumSquares / samples),
  }
}

function getHummingGainBoost(buffer: AudioBuffer): number {
  const { peak, rms } = analyzeBufferLoudness(buffer)
  if (peak <= 0.0001 || rms <= 0.0001) return 1.45

  // 优先把人声推到可听区间，同时限制峰值避免爆音
  const rmsTarget = 0.17
  const peakTarget = 0.76
  const rmsBoost = rmsTarget / rms
  const peakCap = peakTarget / peak
  return clamp(Math.min(rmsBoost, peakCap), 1.0, 1.9)
}

interface OneShotOptions {
  offsetSec?: number
  durationSec?: number
  playbackRate?: number
  fadeInSec?: number
  fadeOutSec?: number
}

function scheduleOneShot(
  offline: OfflineAudioContext,
  buffer: AudioBuffer,
  startSec: number,
  gainValue: number,
  options: OneShotOptions = {},
): void {
  const offsetSec = Math.max(0, options.offsetSec ?? 0)
  const playableDuration = Math.max(0, buffer.duration - offsetSec)
  const sourceDurationSec = Math.min(Math.max(0, options.durationSec ?? playableDuration), playableDuration)
  if (sourceDurationSec <= 0) return

  const playbackRate = clamp(options.playbackRate ?? 1, 0.88, 1.14)
  const renderedDurationSec = sourceDurationSec / playbackRate
  const fadeInSec = Math.max(0, Math.min(options.fadeInSec ?? 0.03, renderedDurationSec / 2))
  const fadeOutSec = Math.max(0, Math.min(options.fadeOutSec ?? 0.1, renderedDurationSec / 2))

  const source = offline.createBufferSource()
  const gain = offline.createGain()
  source.buffer = buffer
  source.playbackRate.value = playbackRate
  source.connect(gain)

  gain.gain.setValueAtTime(0, startSec)
  if (fadeInSec > 0) gain.gain.linearRampToValueAtTime(gainValue, startSec + fadeInSec)
  else gain.gain.setValueAtTime(gainValue, startSec)

  const holdUntil = Math.max(startSec, startSec + renderedDurationSec - fadeOutSec)
  gain.gain.setValueAtTime(gainValue, holdUntil)
  if (fadeOutSec > 0) gain.gain.linearRampToValueAtTime(0, startSec + renderedDurationSec)

  gain.connect(offline.destination)
  source.start(startSec, offsetSec, sourceDurationSec)
  source.stop(startSec + renderedDurationSec + 0.02)
}

async function renderSunnyStyle(
  humming: AudioBuffer,
  beat: AudioBuffer,
  sunny: AudioBuffer,
  hummingGainBoost: number,
  beatBpm: number,
): Promise<{ blob: Blob; durationSec: number }> {
  const melodyStartSec = alignToNextBeat(humming.duration, beatBpm)
  const durationSec = melodyStartSec + sunny.duration
  const sampleRate = Math.max(humming.sampleRate, beat.sampleRate, sunny.sampleRate)
  const frameCount = Math.max(1, Math.ceil(durationSec * sampleRate))
  const offline = new OfflineAudioContext(2, frameCount, sampleRate)

  scheduleOneShot(offline, humming, 0, STYLE_MIX_GAINS.sunny.hummingLead * hummingGainBoost)
  scheduleLoopSegment(offline, beat, 0, durationSec, STYLE_MIX_GAINS.sunny.beatBed)
  scheduleOneShot(offline, sunny, melodyStartSec, STYLE_MIX_GAINS.sunny.melodyTail, {
    fadeInSec: 0.06,
    fadeOutSec: 0.14,
  })

  const rendered = await offline.startRendering()
  return { blob: new Blob([audioBufferToWav(rendered)], { type: "audio/wav" }), durationSec }
}

async function renderDjStyle(
  humming: AudioBuffer,
  beat: AudioBuffer,
  dj1: AudioBuffer,
  attrax: AudioBuffer,
  dj2: AudioBuffer,
  hummingGainBoost: number,
): Promise<{ blob: Blob; durationSec: number }> {
  const part1Start = 0
  const part2Start = part1Start + humming.duration
  const part3Start = part2Start + dj1.duration
  const part4Start = part3Start + attrax.duration
  const durationSec = part4Start + dj2.duration
  const sampleRate = Math.max(humming.sampleRate, beat.sampleRate, dj1.sampleRate, attrax.sampleRate, dj2.sampleRate)
  const frameCount = Math.max(1, Math.ceil(durationSec * sampleRate))
  const offline = new OfflineAudioContext(2, frameCount, sampleRate)

  // attrax 段静音鼓点：只在前后两段播放鼓点循环。
  scheduleLoopSegment(offline, beat, 0, part3Start, STYLE_MIX_GAINS.dj.beatBed)
  scheduleLoopSegment(offline, beat, part4Start, durationSec - part4Start, STYLE_MIX_GAINS.dj.beatBed)
  scheduleOneShot(offline, humming, part1Start, STYLE_MIX_GAINS.dj.hummingPart * hummingGainBoost)
  scheduleOneShot(offline, dj1, part2Start, STYLE_MIX_GAINS.dj.djPartA)
  scheduleOneShot(offline, attrax, part3Start, STYLE_MIX_GAINS.dj.attraxPart, {
    fadeInSec: 0.008,
    fadeOutSec: 0.05,
  })
  scheduleOneShot(offline, dj2, part4Start, STYLE_MIX_GAINS.dj.djPartB)

  const rendered = await offline.startRendering()
  return { blob: new Blob([audioBufferToWav(rendered)], { type: "audio/wav" }), durationSec }
}

async function renderGuofengStyle(
  humming: AudioBuffer,
  beat: AudioBuffer,
  guofeng: AudioBuffer,
  hummingGainBoost: number,
): Promise<{ blob: Blob; durationSec: number }> {
  const melodyStartSec = humming.duration
  const durationSec = melodyStartSec + guofeng.duration
  const sampleRate = Math.max(humming.sampleRate, beat.sampleRate, guofeng.sampleRate)
  const frameCount = Math.max(1, Math.ceil(durationSec * sampleRate))
  const offline = new OfflineAudioContext(2, frameCount, sampleRate)

  scheduleOneShot(offline, humming, 0, STYLE_MIX_GAINS.guofeng.hummingPart * hummingGainBoost)
  scheduleLoopSegment(offline, beat, 0, durationSec, STYLE_MIX_GAINS.guofeng.beatBed)
  scheduleOneShot(offline, guofeng, melodyStartSec, STYLE_MIX_GAINS.guofeng.guofengPart, {
    fadeInSec: 0.06,
    fadeOutSec: 0.12,
  })

  const rendered = await offline.startRendering()
  return { blob: new Blob([audioBufferToWav(rendered)], { type: "audio/wav" }), durationSec }
}

function toHummingTracks(tracks: RenderedStyleAudio[]) {
  return tracks.map((item) => ({
    id: item.id,
    title: item.name,
    style: item.style,
    arrangement: item.description,
    audioPreviewUrl: item.audioUrl,
    lyricsExcerpt: "",
    melodyConcept: "",
  }))
}

export default function HummingStylePage() {
  const router = useRouter()
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const generatedUrlsRef = useRef<string[]>([])
  const revivedBeatUrlsRef = useRef<string[]>([])
  const retainedAudioUrlRef = useRef<string | null>(null)

  const [creationContext, setCreationContext] = useState<CreationContext | null>(null)
  const [rawHumming, setRawHumming] = useState<RawHummingCache | null>(null)
  const [activeStyle, setActiveStyle] = useState<StyleId>("sunny")
  const [renderedStyles, setRenderedStyles] = useState<Record<StyleId, RenderedStyleAudio | undefined>>({
    sunny: undefined,
    dj: undefined,
    guofeng: undefined,
  })
  const [isGenerating, setIsGenerating] = useState(false)
  const [statusText, setStatusText] = useState("进入页面后会自动生成并试听第一个风格。")

  const styleIds = useMemo(() => Object.keys(STYLE_META) as StyleId[], [])

  const selectedBeat = useMemo(() => {
    if (!creationContext || creationContext.drumBatch.length === 0) return null
    const idx = Math.min(Math.max(0, creationContext.selectedBeatIndex), creationContext.drumBatch.length - 1)
    return creationContext.drumBatch[idx]
  }, [creationContext])

  const releaseGeneratedUrls = useCallback(() => {
    for (const url of generatedUrlsRef.current) {
      if (retainedAudioUrlRef.current && url === retainedAudioUrlRef.current) continue
      URL.revokeObjectURL(url)
    }
    generatedUrlsRef.current = []
  }, [])

  const releaseRevivedBeatUrls = useCallback(() => {
    for (const url of revivedBeatUrlsRef.current) URL.revokeObjectURL(url)
    revivedBeatUrlsRef.current = []
  }, [])

  const resolveBeatAudioUrl = useCallback(async (beat: DrumAudioItem): Promise<string> => {
    if (!beat.audioUrl.startsWith("blob:")) return beat.audioUrl
    const regenerated = await createBeatUrlFromPreset(beat)
    if (regenerated) {
      revivedBeatUrlsRef.current.push(regenerated)
      return regenerated
    }
    return beat.audioUrl
  }, [])

  const playRendered = useCallback(async (rendered: RenderedStyleAudio | undefined) => {
    const audio = audioRef.current
    if (!audio || !rendered) return

    audio.loop = rendered.loopPlayback
    if (audio.src !== rendered.audioUrl) {
      audio.src = rendered.audioUrl
    }

    try {
      audio.currentTime = 0
      await audio.play()
    } catch {
      // autoplay may be blocked by browser policy
    }
  }, [])

  const generateStyleAudio = useCallback(async (styleId: StyleId): Promise<RenderedStyleAudio> => {
    if (!rawHumming || !selectedBeat) {
      throw new Error("缺少哼唱音频或鼓点信息，请返回第四步重新录音。")
    }

    const AudioContextCtor = getAudioContextCtor()
    if (!AudioContextCtor) {
      throw new Error("当前浏览器不支持 Web Audio，无法生成风格拼接音频。")
    }

    const context = new AudioContextCtor()
    try {
      const beatUrl = await resolveBeatAudioUrl(selectedBeat)
      const [hummingBuffer, beatBuffer] = await Promise.all([
        decodeAudioFromUrl(rawHumming.dataUrl, context),
        decodeAudioFromUrl(beatUrl, context),
      ])
      const hummingGainBoost = getHummingGainBoost(hummingBuffer)

      let rendered: { blob: Blob; durationSec: number }
      if (styleId === "sunny") {
        const sunnyBuffer = await decodeAudioFromUrl(SUNNY_MELODY_URL, context)
        rendered = await renderSunnyStyle(hummingBuffer, beatBuffer, sunnyBuffer, hummingGainBoost, selectedBeat.bpm)
      } else if (styleId === "dj") {
        const [dj1Buffer, attraxBuffer, dj2Buffer] = await Promise.all([
          decodeAudioFromUrl(DJ_MELODY_URL_1, context),
          decodeAudioFromUrl(DJ_MELODY_URL_ATTRAX, context),
          decodeAudioFromUrl(DJ_MELODY_URL_2, context),
        ])
        rendered = await renderDjStyle(hummingBuffer, beatBuffer, dj1Buffer, attraxBuffer, dj2Buffer, hummingGainBoost)
      } else {
        const guofengBuffer = await decodeAudioFromCandidates(GUOFENG_MELODY_CANDIDATES, context)
        rendered = await renderGuofengStyle(hummingBuffer, beatBuffer, guofengBuffer, hummingGainBoost)
      }

      const audioUrl = URL.createObjectURL(rendered.blob)
      generatedUrlsRef.current.push(audioUrl)
      const styleMeta = STYLE_META[styleId]
      return {
        id: `${styleId}-${Date.now()}`,
        name: styleMeta.name,
        style: styleMeta.name,
        bpm: Math.round(selectedBeat.bpm),
        description: styleMeta.description,
        audioUrl,
        durationSec: Number(rendered.durationSec.toFixed(2)),
        loopPlayback: styleMeta.loopPlayback,
      }
    } finally {
      await context.close()
    }
  }, [rawHumming, resolveBeatAudioUrl, selectedBeat])

  const ensureStyleGenerated = useCallback(async (styleId: StyleId): Promise<RenderedStyleAudio> => {
    const cached = renderedStyles[styleId]
    if (cached) return cached

    setIsGenerating(true)
    setStatusText(`正在生成 ${STYLE_META[styleId].name}...`)
    try {
      const rendered = await generateStyleAudio(styleId)
      setRenderedStyles((prev) => ({ ...prev, [styleId]: rendered }))
      setStatusText(`${STYLE_META[styleId].name} 已生成，可试听。`)
      return rendered
    } finally {
      setIsGenerating(false)
    }
  }, [generateStyleAudio, renderedStyles])

  useEffect(() => {
    const loadedContext = getCreationContextFromStorage()
    const loadedRawHumming = getRawHummingCache()

    if (!loadedRawHumming) {
      router.replace("/xiaobai-create/humming-definition")
      return
    }

    setCreationContext(loadedContext)
    setRawHumming(loadedRawHumming)
  }, [router])

  useEffect(() => {
    if (!rawHumming || !selectedBeat) return

    let cancelled = false
    const timer = window.setTimeout(() => {
      void ensureStyleGenerated(activeStyle)
        .then((rendered) => {
          if (cancelled) return
          void playRendered(rendered)
        })
        .catch((error: unknown) => {
          if (cancelled) return
          setStatusText(error instanceof Error ? error.message : "风格生成失败")
        })
    }, 180)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [activeStyle, ensureStyleGenerated, playRendered, rawHumming, selectedBeat])

  useEffect(() => {
    const tracks = Object.values(renderedStyles).filter(Boolean) as RenderedStyleAudio[]
    if (tracks.length === 0 || typeof window === "undefined") return

    window.localStorage.setItem(
      HUMMING_RESULT_STORAGE_KEY,
      JSON.stringify({
        provider: "style-composer",
        usedRealApi: false,
        tracks: toHummingTracks(tracks),
        createdAt: Date.now(),
      }),
    )
  }, [renderedStyles])

  useEffect(() => {
    return () => {
      releaseGeneratedUrls()
      releaseRevivedBeatUrls()
    }
  }, [releaseGeneratedUrls, releaseRevivedBeatUrls])

  const handleChooseStyle = useCallback(async (styleId: StyleId) => {
    setActiveStyle(styleId)
    setStatusText(`正在切换到 ${STYLE_META[styleId].name}...`)
    try {
      const rendered = await ensureStyleGenerated(styleId)
      await playRendered(rendered)
    } catch (error) {
      setStatusText(error instanceof Error ? error.message : "风格生成失败，请重试")
    }
  }, [ensureStyleGenerated, playRendered])

  const handleCycleStyle = useCallback(() => {
    const currentIndex = styleIds.indexOf(activeStyle)
    const nextStyle = styleIds[(currentIndex + 1) % styleIds.length]
    void handleChooseStyle(nextStyle)
  }, [activeStyle, handleChooseStyle, styleIds])

  useEffect(() => {
    if (typeof window === "undefined") return

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat) return
      const target = event.target as HTMLElement | null
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) {
        return
      }

      const key = event.key.toUpperCase()
      if (key === "F") {
        event.preventDefault()
        void handleChooseStyle(styleIds[0])
      } else if (key === "G") {
        event.preventDefault()
        void handleChooseStyle(styleIds[1])
      } else if (key === "H") {
        event.preventDefault()
        void handleChooseStyle(styleIds[2])
      }
    }

    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [handleChooseStyle, styleIds])

  const currentRendered = renderedStyles[activeStyle]
  const canContinue = Boolean(currentRendered) && !isGenerating

  const goNext = useCallback(() => {
    void (async () => {
      try {
        const selected = await ensureStyleGenerated(activeStyle)
        if (typeof window === "undefined") return

        retainedAudioUrlRef.current = selected.audioUrl
        const audioItem = {
          id: `style-selected-${activeStyle}-${Date.now()}`,
          name: selected.name,
          style: selected.style,
          bpm: selected.bpm,
          description: selected.description,
          audioUrl: selected.audioUrl,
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

        router.push("/xiaobai-create/showcase")
      } catch (error) {
        setStatusText(error instanceof Error ? error.message : "保存风格失败，请重试")
      }
    })()
  }, [activeStyle, ensureStyleGenerated, router])

  const goPrev = useCallback(() => {
    router.push("/xiaobai-create/humming-definition")
  }, [router])

  useSpaceShortcut(goNext, { enabled: canContinue })
  useEscapeShortcut(goPrev)

  return (
    <main className={styles.page}>
      <div className={styles.stage}>
        <header className={styles.topRow}>
          <h1 className={styles.paperTitle}>选一个旋律拼接风格吧</h1>
          <button type="button" onClick={handleCycleStyle} className={`${styles.paperButton} ${styles.switchButton}`}>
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

            <div className={styles.mainColumn}>
              <div className={styles.songList}>
                {styleIds.map((styleId) => {
                  const meta = STYLE_META[styleId]
                  const rendered = renderedStyles[styleId]
                  const active = activeStyle === styleId
                  const autoGenerating = styleId === activeStyle && isGenerating
                  return (
                    <button
                      key={styleId}
                      type="button"
                      onClick={() => void handleChooseStyle(styleId)}
                      disabled={isGenerating}
                      className={`${styles.styleCard} ${active ? styles.styleCardActive : ""}`}
                    >
                      <p className={styles.styleName}>{meta.name}</p>
                      <p className={styles.styleDescription}>{meta.description}</p>
                      <p className={styles.styleMeta}>
                        {rendered
                          ? `已生成 · ${rendered.durationSec.toFixed(1)}s`
                          : autoGenerating
                            ? "自动生成中..."
                            : "按 F/G/H 或点击切换试听"}
                      </p>
                    </button>
                  )
                })}
              </div>

              <div className={styles.previewPanel}>
                <p className={styles.previewHint}>当前风格试听（进页自动播放第一个）</p>
                <p className={styles.previewStatus}>{statusText}</p>
                <audio ref={audioRef} controls className={styles.audioControl} preload="none" />
              </div>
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
          <button type="button" onClick={goPrev} className={`${styles.paperButton} ${styles.navButton}`}>
            <ArrowLeft className={styles.navIcon} />
            pre
          </button>
          <button type="button" onClick={goNext} disabled={!canContinue} className={`${styles.paperButton} ${styles.navButton}`}>
            next
            <ArrowRight className={styles.navIcon} />
          </button>
        </div>

        <p className={styles.stepHint}>小白创作 · 第五步：选择旋律拼接风格</p>
        <div className={styles.historyTrack} aria-hidden="true" />
      </div>
    </main>
  )
}
