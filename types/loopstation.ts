export type LoopMode = "idle" | "recording_drum" | "overdub" | "playback"

export type LoopLane = "drum" | "piano" | "chord" | "bass"

export interface LoopEvent {
  id: string
  trackId: number
  lane: LoopLane
  key: string
  timeInLoopMs: number
  velocity: number
}

export interface RightHandKeyBinding {
  key: string
  step: number
}

export interface DegreeKeyBinding {
  key: string
  degree: number
}

export interface ChordKeyBinding {
  key: string
  chord: string
  degree?: number
}

export interface LoopKeymap {
  drums: {
    kick: string
    snare: string
  }
  rightHand: RightHandKeyBinding[]
  chords: ChordKeyBinding[]
  bass: DegreeKeyBinding[]
}

export interface LoopstationSettings {
  tonic: string
  scaleMode: "major" | "minor"
  keymap: LoopKeymap
  metronomeEnabled: boolean
}
