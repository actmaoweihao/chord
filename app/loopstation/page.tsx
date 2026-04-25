"use client"

import Link from "next/link"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { ArrowLeft, Circle, Disc3, Keyboard, RotateCcw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import type {
  ChordKeyBinding,
  DegreeKeyBinding,
  LoopEvent,
  LoopKeymap,
  LoopstationSettings,
  RightHandKeyBinding,
} from "@/types/loopstation"

type TrackId = 1 | 2 | 3 | 4 | 5
type TrackStatus = "idle" | "recording" | "playing"

interface TrackState {
  id: TrackId
  key: string
  status: TrackStatus
  events: LoopEvent[]
}

type TrackVolumeMap = Record<TrackId, number>
type InstrumentVolumeState = {
  drum: number
  piano: number
}
type SustainState = {
  pianoLoopMs: number
  chordLoopMs: number
}

type RuntimeAction =
  | { lane: "drum"; key: string; drum: "kick" | "snare" }
  | { lane: "piano"; key: string; step: number }
  | { lane: "chord"; key: string; chord: string }
  | { lane: "bass"; key: string; degree: number }

interface RecordingSession {
  trackId: TrackId
  startedAtMs: number
  firstLoop: boolean
}

interface ActiveVoice {
  ctx: AudioContext
  masterGain: GainNode
  stopNodes: Array<AudioBufferSourceNode | OscillatorNode>
  releaseTimeoutId?: number
}

const STORAGE_KEY = "musicHero_loopstation_settings_v1"
const TRACK_VOLUME_STORAGE_KEY = "musicHero_loopstation_track_volumes_v1"
const INSTRUMENT_VOLUME_STORAGE_KEY = "musicHero_loopstation_instrument_volumes_v1"
const SUSTAIN_STORAGE_KEY = "musicHero_loopstation_sustain_v1"
const LONG_PRESS_MS = 420
const LIVE_PIANO_RELEASE_MS = 240
const LIVE_CHORD_RELEASE_MS = 180
const LIVE_BASS_RELEASE_MS = 220
const LOOP_PIANO_RELEASE_MS = 260
const LOOP_CHORD_RELEASE_MS = 300
const LOOP_BASS_RELEASE_MS = 320
const TRACK_KEYS: Array<{ id: TrackId; key: string }> = [
  { id: 1, key: "6" },
  { id: 2, key: "7" },
  { id: 3, key: "8" },
  { id: 4, key: "9" },
  { id: 5, key: "0" },
]
const TRACK_KEY_SET = new Set(TRACK_KEYS.map((item) => item.key))

const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"] as const
const MAJOR_SCALE_INTERVALS = [0, 2, 4, 5, 7, 9, 11] as const
const MINOR_SCALE_INTERVALS = [0, 2, 3, 5, 7, 8, 10] as const
const RIGHT_HAND_DEGREE_LABELS = ["5", "6", "7", "1", "2", "3", "4", "5", "6", "7", "1", "2", "3"] as const

const DEFAULT_RIGHT_HAND_STEPS: number[] = [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17]
const DEFAULT_RIGHT_HAND_KEYS = ["q", "w", "e", "r", "t", "y", "u", "i", "o", "p", "[", "]", "\\"]
const DEFAULT_CHORD_KEYS = ["a", "s", "d", "f", "g", "h", "j", "k", "l"]
const DEFAULT_BASS_KEYS = ["z", "x", "c", "v", "b", "n", "m"]
const DEFAULT_CHORD_SYMBOLS = ["G", "C", "Am7", "F", "Gsus4", "Dm7", "Em", "C", "G"]
const CHORD_ROOT_OPTIONS = ["C", "C#", "Db", "D", "D#", "Eb", "E", "F", "F#", "Gb", "G", "G#", "Ab", "A", "A#", "Bb", "B"] as const
const CHORD_SUFFIX_OPTIONS = ["", "m", "7", "maj7", "m7", "sus4", "sus2", "dim", "m7b5", "6", "m6", "add9"] as const
const CHORD_SYMBOL_OPTIONS = CHORD_ROOT_OPTIONS.flatMap((root) => CHORD_SUFFIX_OPTIONS.map((suffix) => `${root}${suffix}`))
const PIANO_SAMPLE_MIDI_NOTES = [36, 48, 60, 62, 64, 65, 67, 69, 71, 72, 74, 76, 77, 79, 81, 83, 84] as const
const PIANO_SAMPLE_FILE_MAP: Record<number, string> = {
  36: "/audio/piano/C2.mp3",
  48: "/audio/piano/C3.mp3",
  60: "/audio/piano/C4.mp3",
  62: "/audio/piano/D4.mp3",
  64: "/audio/piano/E4.mp3",
  65: "/audio/piano/F4.mp3",
  67: "/audio/piano/G4.mp3",
  69: "/audio/piano/A4.mp3",
  71: "/audio/piano/B4.mp3",
  72: "/audio/piano/C5.mp3",
  74: "/audio/piano/D5.mp3",
  76: "/audio/piano/E5.mp3",
  77: "/audio/piano/F5.mp3",
  79: "/audio/piano/G5.mp3",
  81: "/audio/piano/A5.mp3",
  83: "/audio/piano/B5.mp3",
  84: "/audio/piano/C6.mp3",
}
const BASS_SAMPLE_MIDI_NOTES = [25, 28, 31, 34, 37, 40, 43] as const
const BASS_SAMPLE_FILE_MAP: Record<number, string> = {
  25: "/audio/bass/Cs1.mp3",
  28: "/audio/bass/E1.mp3",
  31: "/audio/bass/G1.mp3",
  34: "/audio/bass/As1.mp3",
  37: "/audio/bass/Cs2.mp3",
  40: "/audio/bass/E2.mp3",
  43: "/audio/bass/G2.mp3",
}

const DEFAULT_KEYMAP: LoopKeymap = {
  drums: {
    kick: "1",
    snare: "2",
  },
  rightHand: DEFAULT_RIGHT_HAND_KEYS.map((key, index) => ({
    key,
    step: DEFAULT_RIGHT_HAND_STEPS[index],
  })),
  chords: DEFAULT_CHORD_KEYS.map((key, index) => ({
    key,
    chord: DEFAULT_CHORD_SYMBOLS[index],
    degree: (index % 7) + 1,
  })),
  bass: DEFAULT_BASS_KEYS.map((key, index) => ({
    key,
    degree: index + 1,
  })),
}

const DEFAULT_SETTINGS: LoopstationSettings = {
  tonic: "C",
  scaleMode: "major",
  keymap: DEFAULT_KEYMAP,
  metronomeEnabled: true,
}

function createInitialTracks(): TrackState[] {
  return TRACK_KEYS.map((item) => ({
    id: item.id,
    key: item.key,
    status: "idle",
    events: [],
  }))
}

function createDefaultTrackVolumes(): TrackVolumeMap {
  return {
    1: 1,
    2: 1,
    3: 1,
    4: 1,
    5: 1,
  }
}

function createDefaultInstrumentVolumes(): InstrumentVolumeState {
  return {
    drum: 1,
    piano: 1.8,
  }
}

function createDefaultSustainSettings(): SustainState {
  return {
    pianoLoopMs: 520,
    chordLoopMs: 620,
  }
}

function cloneKeymap(keymap: LoopKeymap): LoopKeymap {
  return {
    drums: { ...keymap.drums },
    rightHand: keymap.rightHand.map((item) => ({ ...item })),
    chords: keymap.chords.map((item) => ({ ...item })),
    bass: keymap.bass.map((item) => ({ ...item })),
  }
}

function normalizeSingleKey(raw: string): string {
  if (!raw) return ""
  const normalized = raw.slice(-1).toLowerCase()
  if (normalized === " ") return ""
  return normalized
}

function getScaleIntervals(mode: "major" | "minor"): readonly number[] {
  return mode === "major" ? MAJOR_SCALE_INTERVALS : MINOR_SCALE_INTERVALS
}

function getTonicIndex(tonic: string): number {
  const index = NOTE_NAMES.indexOf(tonic as (typeof NOTE_NAMES)[number])
  return index >= 0 ? index : 0
}

function getMidiFromScaleStep(
  tonic: string,
  scaleMode: "major" | "minor",
  step: number,
  baseOctave: number
): number {
  const safeStep = Math.max(1, step)
  const zeroBased = safeStep - 1
  const octaveOffset = Math.floor(zeroBased / 7)
  const degreeIndex = zeroBased % 7
  const tonicMidi = 12 * (baseOctave + 1) + getTonicIndex(tonic)
  const semitoneOffset = getScaleIntervals(scaleMode)[degreeIndex] + octaveOffset * 12
  return tonicMidi + semitoneOffset
}

function midiToFrequency(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12)
}

function getChordQuality(scaleMode: "major" | "minor", degree: number): "maj" | "min" | "dim" {
  const majorQualities: Array<"maj" | "min" | "dim"> = ["maj", "min", "min", "maj", "maj", "min", "dim"]
  const minorQualities: Array<"maj" | "min" | "dim"> = ["min", "dim", "maj", "min", "min", "maj", "maj"]
  const index = ((degree - 1) % 7 + 7) % 7
  return scaleMode === "major" ? majorQualities[index] : minorQualities[index]
}

