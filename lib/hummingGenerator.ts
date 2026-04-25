import type {
  ChordSegment,
  ComposeControlParams,
  ComposeMood,
  ComposeStyle,
  MelodyComposeResult,
  MelodyNote,
} from "@/types/humming-debug"

const MAJOR_SCALE = [0, 2, 4, 5, 7, 9, 11]
const MINOR_SCALE = [0, 2, 3, 5, 7, 8, 10]
const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]

const CHORD_TEMPLATES: Record<string, string[]> = {
  major: ["I", "V", "vi", "IV", "ii", "V", "I", "IV"],
  minor: ["i", "VI", "III", "VII", "i", "iv", "VI", "V"],
}

const STYLE_DENSITY: Record<ComposeStyle, number> = {
  pop: 0.8,
  lofi: 0.55,
  cinematic: 0.45,
  folk: 0.7,
  rnb: 0.75,
}

const MOOD_OCTAVE_BIAS: Record<ComposeMood, number> = {
  warm: 0,
  bright: 1,
  sad: -1,
  energetic: 1,
  dreamy: 0,
}

const ROMAN_TO_DEGREE: Record<string, number> = {
  I: 0,
  ii: 1,
  III: 2,
  iii: 2,
  IV: 3,
  iv: 3,
  V: 4,
  vi: 5,
  VI: 5,
  VII: 6,
  i: 0,
}

function hashStringToNumber(input: string): number {
  let hash = 2166136261
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

function createSeededRng(seed: number): () => number {
  let state = seed || 1
  return () => {
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    return ((state >>> 0) % 10000) / 10000
  }
}

function parseKey(input: string): { tonic: string; isMinor: boolean } {
  const cleaned = input.trim() || "C"
  const lower = cleaned.toLowerCase()
  const isMinor = lower.endsWith("m")
  const tonicRaw = isMinor ? cleaned.slice(0, -1) : cleaned
  const tonic = NOTE_NAMES.find((name) => name.toLowerCase() === tonicRaw.toLowerCase()) || "C"
  return { tonic, isMinor }
}

function midiToNoteName(midi: number): string {
  const note = NOTE_NAMES[midi % 12]
  const octave = Math.floor(midi / 12) - 1
  return `${note}${octave}`
}

function degreeToMidi(tonicIndex: number, scale: number[], degree: number, octave: number): number {
  const normalized = ((degree % scale.length) + scale.length) % scale.length
  const semitone = scale[normalized]
  return 12 * (octave + 1) + tonicIndex + semitone
}

function buildChordName(tonicIndex: number, scale: number[], degree: number, isMinorKey: boolean): string {
  const root = NOTE_NAMES[(tonicIndex + scale[degree % scale.length]) % 12]
  if (!isMinorKey) {
    if (degree === 0 || degree === 3 || degree === 4) return root
    if (degree === 5 || degree === 1 || degree === 2) return `${root}m`
    return `${root}dim`
  }
  if (degree === 0 || degree === 3 || degree === 4) return `${root}m`
  if (degree === 2 || degree === 5 || degree === 6) return root
  return `${root}dim`
}

function chooseDurationMs(beatMs: number, density: number, rng: () => number): number {
  const roll = rng()
  if (roll < density * 0.5) return beatMs / 2
  if (roll < density) return beatMs
  return beatMs * 1.5
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

export function generateMelodyFromHumming(params: ComposeControlParams): MelodyComposeResult {
  const durationSec = clamp(params.durationSec, 8, 90)
  const bpm = clamp(params.bpm, 60, 180)
  const beatMs = 60000 / bpm
  const totalMs = durationSec * 1000
  const beatsPerBar = 4
  const barMs = beatMs * beatsPerBar
  const bars = Math.max(2, Math.ceil(totalMs / barMs))
  const { tonic, isMinor } = parseKey(params.key)
  const tonicIndex = NOTE_NAMES.indexOf(tonic)
  const scale = isMinor ? MINOR_SCALE : MAJOR_SCALE
  const progressionTemplate = isMinor ? CHORD_TEMPLATES.minor : CHORD_TEMPLATES.major
  const rng = createSeededRng(
    hashStringToNumber(
      `${params.prompt}|${params.style}|${params.mood}|${params.seedHint ?? ""}|${params.durationSec}|${params.bpm}|${params.key}`,
    ),
  )

  const chordSegments: ChordSegment[] = []
  const chordsPerBar = params.style === "cinematic" ? 1 : 2
  const chordSpan = barMs / chordsPerBar

  for (let bar = 0; bar < bars; bar += 1) {
    for (let slot = 0; slot < chordsPerBar; slot += 1) {
      const roman = progressionTemplate[(bar * chordsPerBar + slot) % progressionTemplate.length]
      const degree = ROMAN_TO_DEGREE[roman] ?? 0
      const chord = buildChordName(tonicIndex, scale, degree, isMinor)
      const startMs = Math.round(bar * barMs + slot * chordSpan)
      chordSegments.push({
        startMs,
        durationMs: Math.round(chordSpan),
        chord,
      })
    }
  }

  const melody: MelodyNote[] = []
  const density = STYLE_DENSITY[params.style]
  const octaveBase = 4 + MOOD_OCTAVE_BIAS[params.mood]
  let currentTime = 0
  let motifCursor = 0
  const motif = [0, 2, 4, 2, 5, 4, 2, 1]

  while (currentTime < totalMs) {
    const chordIndex = chordSegments.findIndex(
      (segment) => currentTime >= segment.startMs && currentTime < segment.startMs + segment.durationMs,
    )
    const activeChord = chordSegments[chordIndex >= 0 ? chordIndex : 0]
    const chordRoot = activeChord.chord.replace("m", "").replace("dim", "")
    const chordRootIndex = NOTE_NAMES.indexOf(chordRoot)
    const rootScaleDegree = scale.findIndex((s) => (tonicIndex + s) % 12 === chordRootIndex)
    const motifStep = motif[motifCursor % motif.length]
    const variation = rng() > 0.78 ? (rng() > 0.5 ? 1 : -1) : 0
    const degree = (rootScaleDegree + motifStep + variation) % scale.length
    const midi = clamp(degreeToMidi(tonicIndex, scale, degree, octaveBase), 50, 84)
    const durationMs = Math.round(chooseDurationMs(beatMs, density, rng))
    const velocityBase = params.mood === "energetic" ? 0.92 : params.mood === "sad" ? 0.65 : 0.78
    const velocity = clamp(velocityBase + (rng() - 0.5) * 0.16, 0.5, 0.98)

    melody.push({
      startMs: Math.round(currentTime),
      durationMs,
      midi,
      note: midiToNoteName(midi),
      velocity: Number(velocity.toFixed(2)),
    })

    currentTime += durationMs
    motifCursor += 1
  }

  const effectivePrompt =
    `请基于用户哼唱轮廓生成一段旋律与和弦，时长约${durationSec}秒，速度${bpm} BPM，` +
    `调式${params.key}，风格${params.style}，情绪${params.mood}。` +
    `要求旋律可唱、重复动机明确、和弦进行自然，避免过密跳进。` +
    `用户附加要求：${params.prompt || "无"}`

  const summary =
    `${params.style.toUpperCase()} / ${params.mood}，${params.key}，${bpm} BPM，` +
    `共${Math.round(durationSec)}秒，${chordSegments.length}段和弦，${melody.length}个旋律音符`

  return {
    summary,
    effectivePrompt,
    chords: chordSegments.filter((segment) => segment.startMs < totalMs),
    melody,
  }
}

