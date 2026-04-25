export type ComposeStyle = "pop" | "lofi" | "cinematic" | "folk" | "rnb"

export type ComposeMood = "warm" | "bright" | "sad" | "energetic" | "dreamy"

export interface ComposeControlParams {
  durationSec: number
  bpm: number
  key: string
  style: ComposeStyle
  mood: ComposeMood
  prompt: string
  seedHint?: string
}

export interface ChordSegment {
  startMs: number
  durationMs: number
  chord: string
}

export interface MelodyNote {
  startMs: number
  durationMs: number
  midi: number
  note: string
  velocity: number
}

export interface MelodyComposeResult {
  summary: string
  effectivePrompt: string
  chords: ChordSegment[]
  melody: MelodyNote[]
}