function getChordName(tonic: string, scaleMode: "major" | "minor", degree: number): string {
  const midi = getMidiFromScaleStep(tonic, scaleMode, degree, 3)
  const noteName = NOTE_NAMES[midi % 12]
  const quality = getChordQuality(scaleMode, degree)
  if (quality === "maj") return noteName
  if (quality === "min") return `${noteName}m`
  return `${noteName}dim`
}

function sanitizeLoadedSettings(input: unknown): LoopstationSettings {
  if (!input || typeof input !== "object") {
    return {
      ...DEFAULT_SETTINGS,
      keymap: cloneKeymap(DEFAULT_SETTINGS.keymap),
    }
  }

  const raw = input as Partial<LoopstationSettings>
  const tonic = typeof raw.tonic === "string" && NOTE_NAMES.includes(raw.tonic as (typeof NOTE_NAMES)[number])
    ? raw.tonic
    : DEFAULT_SETTINGS.tonic
  const scaleMode = raw.scaleMode === "minor" ? "minor" : "major"
  const metronomeEnabled = typeof raw.metronomeEnabled === "boolean" ? raw.metronomeEnabled : true
  const keymap = cloneKeymap(DEFAULT_KEYMAP)

  if (raw.keymap?.drums) {
    keymap.drums.kick = normalizeSingleKey(raw.keymap.drums.kick || "") || DEFAULT_KEYMAP.drums.kick
    keymap.drums.snare = normalizeSingleKey(raw.keymap.drums.snare || "") || DEFAULT_KEYMAP.drums.snare
  }

  if (Array.isArray(raw.keymap?.rightHand)) {
    keymap.rightHand = DEFAULT_KEYMAP.rightHand.map((fallback, index) => {
      const current = raw.keymap?.rightHand[index]
      return {
        key: normalizeSingleKey(current?.key || "") || fallback.key,
        step: typeof current?.step === "number" ? current.step : fallback.step,
      }
    })
  }

  if (Array.isArray(raw.keymap?.chords)) {
    keymap.chords = DEFAULT_KEYMAP.chords.map((fallback, index) => {
      const current = raw.keymap?.chords[index]
      const fallbackChord = fallback.chord || getChordName(tonic, scaleMode, fallback.degree ?? ((index % 7) + 1))
      const resolvedChord =
        typeof (current as { chord?: unknown } | undefined)?.chord === "string"
          ? ((current as { chord: string }).chord.trim() || fallbackChord)
          : typeof (current as { degree?: unknown } | undefined)?.degree === "number"
            ? getChordName(tonic, scaleMode, Number((current as { degree: number }).degree))
            : fallbackChord

      return {
        key: normalizeSingleKey(current?.key || "") || fallback.key,
        chord: resolvedChord,
        degree: typeof current?.degree === "number" ? current.degree : fallback.degree,
      }
    })
  }

  if (Array.isArray(raw.keymap?.bass)) {
    keymap.bass = DEFAULT_KEYMAP.bass.map((fallback, index) => {
      const current = raw.keymap?.bass[index]
      return {
        key: normalizeSingleKey(current?.key || "") || fallback.key,
        degree: typeof current?.degree === "number" ? current.degree : fallback.degree,
      }
    })
  }

  return { tonic, scaleMode, metronomeEnabled, keymap }
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true
  return target.isContentEditable
}

function normalizeKeyboardEventKey(raw: string): string {
  if (raw === " ") return "space"
  if (raw === "Backspace") return "backspace"
  if (raw.length === 1) return raw.toLowerCase()
  return raw.toLowerCase()
}

function formatMs(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "--"
  return `${(ms / 1000).toFixed(2)}s`
}

function isTrackId(value: number): value is TrackId {
  return value === 1 || value === 2 || value === 3 || value === 4 || value === 5
}

function getTrackIdByControlKey(key: string): TrackId | null {
  const found = TRACK_KEYS.find((item) => item.key === key)
  return found ? found.id : null
}

function parseChordSymbol(symbol: string): { rootSemitone: number; intervals: number[] } {
  const normalized = symbol.trim()
  const match = normalized.match(/^([A-Ga-g])([#b]?)(.*)$/)
  if (!match) {
    return { rootSemitone: 0, intervals: [0, 4, 7] }
  }

  const root = `${match[1].toUpperCase()}${match[2] || ""}`
  const suffix = (match[3] || "").trim().toLowerCase()

  const rootMap: Record<string, number> = {
    C: 0, "C#": 1, Db: 1,
    D: 2, "D#": 3, Eb: 3,
    E: 4,
    F: 5, "F#": 6, Gb: 6,
    G: 7, "G#": 8, Ab: 8,
    A: 9, "A#": 10, Bb: 10,
    B: 11,
  }

  const qualityIntervals: Record<string, number[]> = {
    "": [0, 4, 7],
    m: [0, 3, 7],
    min: [0, 3, 7],
    "7": [0, 4, 7, 10],
    maj7: [0, 4, 7, 11],
    m7: [0, 3, 7, 10],
    min7: [0, 3, 7, 10],
    sus4: [0, 5, 7],
    sus: [0, 5, 7],
    sus2: [0, 2, 7],
    dim: [0, 3, 6],
    m7b5: [0, 3, 6, 10],
    dim7: [0, 3, 6, 9],
    "6": [0, 4, 7, 9],
    m6: [0, 3, 7, 9],
    add9: [0, 4, 7, 14],
  }

  return {
    rootSemitone: rootMap[root] ?? 0,
    intervals: qualityIntervals[suffix] ?? [0, 4, 7],
  }
}

function getNearestSampleMidi(targetMidi: number, available: number[]): number | null {
  if (available.length === 0) return null
  let nearest = available[0]
  let minDistance = Math.abs(targetMidi - nearest)
  for (let i = 1; i < available.length; i += 1) {
    const distance = Math.abs(targetMidi - available[i])
    if (distance < minDistance) {
      minDistance = distance
      nearest = available[i]
    }
  }
  return nearest
}

function collectKeyValidation(keymap: LoopKeymap): {
  duplicateKeys: string[]
  emptyCount: number
  reservedTrackKeys: string[]
} {
  const allKeys: string[] = [
    keymap.drums.kick,
    keymap.drums.snare,
    ...keymap.rightHand.map((item) => item.key),
    ...keymap.chords.map((item) => item.key),
    ...keymap.bass.map((item) => item.key),
  ]

  const counts = new Map<string, number>()
  let emptyCount = 0
  const reservedTrackKeys: string[] = []

  allKeys.forEach((key) => {
    if (!key) {
      emptyCount += 1
      return
    }
    if (TRACK_KEY_SET.has(key)) {
      reservedTrackKeys.push(key)
    }
    counts.set(key, (counts.get(key) || 0) + 1)
  })

  const duplicateKeys = Array.from(counts.entries())
    .filter(([, count]) => count > 1)
    .map(([key]) => key)
    .sort()

  const dedupReserved = Array.from(new Set(reservedTrackKeys)).sort()
  return { duplicateKeys, emptyCount, reservedTrackKeys: dedupReserved }
}

export default function LoopstationPage() {
  const [settings, setSettings] = useState<LoopstationSettings>(() => ({
    ...DEFAULT_SETTINGS,
    keymap: cloneKeymap(DEFAULT_SETTINGS.keymap),
  }))
  const [draftKeymap, setDraftKeymap] = useState<LoopKeymap>(() => cloneKeymap(DEFAULT_KEYMAP))

  const [tracks, setTracks] = useState<TrackState[]>(() => createInitialTracks())
  const [trackVolumes, setTrackVolumes] = useState<TrackVolumeMap>(() => createDefaultTrackVolumes())
  const [instrumentVolumes, setInstrumentVolumes] = useState<InstrumentVolumeState>(() => createDefaultInstrumentVolumes())
  const [sustainSettings, setSustainSettings] = useState<SustainState>(() => createDefaultSustainSettings())
  const [loopLengthMs, setLoopLengthMs] = useState<number | null>(null)
  const [transportRunning, setTransportRunning] = useState(false)
  const [loopProgress, setLoopProgress] = useState(0)
  const [currentBeat, setCurrentBeat] = useState(0)
  const [currentLoopPosMs, setCurrentLoopPosMs] = useState(0)
  const [recordingElapsedMs, setRecordingElapsedMs] = useState(0)
  const [statusText, setStatusText] = useState("按 6-0 选择轨道录制。首圈可录鼓/琴/和弦/贝斯。短按开/停，长按重录。")

  const tracksRef = useRef<TrackState[]>(tracks)
  const trackVolumesRef = useRef<TrackVolumeMap>(trackVolumes)
  const instrumentVolumesRef = useRef<InstrumentVolumeState>(instrumentVolumes)
  const sustainSettingsRef = useRef<SustainState>(sustainSettings)
  const loopLengthRef = useRef<number | null>(loopLengthMs)
  const transportRunningRef = useRef<boolean>(transportRunning)

  const loopStartTimeRef = useRef<number | null>(null)
  const pausedLoopPosRef = useRef(0)
  const lastLoopPosRef = useRef(0)
  const lastMetronomeBeatRef = useRef<number | null>(null)
  const playbackRafRef = useRef<number | null>(null)
  const recordingRafRef = useRef<number | null>(null)

  const recordingSessionRef = useRef<RecordingSession | null>(null)
  const trackKeyDownAtRef = useRef<Record<string, number>>({})
  const heldPerformanceKeysRef = useRef<Set<string>>(new Set())

  const eventActionRef = useRef<Record<string, RuntimeAction>>({})

  const audioContextRef = useRef<AudioContext | null>(null)
  const masterBusGainRef = useRef<GainNode | null>(null)
  const masterLimiterRef = useRef<DynamicsCompressorNode | null>(null)
  const kickSampleRef = useRef<HTMLAudioElement | null>(null)
  const snareSampleRef = useRef<HTMLAudioElement | null>(null)
  const activeVoicesRef = useRef<Map<string, ActiveVoice>>(new Map())
  const pianoBuffersRef = useRef<Map<number, AudioBuffer>>(new Map())
  const pianoLoadingRef = useRef(false)
  const bassBuffersRef = useRef<Map<number, AudioBuffer>>(new Map())
  const bassLoadingRef = useRef(false)
  const [pianoReady, setPianoReady] = useState(false)
  const [bassReady, setBassReady] = useState(false)

  useEffect(() => {
    tracksRef.current = tracks
  }, [tracks])

  useEffect(() => {
    trackVolumesRef.current = trackVolumes
  }, [trackVolumes])

  useEffect(() => {
    instrumentVolumesRef.current = instrumentVolumes
  }, [instrumentVolumes])

  useEffect(() => {
    sustainSettingsRef.current = sustainSettings
  }, [sustainSettings])

  useEffect(() => {
    loopLengthRef.current = loopLengthMs
  }, [loopLengthMs])

  useEffect(() => {
    transportRunningRef.current = transportRunning
  }, [transportRunning])

  useEffect(() => {
    if (typeof window === "undefined") return
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY)
      if (!raw) return
      const parsed = JSON.parse(raw)
      const sanitized = sanitizeLoadedSettings(parsed)
      setSettings(sanitized)
      setDraftKeymap(cloneKeymap(sanitized.keymap))
    } catch (error) {
      console.warn("加载 loopstation 设置失败:", error)
    }
  }, [])

  useEffect(() => {
    if (typeof window === "undefined") return
    try {
      const raw = window.localStorage.getItem(TRACK_VOLUME_STORAGE_KEY)
      if (!raw) return
      const parsed = JSON.parse(raw) as Partial<Record<string, number>>
      setTrackVolumes({
        1: typeof parsed["1"] === "number" ? Math.max(0, Math.min(1, parsed["1"])) : 1,
        2: typeof parsed["2"] === "number" ? Math.max(0, Math.min(1, parsed["2"])) : 1,
        3: typeof parsed["3"] === "number" ? Math.max(0, Math.min(1, parsed["3"])) : 1,
        4: typeof parsed["4"] === "number" ? Math.max(0, Math.min(1, parsed["4"])) : 1,
        5: typeof parsed["5"] === "number" ? Math.max(0, Math.min(1, parsed["5"])) : 1,
      })
    } catch (error) {
      console.warn("加载音轨音量失败:", error)
    }
  }, [])

  useEffect(() => {
    if (typeof window === "undefined") return
    try {
      const raw = window.localStorage.getItem(INSTRUMENT_VOLUME_STORAGE_KEY)
      if (!raw) return
      const parsed = JSON.parse(raw) as Partial<Record<"drum" | "piano", number>>
      setInstrumentVolumes({
        drum: typeof parsed.drum === "number" ? Math.max(0, Math.min(2, parsed.drum)) : 1,
        piano: typeof parsed.piano === "number" ? Math.max(0, Math.min(4, parsed.piano)) : 1.8,
      })
    } catch (error) {
      console.warn("加载乐器音量失败:", error)
    }
  }, [])

  useEffect(() => {
    if (typeof window === "undefined") return
    try {
      const raw = window.localStorage.getItem(SUSTAIN_STORAGE_KEY)
      if (!raw) return
      const parsed = JSON.parse(raw) as Partial<Record<"pianoLoopMs" | "chordLoopMs", number>>
      setSustainSettings({
        pianoLoopMs: typeof parsed.pianoLoopMs === "number" ? Math.max(120, Math.min(1800, parsed.pianoLoopMs)) : 520,
        chordLoopMs: typeof parsed.chordLoopMs === "number" ? Math.max(120, Math.min(2200, parsed.chordLoopMs)) : 620,
      })
    } catch (error) {
      console.warn("加载延音设置失败:", error)
    }
  }, [])

  useEffect(() => {
    if (typeof window === "undefined") return
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
    } catch (error) {
      console.warn("保存 loopstation 设置失败:", error)
    }
  }, [settings])

  useEffect(() => {
    if (typeof window === "undefined") return
    try {
      window.localStorage.setItem(TRACK_VOLUME_STORAGE_KEY, JSON.stringify(trackVolumes))
    } catch (error) {
      console.warn("保存音轨音量失败:", error)
    }
  }, [trackVolumes])

  useEffect(() => {
    if (typeof window === "undefined") return
    try {
      window.localStorage.setItem(INSTRUMENT_VOLUME_STORAGE_KEY, JSON.stringify(instrumentVolumes))
    } catch (error) {
      console.warn("保存乐器音量失败:", error)
    }
  }, [instrumentVolumes])

  useEffect(() => {
    if (typeof window === "undefined") return
    try {
      window.localStorage.setItem(SUSTAIN_STORAGE_KEY, JSON.stringify(sustainSettings))
    } catch (error) {
      console.warn("保存延音设置失败:", error)
    }
  }, [sustainSettings])

  useEffect(() => {
    const kick = new Audio("/audio/KickBass.wav")
    const snare = new Audio("/audio/Snare.wav")
    kick.preload = "auto"
    snare.preload = "auto"
    kickSampleRef.current = kick
    snareSampleRef.current = snare
  }, [])

  const loadPianoSamples = useCallback(async (ctx: AudioContext) => {
    if (pianoLoadingRef.current || pianoBuffersRef.current.size === PIANO_SAMPLE_MIDI_NOTES.length) {
      return
    }
    pianoLoadingRef.current = true

    try {
      const loaded = new Map<number, AudioBuffer>()
      for (const midi of PIANO_SAMPLE_MIDI_NOTES) {
        const url = PIANO_SAMPLE_FILE_MAP[midi]
        const response = await fetch(url)
        if (!response.ok) {
          throw new Error(`failed to fetch ${url}: ${response.status}`)
        }
        const arrayBuffer = await response.arrayBuffer()
        const audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0))
        loaded.set(midi, audioBuffer)
      }

      pianoBuffersRef.current = loaded
      setPianoReady(true)
      setStatusText((prev) => prev.includes("钢琴采样已就绪") ? prev : `${prev}（钢琴采样已就绪）`)
    } catch (error) {
      console.warn("加载钢琴采样失败，将回退到合成音色:", error)
    } finally {
      pianoLoadingRef.current = false
    }
  }, [])

  const loadBassSamples = useCallback(async (ctx: AudioContext) => {
    if (bassLoadingRef.current || bassBuffersRef.current.size === BASS_SAMPLE_MIDI_NOTES.length) {
      return
    }
    bassLoadingRef.current = true

    try {
      const loaded = new Map<number, AudioBuffer>()
      for (const midi of BASS_SAMPLE_MIDI_NOTES) {
        const url = BASS_SAMPLE_FILE_MAP[midi]
        const response = await fetch(url)
        if (!response.ok) {
          throw new Error(`failed to fetch ${url}: ${response.status}`)
        }
        const arrayBuffer = await response.arrayBuffer()
        const audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0))
        loaded.set(midi, audioBuffer)
      }

      bassBuffersRef.current = loaded
      setBassReady(true)
      setStatusText((prev) => prev.includes("贝斯采样已就绪") ? prev : `${prev}（贝斯采样已就绪）`)
    } catch (error) {
      console.warn("加载贝斯采样失败，将回退到钢琴/合成:", error)
    } finally {
      bassLoadingRef.current = false
    }
  }, [])

  const ensureAudioContext = useCallback(async (): Promise<AudioContext | null> => {
    if (typeof window === "undefined") return null
    try {
      if (!audioContextRef.current) {
        audioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)({
          latencyHint: "interactive",
        })
      }
      if (!masterBusGainRef.current || !masterLimiterRef.current) {
        const gain = audioContextRef.current.createGain()
        gain.gain.value = 0.9
        const limiter = audioContextRef.current.createDynamicsCompressor()
        limiter.threshold.value = -6
        limiter.knee.value = 6
        limiter.ratio.value = 20
        limiter.attack.value = 0.002
        limiter.release.value = 0.08
        gain.connect(limiter)
        limiter.connect(audioContextRef.current.destination)
        masterBusGainRef.current = gain
        masterLimiterRef.current = limiter
      }
      if (audioContextRef.current.state === "suspended") {
        await audioContextRef.current.resume()
      }
      void loadPianoSamples(audioContextRef.current)
      void loadBassSamples(audioContextRef.current)
      return audioContextRef.current
    } catch (error) {
      console.warn("初始化音频上下文失败:", error)
      return null
    }
  }, [loadBassSamples, loadPianoSamples])

  const playDrumSample = useCallback((drum: "kick" | "snare", velocity = 1) => {
    const template = drum === "kick" ? kickSampleRef.current : snareSampleRef.current
    if (!template) return
    const sample = template.cloneNode(true) as HTMLAudioElement
    const drumVolume = instrumentVolumesRef.current.drum ?? 1
    sample.volume = Math.min(1, Math.max(0.02, 0.8 * velocity * drumVolume))
    void sample.play().catch(() => {})
  }, [])

  const releaseVoice = useCallback((voiceId: string, releaseMs = 820) => {
    const voice = activeVoicesRef.current.get(voiceId)
    if (!voice) return

    if (voice.releaseTimeoutId !== undefined) {
      window.clearTimeout(voice.releaseTimeoutId)
    }

    const now = voice.ctx.currentTime
    const releaseSec = Math.max(0.04, releaseMs / 1000)

    voice.masterGain.gain.cancelScheduledValues(now)
    voice.masterGain.gain.setValueAtTime(Math.max(voice.masterGain.gain.value, 0.0001), now)
    voice.masterGain.gain.exponentialRampToValueAtTime(0.0001, now + releaseSec)

    voice.stopNodes.forEach((node) => {
      try {
        node.stop(now + releaseSec + 0.08)
      } catch {
        // ignore repeated stop errors
      }
    })

    activeVoicesRef.current.delete(voiceId)
  }, [])

  const releaseAllVoices = useCallback((releaseMs = 120) => {
    Array.from(activeVoicesRef.current.keys()).forEach((voiceId) => {
      releaseVoice(voiceId, releaseMs)
    })
  }, [releaseVoice])

  const startPianoVoice = useCallback(
    async (
      voiceId: string,
      midiNotes: number[],
      options?: { velocity?: number; autoReleaseMs?: number; bassColor?: boolean; chordColor?: boolean }
    ) => {
      const ctx = await ensureAudioContext()
      if (!ctx || midiNotes.length === 0) return

      releaseVoice(voiceId, 50)

      const now = ctx.currentTime
      const velocity = Math.max(0.05, options?.velocity ?? 1)
      const peak = Math.min(1.6, 0.22 + velocity * 0.5)
      const sustain = peak * (options?.bassColor ? 0.72 : 0.62)
      const perNoteLevel = (options?.chordColor ? 0.8 : 0.95) / Math.sqrt(midiNotes.length)

      const filter = ctx.createBiquadFilter()
      filter.type = "lowpass"
      filter.Q.value = options?.chordColor ? 0.9 : 1.15
      filter.frequency.setValueAtTime(options?.bassColor ? 1300 : 3400, now)
      filter.frequency.exponentialRampToValueAtTime(options?.bassColor ? 760 : 1700, now + 0.55)

      const masterGain = ctx.createGain()
      masterGain.gain.setValueAtTime(0.0001, now)
      masterGain.gain.linearRampToValueAtTime(peak, now + 0.012)
      masterGain.gain.exponentialRampToValueAtTime(sustain, now + 0.28)

      const comp = ctx.createDynamicsCompressor()
      comp.threshold.value = -10
      comp.knee.value = 10
      comp.ratio.value = 1.6
      comp.attack.value = 0.003
      comp.release.value = 0.2

      filter.connect(masterGain)
      masterGain.connect(comp)
      comp.connect(masterBusGainRef.current || ctx.destination)

      const stopNodes: Array<AudioBufferSourceNode | OscillatorNode> = []
      const availableSampleMidis = Array.from(pianoBuffersRef.current.keys())
      const canUseSamples = availableSampleMidis.length > 0

      midiNotes.forEach((midi) => {
        if (canUseSamples) {
          const nearestSampleMidi = getNearestSampleMidi(midi, availableSampleMidis)
          const sampleBuffer = nearestSampleMidi !== null ? pianoBuffersRef.current.get(nearestSampleMidi) : undefined

          if (sampleBuffer) {
            const source = ctx.createBufferSource()
            const noteGain = ctx.createGain()
            const sampleMidiForRate = nearestSampleMidi ?? midi
            source.buffer = sampleBuffer
            source.playbackRate.value = Math.pow(2, (midi - sampleMidiForRate) / 12)

            noteGain.gain.setValueAtTime(0.0001, now)
            noteGain.gain.linearRampToValueAtTime(perNoteLevel, now + 0.01)
            noteGain.gain.exponentialRampToValueAtTime(perNoteLevel * 0.7, now + 0.26)

            source.connect(noteGain)
            noteGain.connect(filter)
            source.start(now)
            stopNodes.push(source)
            return
          }
        }

        // 合成兜底（采样不可用时）
        const frequency = midiToFrequency(midi)
        const partials: Array<{ type: OscillatorType; detune: number; gain: number }> = [
          { type: "triangle", detune: 0, gain: 0.48 },
          { type: "sine", detune: 1.7, gain: 0.28 },
          { type: "sine", detune: -1.7, gain: 0.22 },
          { type: "square", detune: 0, gain: 0.07 },
        ]

        partials.forEach((partial) => {
          const osc = ctx.createOscillator()
          const gain = ctx.createGain()
          osc.type = partial.type
          osc.frequency.value = frequency
          osc.detune.value = partial.detune

          gain.gain.setValueAtTime(0.0001, now)
          gain.gain.linearRampToValueAtTime(perNoteLevel * partial.gain, now + 0.008)
          gain.gain.exponentialRampToValueAtTime(perNoteLevel * partial.gain * 0.42, now + 0.26)

          osc.connect(gain)
          gain.connect(filter)
          osc.start(now)
          stopNodes.push(osc)
        })
      })

      const voice: ActiveVoice = { ctx, masterGain, stopNodes }
      activeVoicesRef.current.set(voiceId, voice)

      if (options?.autoReleaseMs !== undefined) {
        voice.releaseTimeoutId = window.setTimeout(() => {
          const releaseMs = options?.bassColor
            ? LOOP_BASS_RELEASE_MS
            : options?.chordColor
              ? LOOP_CHORD_RELEASE_MS
              : LOOP_PIANO_RELEASE_MS
          releaseVoice(voiceId, releaseMs)
        }, options.autoReleaseMs)
      }
    },
    [ensureAudioContext, releaseVoice]
  )

  const startBassVoice = useCallback(
    async (
      voiceId: string,
      midiNotes: number[],
      options?: { velocity?: number; autoReleaseMs?: number }
    ) => {
      const ctx = await ensureAudioContext()
      if (!ctx || midiNotes.length === 0) return

      releaseVoice(voiceId, 40)

      const now = ctx.currentTime
      const velocity = options?.velocity ?? 1
      const peak = Math.min(0.65, 0.3 + velocity * 0.22)
      const sustain = peak * 0.7

      const filter = ctx.createBiquadFilter()
      filter.type = "lowpass"
      filter.Q.value = 1.0
      filter.frequency.setValueAtTime(1200, now)
      filter.frequency.exponentialRampToValueAtTime(520, now + 0.45)

      const masterGain = ctx.createGain()
      masterGain.gain.setValueAtTime(0.0001, now)
      masterGain.gain.linearRampToValueAtTime(peak, now + 0.01)
      masterGain.gain.exponentialRampToValueAtTime(sustain, now + 0.2)

      const comp = ctx.createDynamicsCompressor()
      comp.threshold.value = -20
      comp.knee.value = 26
      comp.ratio.value = 2.8
      comp.attack.value = 0.003
      comp.release.value = 0.18

      filter.connect(masterGain)
      masterGain.connect(comp)
      comp.connect(masterBusGainRef.current || ctx.destination)

      const stopNodes: Array<AudioBufferSourceNode | OscillatorNode> = []
      const availableSampleMidis = Array.from(bassBuffersRef.current.keys())
      const canUseBassSamples = availableSampleMidis.length > 0
      const perNoteLevel = 1 / Math.sqrt(midiNotes.length)

      if (!canUseBassSamples) {
        void startPianoVoice(voiceId, midiNotes, {
          velocity,
          bassColor: true,
          autoReleaseMs: options?.autoReleaseMs ?? 900,
        })
        return
      }

      midiNotes.forEach((midi) => {
        const nearestSampleMidi = getNearestSampleMidi(midi, availableSampleMidis)
        const sampleBuffer = nearestSampleMidi !== null ? bassBuffersRef.current.get(nearestSampleMidi) : undefined
        if (!sampleBuffer || nearestSampleMidi === null) return

        const source = ctx.createBufferSource()
        const noteGain = ctx.createGain()
        source.buffer = sampleBuffer
        source.playbackRate.value = Math.pow(2, (midi - nearestSampleMidi) / 12)

        noteGain.gain.setValueAtTime(0.0001, now)
        noteGain.gain.linearRampToValueAtTime(perNoteLevel, now + 0.008)
        noteGain.gain.exponentialRampToValueAtTime(perNoteLevel * 0.75, now + 0.24)

        source.connect(noteGain)
        noteGain.connect(filter)
        source.start(now)
        stopNodes.push(source)
      })

      if (stopNodes.length === 0) return

      const voice: ActiveVoice = { ctx, masterGain, stopNodes }
      activeVoicesRef.current.set(voiceId, voice)

      if (options?.autoReleaseMs !== undefined) {
        voice.releaseTimeoutId = window.setTimeout(() => {
          releaseVoice(voiceId, LOOP_BASS_RELEASE_MS)
        }, options.autoReleaseMs)
      }
    },
    [ensureAudioContext, releaseVoice, startPianoVoice]
  )

  const playMetronomeClick = useCallback(
    async (accent: boolean) => {
      const ctx = await ensureAudioContext()
      if (!ctx) return

      const now = ctx.currentTime
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = "square"
      osc.frequency.value = accent ? 1200 : 900

      gain.gain.setValueAtTime(0.0001, now)
      gain.gain.linearRampToValueAtTime(accent ? 0.16 : 0.1, now + 0.002)
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.05)

      osc.connect(gain)
      gain.connect(masterBusGainRef.current || ctx.destination)
      osc.start(now)
      osc.stop(now + 0.06)
    },
    [ensureAudioContext]
  )

  const playActionImmediate = useCallback(
    (
      action: RuntimeAction,
      velocity = 1,
      source: "live" | "loop" = "live",
      loopVoiceTag?: string
    ) => {
      if (action.lane === "drum") {
        playDrumSample(action.drum, velocity)
        return
      }

      const pianoBusVolume = instrumentVolumesRef.current.piano ?? 1
      const pianoLoopMs = sustainSettingsRef.current.pianoLoopMs
      const chordLoopMs = sustainSettingsRef.current.chordLoopMs

      if (action.lane === "piano") {
        const midi = getMidiFromScaleStep(settings.tonic, settings.scaleMode, action.step, 4)
        const voiceId = source === "live"
          ? `live:${action.key}`
          : `loop:${loopVoiceTag || action.key}`

        void startPianoVoice(voiceId, [midi], {
          velocity: velocity * 1.45 * pianoBusVolume,
          autoReleaseMs: source === "live" ? undefined : pianoLoopMs,
        })
        return
      }

      if (action.lane === "bass") {
        const midi = getMidiFromScaleStep(settings.tonic, settings.scaleMode, action.degree, 2)
        const voiceId = source === "live"
          ? "live:bass"
          : `loop:${loopVoiceTag || "bass"}`

        void startBassVoice(voiceId, [midi, midi + 12], {
          velocity: (velocity + 0.1) * pianoBusVolume,
          autoReleaseMs: source === "live" ? undefined : Math.max(180, Math.floor(pianoLoopMs * 0.8)),
        })
        return
      }

      const parsedChord = parseChordSymbol(action.chord)
      // 和弦下移一个八度，减少高频刺耳和“错音感”
      const rootMidi = 48 + parsedChord.rootSemitone
      const midiNotes = parsedChord.intervals.map((semitone) => rootMidi + semitone)
      const voiceId = source === "live"
        ? "live:chord"
        : `loop:${loopVoiceTag || "chord"}`

      void startPianoVoice(voiceId, midiNotes, {
        velocity: (velocity + 0.12) * pianoBusVolume,
        chordColor: true,
        autoReleaseMs: source === "live" ? undefined : chordLoopMs,
      })
    },
    [playDrumSample, settings.scaleMode, settings.tonic, startBassVoice, startPianoVoice]
  )

  const keyActionMap = useMemo(() => {
    const map = new Map<string, RuntimeAction>()
    const keymap = settings.keymap

    map.set(keymap.drums.kick, { lane: "drum", key: keymap.drums.kick, drum: "kick" })
    map.set(keymap.drums.snare, { lane: "drum", key: keymap.drums.snare, drum: "snare" })

    keymap.rightHand.forEach((binding) => {
      map.set(binding.key, { lane: "piano", key: binding.key, step: binding.step })
    })
    keymap.chords.forEach((binding) => {
      map.set(binding.key, { lane: "chord", key: binding.key, chord: binding.chord })
    })
    keymap.bass.forEach((binding) => {
      map.set(binding.key, { lane: "bass", key: binding.key, degree: binding.degree })
    })

    return map
  }, [settings.keymap])

  const setTrackStatus = useCallback((trackId: TrackId, status: TrackStatus) => {
    setTracks((prev) => prev.map((track) => (
      track.id === trackId ? { ...track, status } : track
    )))
  }, [])

  const getCurrentLoopPos = useCallback((nowMs: number, lengthMs: number): number => {
    const startMs = loopStartTimeRef.current
    if (startMs === null) return pausedLoopPosRef.current
    let pos = (nowMs - startMs) % lengthMs
    if (pos < 0) pos += lengthMs
    return pos
  }, [])

  const appendEventToTrack = useCallback((trackId: TrackId, action: RuntimeAction, key: string, timeInLoopMs: number) => {
    const duplicateWindowMs = action.lane === "chord" ? 140 : 90
    const currentTrack = tracksRef.current.find((track) => track.id === trackId)
    const recentDuplicate = currentTrack?.events
      .slice()
      .reverse()
      .find((event) => event.lane === action.lane && event.key === key && Math.abs(event.timeInLoopMs - timeInLoopMs) <= duplicateWindowMs)

    if (recentDuplicate) {
      eventActionRef.current[recentDuplicate.id] = action
      setTracks((prev) => prev.map((track) => {
        if (track.id !== trackId) return track
        return {
          ...track,
          events: track.events.map((event) => (
            event.id === recentDuplicate.id ? { ...event, timeInLoopMs, velocity: 1 } : event
          )),
        }
      }))
      return
    }

    const id = `${Date.now()}-${Math.random().toString(16).slice(2)}`
    const event: LoopEvent = {
      id,
      trackId,
      lane: action.lane,
      key,
      timeInLoopMs,
      velocity: 1,
    }
    eventActionRef.current[id] = action

    setTracks((prev) => prev.map((track) => (
      track.id === trackId ? { ...track, events: [...track.events, event] } : track
    )))
  }, [])

  const stopCurrentRecording = useCallback((explicitTrackId?: TrackId) => {
    const session = recordingSessionRef.current
    if (!session) return
    if (explicitTrackId && explicitTrackId !== session.trackId) return

    const now = performance.now()
    const activeTrackId = session.trackId

    if (session.firstLoop) {
      const length = Math.max(400, now - session.startedAtMs)
      setLoopLengthMs(length)
      loopStartTimeRef.current = now
      pausedLoopPosRef.current = 0
      lastLoopPosRef.current = 0
      lastMetronomeBeatRef.current = null
      setCurrentLoopPosMs(0)
      setLoopProgress(0)
      setTransportRunning(true)
      setStatusText(`首圈锁定 ${length.toFixed(0)}ms，循环开始`)
    } else {
      setStatusText(`轨 ${activeTrackId} 停止录制（短按可再开录）`)
    }

    setTracks((prev) => prev.map((track) => {
      if (track.id !== activeTrackId) return track
      const nextStatus: TrackStatus = track.events.length > 0 ? "playing" : "idle"
      return { ...track, status: nextStatus }
    }))
    recordingSessionRef.current = null
    setRecordingElapsedMs(0)
  }, [])

  const startTrackRecording = useCallback((trackId: TrackId) => {
    void ensureAudioContext()

    const currentSession = recordingSessionRef.current
    if (currentSession && currentSession.trackId !== trackId) {
      stopCurrentRecording(currentSession.trackId)
    }

    const now = performance.now()
    const currentLength = loopLengthRef.current

    if (currentLength === null) {
      recordingSessionRef.current = {
        trackId,
        startedAtMs: now,
        firstLoop: true,
      }
      loopStartTimeRef.current = null
      pausedLoopPosRef.current = 0
      lastLoopPosRef.current = 0
      setTransportRunning(false)
      setRecordingElapsedMs(0)
      setTrackStatus(trackId, "recording")
      setStatusText(`轨 ${trackId} 首圈录制中（鼓/琴/和弦/贝斯都可录，短按停止并锁定 loop）`)
      return
    }

    if (!transportRunningRef.current) {
      loopStartTimeRef.current = now - pausedLoopPosRef.current
      lastLoopPosRef.current = pausedLoopPosRef.current
      setTransportRunning(true)
    }

    recordingSessionRef.current = {
      trackId,
      startedAtMs: now,
      firstLoop: false,
    }
    setTrackStatus(trackId, "recording")
    setStatusText(`轨 ${trackId} 叠录中（短按停止，长按清空重录）`)
  }, [ensureAudioContext, setTrackStatus, stopCurrentRecording])

  const toggleTrackRecording = useCallback((trackId: TrackId) => {
    const currentSession = recordingSessionRef.current
    if (currentSession?.trackId === trackId) {
      stopCurrentRecording(trackId)
      return
    }
    startTrackRecording(trackId)
  }, [startTrackRecording, stopCurrentRecording])

  const rerecordTrack = useCallback((trackId: TrackId) => {
    const currentSession = recordingSessionRef.current
    if (currentSession) {
      recordingSessionRef.current = null
      const previousTrack = currentSession.trackId
      const previousEvents = tracksRef.current.find((track) => track.id === previousTrack)?.events.length ?? 0
      setTrackStatus(previousTrack, previousEvents > 0 ? "playing" : "idle")
    }

    setTracks((prev) => prev.map((track) => {
      if (track.id !== trackId) return track
      track.events.forEach((event) => {
        delete eventActionRef.current[event.id]
      })
      return { ...track, events: [], status: "idle" }
    }))

    setStatusText(`轨 ${trackId} 已清空，开始重录`)
    startTrackRecording(trackId)
  }, [setTrackStatus, startTrackRecording])

  const toggleTransport = useCallback(() => {
    const length = loopLengthRef.current
    if (!length) return

    const now = performance.now()
    if (transportRunningRef.current) {
      const pos = getCurrentLoopPos(now, length)
      pausedLoopPosRef.current = pos
      lastLoopPosRef.current = pos
      setCurrentLoopPosMs(pos)
      setLoopProgress(pos / length)
      setTransportRunning(false)
      setStatusText("传输暂停（空格继续）")
      return
    }

    loopStartTimeRef.current = now - pausedLoopPosRef.current
    lastLoopPosRef.current = pausedLoopPosRef.current
    lastMetronomeBeatRef.current = null
    setTransportRunning(true)
    setStatusText("传输继续")
  }, [getCurrentLoopPos])

  const clearAllLoops = useCallback(() => {
    recordingSessionRef.current = null
    releaseAllVoices(80)
    setTracks(createInitialTracks())
    eventActionRef.current = {}
    setLoopLengthMs(null)
    loopStartTimeRef.current = null
    pausedLoopPosRef.current = 0
    lastLoopPosRef.current = 0
    lastMetronomeBeatRef.current = null
    setTransportRunning(false)
    setLoopProgress(0)
    setCurrentLoopPosMs(0)
    setRecordingElapsedMs(0)
    setStatusText("已清空全部轨道。按 6-0 开始录制。")
  }, [releaseAllVoices])

  const releaseLiveKey = useCallback((key: string, action?: RuntimeAction) => {
    if (action?.lane === "chord") {
      releaseVoice("live:chord", LIVE_CHORD_RELEASE_MS)
      return
    }
    if (action?.lane === "bass") {
      releaseVoice("live:bass", LIVE_BASS_RELEASE_MS)
      return
    }
    releaseVoice(`live:${key}`, LIVE_PIANO_RELEASE_MS)
  }, [releaseVoice])

  const handlePerformanceKey = useCallback((key: string) => {
    const action = keyActionMap.get(key)
    if (!action) return

    playActionImmediate(action, 1, "live")

    const session = recordingSessionRef.current
    if (!session) return

    const now = performance.now()
    if (session.firstLoop) {
      if (session.trackId) {
        const timeInLoopMs = Math.max(0, now - session.startedAtMs)
        appendEventToTrack(session.trackId, action, key, timeInLoopMs)
      }
      return
    }

    const currentLength = loopLengthRef.current
    if (!currentLength) return
    const timeInLoopMs = getCurrentLoopPos(now, currentLength)
    appendEventToTrack(session.trackId, action, key, timeInLoopMs)
  }, [appendEventToTrack, getCurrentLoopPos, keyActionMap, playActionImmediate])

  useEffect(() => {
    heldPerformanceKeysRef.current.clear()

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat) return
      if (event.metaKey || event.ctrlKey || event.altKey) return
      if (isEditableTarget(event.target)) return

      const key = normalizeKeyboardEventKey(event.key)

      if (TRACK_KEY_SET.has(key)) {
        event.preventDefault()
        trackKeyDownAtRef.current[key] = performance.now()
        return
      }

      if (key === "backspace") {
        event.preventDefault()
        clearAllLoops()
        return
      }

      if (key === "space") {
        event.preventDefault()
        toggleTransport()
        return
      }

      if (key.length !== 1) return
      if (!keyActionMap.has(key)) return
      if (heldPerformanceKeysRef.current.has(key)) return
      heldPerformanceKeysRef.current.add(key)
      handlePerformanceKey(key)
    }

    const onKeyUp = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return
      if (isEditableTarget(event.target)) return

      const key = normalizeKeyboardEventKey(event.key)
      if (TRACK_KEY_SET.has(key)) {
        event.preventDefault()

        const downAt = trackKeyDownAtRef.current[key]
        delete trackKeyDownAtRef.current[key]
        if (!downAt) return

        const duration = performance.now() - downAt
        const trackId = getTrackIdByControlKey(key)
        if (!trackId || !isTrackId(trackId)) return

        if (duration >= LONG_PRESS_MS) {
          rerecordTrack(trackId)
        } else {
          toggleTrackRecording(trackId)
        }
        return
      }

      if (key.length === 1 && keyActionMap.has(key)) {
        event.preventDefault()
        heldPerformanceKeysRef.current.delete(key)
        releaseLiveKey(key, keyActionMap.get(key))
      }
    }

    window.addEventListener("keydown", onKeyDown)
    window.addEventListener("keyup", onKeyUp)
    return () => {
      heldPerformanceKeysRef.current.clear()
      window.removeEventListener("keydown", onKeyDown)
      window.removeEventListener("keyup", onKeyUp)
    }
  }, [clearAllLoops, handlePerformanceKey, keyActionMap, releaseLiveKey, rerecordTrack, toggleTrackRecording, toggleTransport])

  useEffect(() => {
    const emergencyRelease = () => {
      heldPerformanceKeysRef.current.clear()
      trackKeyDownAtRef.current = {}
      releaseAllVoices(120)
    }

    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        emergencyRelease()
      }
    }

    window.addEventListener("blur", emergencyRelease)
    document.addEventListener("visibilitychange", onVisibilityChange)

    return () => {
      window.removeEventListener("blur", emergencyRelease)
      document.removeEventListener("visibilitychange", onVisibilityChange)
      releaseAllVoices(60)
    }
  }, [releaseAllVoices])

  useEffect(() => {
    if (!recordingSessionRef.current?.firstLoop) return

    const tick = () => {
      const session = recordingSessionRef.current
      if (!session || !session.firstLoop) return
      setRecordingElapsedMs(Math.max(0, performance.now() - session.startedAtMs))
      recordingRafRef.current = requestAnimationFrame(tick)
    }

    recordingRafRef.current = requestAnimationFrame(tick)
    return () => {
      if (recordingRafRef.current !== null) {
        cancelAnimationFrame(recordingRafRef.current)
      }
      recordingRafRef.current = null
    }
  }, [tracks])

  useEffect(() => {
    if (!transportRunning || !loopLengthMs) return

    const tick = () => {
      const now = performance.now()
      const length = loopLengthRef.current
      if (!length) return

      const loopPos = getCurrentLoopPos(now, length)
      const previousPos = lastLoopPosRef.current
      const wrapped = loopPos < previousPos

      const activeTracks = tracksRef.current.filter((track) => track.status !== "idle")
      activeTracks.forEach((track) => {
        const trackVolume = trackVolumesRef.current[track.id] ?? 1
        if (trackVolume <= 0.001) return
        track.events.forEach((event) => {
          const crossed = wrapped
            ? (event.timeInLoopMs > previousPos || event.timeInLoopMs <= loopPos)
            : (event.timeInLoopMs > previousPos && event.timeInLoopMs <= loopPos)

          if (!crossed) return
          const action = eventActionRef.current[event.id]
          if (!action) return
          const loopTag = action.lane === "chord"
            ? `${track.id}:chord`
            : action.lane === "bass"
              ? `${track.id}:bass`
              : `${track.id}:${event.id}`
          playActionImmediate(
            action,
            Math.max(0.05, event.velocity * trackVolume),
            "loop",
            loopTag
          )
        })
      })

      const beatLength = length / 4
      const beatIndex = Math.min(3, Math.max(0, Math.floor(loopPos / beatLength)))
      setCurrentBeat(beatIndex)
      setCurrentLoopPosMs(loopPos)
      setLoopProgress(loopPos / length)

      if (settings.metronomeEnabled && beatIndex !== lastMetronomeBeatRef.current) {
        void playMetronomeClick(beatIndex === 0)
      }
      lastMetronomeBeatRef.current = beatIndex
      lastLoopPosRef.current = loopPos
      playbackRafRef.current = requestAnimationFrame(tick)
    }

    playbackRafRef.current = requestAnimationFrame(tick)
    return () => {
      if (playbackRafRef.current !== null) {
        cancelAnimationFrame(playbackRafRef.current)
      }
      playbackRafRef.current = null
    }
  }, [getCurrentLoopPos, loopLengthMs, playActionImmediate, playMetronomeClick, settings.metronomeEnabled, transportRunning])

  const validation = useMemo(() => collectKeyValidation(draftKeymap), [draftKeymap])
  const hasKeymapError = validation.emptyCount > 0 || validation.duplicateKeys.length > 0 || validation.reservedTrackKeys.length > 0

  const applyDraftKeymap = useCallback(() => {
    if (hasKeymapError) return
    setSettings((prev) => ({
      ...prev,
      keymap: cloneKeymap(draftKeymap),
    }))
    setStatusText("键位已保存。")
  }, [draftKeymap, hasKeymapError])

  const resetDraftKeymap = useCallback(() => {
    setDraftKeymap(cloneKeymap(DEFAULT_KEYMAP))
  }, [])

  const updateDrumKey = useCallback((field: "kick" | "snare", value: string) => {
    const key = normalizeSingleKey(value)
    setDraftKeymap((prev) => ({
      ...prev,
      drums: { ...prev.drums, [field]: key },
    }))
  }, [])

  const updateRightHandKey = useCallback((index: number, value: string) => {
    const key = normalizeSingleKey(value)
    setDraftKeymap((prev) => ({
      ...prev,
      rightHand: prev.rightHand.map((item, itemIndex) => (
        itemIndex === index ? { ...item, key } : item
      )),
    }))
  }, [])

  const updateChordKey = useCallback((index: number, value: string) => {
    const key = normalizeSingleKey(value)
    setDraftKeymap((prev) => ({
      ...prev,
      chords: prev.chords.map((item, itemIndex) => (
        itemIndex === index ? { ...item, key } : item
      )),
    }))
  }, [])

  const updateChordSymbol = useCallback((index: number, chord: string) => {
    setDraftKeymap((prev) => ({
      ...prev,
      chords: prev.chords.map((item, itemIndex) => (
        itemIndex === index ? { ...item, chord } : item
      )),
    }))
  }, [])

  const updateBassKey = useCallback((index: number, value: string) => {
    const key = normalizeSingleKey(value)
    setDraftKeymap((prev) => ({
      ...prev,
      bass: prev.bass.map((item, itemIndex) => (
        itemIndex === index ? { ...item, key } : item
      )),
    }))
  }, [])

  const updateTrackVolume = useCallback((trackId: TrackId, value: number) => {
    const normalized = Math.max(0, Math.min(1, value))
    setTrackVolumes((prev) => ({
      ...prev,
      [trackId]: normalized,
    }))
  }, [])

  const updateInstrumentVolume = useCallback((target: "drum" | "piano", value: number) => {
    const max = target === "piano" ? 4 : 2
    const normalized = Math.max(0, Math.min(max, value))
    setInstrumentVolumes((prev) => ({
      ...prev,
      [target]: normalized,
    }))
  }, [])

  const updateSustainSetting = useCallback((target: "pianoLoopMs" | "chordLoopMs", value: number) => {
    const max = target === "pianoLoopMs" ? 1800 : 2200
    const normalized = Math.max(120, Math.min(max, value))
    setSustainSettings((prev) => ({
      ...prev,
      [target]: normalized,
    }))
  }, [])

  const stats = useMemo(() => {
    return tracks.reduce(
      (acc, track) => {
        track.events.forEach((event) => {
          acc.total += 1
          acc[event.lane] += 1
        })
        return acc
      },
      { total: 0, drum: 0, piano: 0, chord: 0, bass: 0 }
    )
  }, [tracks])

  const displayLoopLength = loopLengthMs ?? recordingElapsedMs

  return (
    <main className="min-h-screen bg-gradient-to-br from-slate-950 via-slate-900 to-indigo-950 text-white">
      <div className="mx-auto max-w-6xl px-4 py-6 md:py-8 space-y-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link href="/">
              <Button variant="ghost" size="sm" className="text-white hover:bg-white/10">
                <ArrowLeft className="h-4 w-4 mr-2" />
                返回
              </Button>
            </Link>
            <div>
              <h1 className="text-2xl md:text-3xl font-semibold tracking-tight">Loopstation（5轨）</h1>
              <p className="text-sm text-slate-300">6/7/8/9/0 = 轨道控制，短按开/停，长按重录；空格=传输暂停/继续</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant="secondary" className="bg-white/10 text-white border-white/20">
              运行: {transportRunning ? "ON" : "OFF"}
            </Badge>
            <Badge variant="secondary" className="bg-white/10 text-white border-white/20">
              钢琴: {pianoReady ? "Sample" : "Loading/Fallback"}
            </Badge>
            <Badge variant="secondary" className="bg-white/10 text-white border-white/20">
              贝斯: {bassReady ? "Sample" : "Loading/Fallback"}
            </Badge>
          </div>
        </div>

        <TransportUI
          progress={loopProgress}
          loopLengthMs={displayLoopLength}
          currentBeat={currentBeat}
          currentLoopPosMs={currentLoopPosMs}
          statusText={statusText}
          stats={stats}
          onClear={clearAllLoops}
        />

        <TrackPanel tracks={tracks} trackVolumes={trackVolumes} onTrackVolumeChange={updateTrackVolume} />

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card className="bg-slate-900/70 border-slate-700">
            <CardHeader>
              <CardTitle className="text-white flex items-center gap-2">
                <Disc3 className="h-5 w-5 text-indigo-300" />
                调式与监听
              </CardTitle>
              <CardDescription className="text-slate-300">
                和弦默认按相对调式：I-ii-iii-IV-V-vi-vii°
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <label className="text-sm text-slate-300">Tonic</label>
                <div className="grid grid-cols-6 gap-2">
                  {NOTE_NAMES.map((note) => (
                    <Button
                      key={note}
                      size="sm"
                      variant={settings.tonic === note ? "default" : "outline"}
                      className={settings.tonic === note ? "bg-indigo-500 hover:bg-indigo-600" : "border-slate-600 text-slate-200"}
                      onClick={() => setSettings((prev) => ({ ...prev, tonic: note }))}
                    >
                      {note}
                    </Button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <Button
                  variant={settings.scaleMode === "major" ? "default" : "outline"}
                  className={settings.scaleMode === "major" ? "bg-indigo-500 hover:bg-indigo-600" : "border-slate-600 text-slate-200"}
                  onClick={() => setSettings((prev) => ({ ...prev, scaleMode: "major" }))}
                >
                  Major
                </Button>
                <Button
                  variant={settings.scaleMode === "minor" ? "default" : "outline"}
                  className={settings.scaleMode === "minor" ? "bg-indigo-500 hover:bg-indigo-600" : "border-slate-600 text-slate-200"}
                  onClick={() => setSettings((prev) => ({ ...prev, scaleMode: "minor" }))}
                >
                  Minor
                </Button>
              </div>

              <div className="flex items-center justify-between rounded-md border border-slate-700 bg-slate-800/70 p-3">
                <div className="space-y-1">
                  <div className="text-sm font-medium">节拍器声音</div>
                  <div className="text-xs text-slate-400">只控制 click 音，视觉 4/4 拍点始终显示</div>
                </div>
                <Switch
                  checked={settings.metronomeEnabled}
                  onCheckedChange={(checked) => setSettings((prev) => ({ ...prev, metronomeEnabled: checked }))}
                />
              </div>

              <div className="rounded-md border border-slate-700 bg-slate-800/70 p-3 space-y-3">
                <div className="text-sm font-medium">乐器总音量</div>
                <div className="space-y-1">
                  <div className="text-xs text-slate-400">
                    鼓音量: {Math.round(instrumentVolumes.drum * 100)}%
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={200}
                    step={1}
                    value={Math.round(instrumentVolumes.drum * 100)}
                    onChange={(event) => updateInstrumentVolume("drum", Number(event.target.value) / 100)}
                    className="w-full accent-rose-400"
                  />
                </div>
                <div className="space-y-1">
                  <div className="text-xs text-slate-400">
                    琴音量(右手/和弦/贝斯): {Math.round(instrumentVolumes.piano * 100)}%
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={400}
                    step={1}
                    value={Math.round(instrumentVolumes.piano * 100)}
                    onChange={(event) => updateInstrumentVolume("piano", Number(event.target.value) / 100)}
                    className="w-full accent-cyan-400"
                  />
                </div>
              </div>

              <div className="rounded-md border border-slate-700 bg-slate-800/70 p-3 space-y-3">
                <div className="text-sm font-medium">延音设置</div>
                <div className="text-xs text-slate-400">Live 演奏：按住延音，松开停止。以下仅影响 Loop 回放。</div>
                <div className="space-y-1">
                  <div className="text-xs text-slate-400">
                    钢琴 Loop 延音: {sustainSettings.pianoLoopMs}ms
                  </div>
                  <input
                    type="range"
                    min={120}
                    max={1800}
                    step={10}
                    value={sustainSettings.pianoLoopMs}
                    onChange={(event) => updateSustainSetting("pianoLoopMs", Number(event.target.value))}
                    className="w-full accent-sky-400"
                  />
                </div>
                <div className="space-y-1">
                  <div className="text-xs text-slate-400">
                    和弦 Loop 延音: {sustainSettings.chordLoopMs}ms
                  </div>
                  <input
                    type="range"
                    min={120}
                    max={2200}
                    step={10}
                    value={sustainSettings.chordLoopMs}
                    onChange={(event) => updateSustainSetting("chordLoopMs", Number(event.target.value))}
                    className="w-full accent-violet-400"
                  />
                </div>
              </div>

              <div className="rounded-md border border-slate-700 bg-slate-800/70 p-3 text-xs text-slate-300 space-y-1">
                <div>当前调式和弦示例（1-7）</div>
                <div>{[1, 2, 3, 4, 5, 6, 7].map((degree) => getChordName(settings.tonic, settings.scaleMode, degree)).join(" - ")}</div>
              </div>
            </CardContent>
          </Card>

          <Card className="bg-slate-900/70 border-slate-700">
            <CardHeader>
              <CardTitle className="text-white flex items-center gap-2">
                <Keyboard className="h-5 w-5 text-indigo-300" />
                当前映射速览
              </CardTitle>
              <CardDescription className="text-slate-300">
                轨道键固定为 6/7/8/9/0
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <MappingPreview title="鼓键" content={`${settings.keymap.drums.kick}=Kick, ${settings.keymap.drums.snare}=Snare`} />
              <MappingPreview
                title="右手单音"
                content={settings.keymap.rightHand.map((item, index) => `${item.key}:${RIGHT_HAND_DEGREE_LABELS[index]}`).join("  ")}
              />
              <MappingPreview
                title="和弦键"
                content={settings.keymap.chords.map((item) => `${item.key}:${item.chord}`).join("  ")}
              />
              <MappingPreview
                title="贝斯键"
                content={settings.keymap.bass.map((item) => `${item.key}:${item.degree}`).join("  ")}
              />
            </CardContent>
          </Card>
        </div>

        <KeymapEditor
          draftKeymap={draftKeymap}
          validation={validation}
          hasError={hasKeymapError}
          onUpdateDrumKey={updateDrumKey}
          onUpdateRightHandKey={updateRightHandKey}
          onUpdateChordKey={updateChordKey}
          onUpdateChordSymbol={updateChordSymbol}
          onUpdateBassKey={updateBassKey}
          onApply={applyDraftKeymap}
          onReset={resetDraftKeymap}
        />
      </div>
    </main>
  )
}

function TransportUI(props: {
  progress: number
  loopLengthMs: number
  currentBeat: number
  currentLoopPosMs: number
  statusText: string
  stats: { total: number; drum: number; piano: number; chord: number; bass: number }
  onClear: () => void
}) {
  const { progress, loopLengthMs, currentBeat, currentLoopPosMs, statusText, stats, onClear } = props

  return (
    <Card className="bg-slate-900/70 border-slate-700">
      <CardHeader>
        <CardTitle className="text-white text-lg">Transport</CardTitle>
        <CardDescription className="text-slate-300">{statusText}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-cyan-400 to-indigo-400 transition-[width] duration-75"
            style={{ width: `${Math.max(0, Math.min(100, progress * 100))}%` }}
          />
        </div>

        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div className="flex items-center gap-2">
            {[0, 1, 2, 3].map((beat) => (
              <Circle
                key={beat}
                className={`h-4 w-4 ${beat === currentBeat ? "text-amber-300 fill-amber-300" : "text-slate-500"}`}
              />
            ))}
          </div>
          <div className="text-sm text-slate-300">长度: {formatMs(loopLengthMs)}</div>
          <div className="text-sm text-slate-300">位置: {formatMs(currentLoopPosMs)}</div>
          <Button variant="destructive" size="sm" onClick={onClear}>清空全部</Button>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-5 gap-2 text-xs">
          <StatPill label="Total" value={stats.total} />
          <StatPill label="Drum" value={stats.drum} />
          <StatPill label="Piano" value={stats.piano} />
          <StatPill label="Chord" value={stats.chord} />
          <StatPill label="Bass" value={stats.bass} />
        </div>
      </CardContent>
    </Card>
  )
}

function TrackPanel({
  tracks,
  trackVolumes,
  onTrackVolumeChange,
}: {
  tracks: TrackState[]
  trackVolumes: TrackVolumeMap
  onTrackVolumeChange: (trackId: TrackId, value: number) => void
}) {
  return (
    <Card className="bg-slate-900/70 border-slate-700">
      <CardHeader>
        <CardTitle className="text-white">5 轨控制（6 / 7 / 8 / 9 / 0）</CardTitle>
        <CardDescription className="text-slate-300">
          短按轨道键：开始/停止录制；长按轨道键：清空该轨并立即重录
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
          {tracks.map((track) => {
            const statusClass =
              track.status === "recording"
                ? "border-red-500/60 bg-red-500/10"
                : track.status === "playing"
                  ? "border-green-500/50 bg-green-500/10"
                  : "border-slate-700 bg-slate-800/60"

            return (
              <div key={track.id} className={`rounded-md border p-3 space-y-2 ${statusClass}`}>
                <div className="flex items-center justify-between">
                  <div className="text-sm font-semibold">轨 {track.id}</div>
                  <Badge variant="secondary" className="bg-white/10 text-white border-white/20">
                    {track.key}
                  </Badge>
                </div>
                <div className="text-xs text-slate-300">状态: {track.status}</div>
                <div className="text-xs text-slate-400">事件: {track.events.length}</div>
                <div className="space-y-1">
                  <div className="text-[11px] text-slate-400">
                    音量: {Math.round((trackVolumes[track.id] ?? 1) * 100)}%
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    value={Math.round((trackVolumes[track.id] ?? 1) * 100)}
                    onChange={(event) => onTrackVolumeChange(track.id, Number(event.target.value) / 100)}
                    className="w-full accent-indigo-400"
                  />
                </div>
              </div>
            )
          })}
        </div>
      </CardContent>
    </Card>
  )
}

function StatPill({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-md border border-slate-700 bg-slate-800/70 p-2 text-center">
      <div className="text-slate-400">{label}</div>
      <div className="text-slate-200 font-semibold">{value}</div>
    </div>
  )
}

function MappingPreview({ title, content }: { title: string; content: string }) {
  return (
    <div className="rounded-md border border-slate-700 bg-slate-800/70 p-3">
      <div className="text-slate-400 text-xs mb-1">{title}</div>
      <div className="text-slate-200 break-words">{content}</div>
    </div>
  )
}

function KeymapEditor(props: {
  draftKeymap: LoopKeymap
  validation: {
    duplicateKeys: string[]
    emptyCount: number
    reservedTrackKeys: string[]
  }
  hasError: boolean
  onUpdateDrumKey: (field: "kick" | "snare", value: string) => void
  onUpdateRightHandKey: (index: number, value: string) => void
  onUpdateChordKey: (index: number, value: string) => void
  onUpdateChordSymbol: (index: number, chord: string) => void
  onUpdateBassKey: (index: number, value: string) => void
  onApply: () => void
  onReset: () => void
}) {
  const {
    draftKeymap,
    validation,
    hasError,
    onUpdateDrumKey,
    onUpdateRightHandKey,
    onUpdateChordKey,
    onUpdateChordSymbol,
    onUpdateBassKey,
    onApply,
    onReset,
  } = props

  return (
    <Card className="bg-slate-900/70 border-slate-700">
      <CardHeader>
        <CardTitle className="text-white">键位编辑器</CardTitle>
        <CardDescription className="text-slate-300">
          持久化到 localStorage：{STORAGE_KEY}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {(validation.emptyCount > 0 || validation.duplicateKeys.length > 0 || validation.reservedTrackKeys.length > 0) && (
          <div className="rounded-md border border-rose-500/40 bg-rose-500/10 p-3 text-sm text-rose-200 space-y-1">
            {validation.emptyCount > 0 && <div>有 {validation.emptyCount} 个键位为空，无法保存。</div>}
            {validation.duplicateKeys.length > 0 && <div>有重复键位：{validation.duplicateKeys.join(", ")}</div>}
            {validation.reservedTrackKeys.length > 0 && <div>与轨道键冲突（6/7/8/9/0）：{validation.reservedTrackKeys.join(", ")}</div>}
          </div>
        )}

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-slate-200">鼓键（1/2）</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <KeyInput label="Kick" value={draftKeymap.drums.kick} onChange={(value) => onUpdateDrumKey("kick", value)} />
            <KeyInput label="Snare" value={draftKeymap.drums.snare} onChange={(value) => onUpdateDrumKey("snare", value)} />
          </div>
        </section>

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-slate-200">右手单音（qwertyuiop[]\\）</h3>
          <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-6 gap-3">
            {draftKeymap.rightHand.map((binding: RightHandKeyBinding, index: number) => (
              <KeyInput
                key={`right-${index}`}
                label={`音阶 ${RIGHT_HAND_DEGREE_LABELS[index]}`}
                value={binding.key}
                onChange={(value) => onUpdateRightHandKey(index, value)}
              />
            ))}
          </div>
        </section>

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-slate-200">和弦键（asdfghjkl）</h3>
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3">
            {draftKeymap.chords.map((binding: ChordKeyBinding, index: number) => (
              <ChordSlotEditor
                key={`chord-${index}`}
                label={`和弦槽 ${index + 1}`}
                keyValue={binding.key}
                chordValue={binding.chord}
                onKeyChange={(value) => onUpdateChordKey(index, value)}
                onChordChange={(value) => onUpdateChordSymbol(index, value)}
              />
            ))}
          </div>
        </section>

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-slate-200">贝斯键（zxcvbnm）</h3>
          <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-3">
            {draftKeymap.bass.map((binding: DegreeKeyBinding, index: number) => (
              <KeyInput
                key={`bass-${index}`}
                label={`低音 ${binding.degree}`}
                value={binding.key}
                onChange={(value) => onUpdateBassKey(index, value)}
              />
            ))}
          </div>
        </section>

        <div className="flex flex-wrap gap-3">
          <Button onClick={onApply} disabled={hasError} className="bg-indigo-500 hover:bg-indigo-600">
            保存键位
          </Button>
          <Button onClick={onReset} variant="outline" className="border-slate-600 text-slate-200">
            <RotateCcw className="h-4 w-4 mr-2" />
            恢复默认
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

function KeyInput({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <div className="rounded-md border border-slate-700 bg-slate-800/70 p-3 space-y-2">
      <div className="text-xs text-slate-400">{label}</div>
      <Input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        maxLength={1}
        className="bg-slate-900 border-slate-600 text-white text-center font-semibold"
      />
    </div>
  )
}

function ChordSlotEditor(props: {
  label: string
  keyValue: string
  chordValue: string
  onKeyChange: (value: string) => void
  onChordChange: (value: string) => void
}) {
  const { label, keyValue, chordValue, onKeyChange, onChordChange } = props

  return (
    <div className="rounded-md border border-slate-700 bg-slate-800/70 p-3 space-y-2">
      <div className="text-xs text-slate-400">{label}</div>
      <Input
        value={keyValue}
        onChange={(event) => onKeyChange(event.target.value)}
        maxLength={1}
        className="bg-slate-900 border-slate-600 text-white text-center font-semibold"
      />
      <select
        value={chordValue}
        onChange={(event) => onChordChange(event.target.value)}
        className="w-full rounded-md border border-slate-600 bg-slate-900 px-2 py-2 text-sm text-white"
      >
        {CHORD_SYMBOL_OPTIONS.map((chord) => (
          <option key={chord} value={chord}>
            {chord}
          </option>
        ))}
      </select>
    </div>
  )
}
