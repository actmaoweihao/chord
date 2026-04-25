import path from "path"
import { execFile } from "child_process"
import { promisify } from "util"
import { writeFile } from "fs/promises"

const execFileAsync = promisify(execFile)
const SAMPLE_RATE = 44100
const BEATS_PER_BAR = 4

export interface ChordEvent {
  index: number
  chord: string
  startSec: number
  durationSec: number
}

export interface ArrangementProfile {
  key: string
  mode: "major" | "minor"
  style: "anthem-pop" | "lofi-sway" | "dance-drive"
  description: string
  progression: string[]
  beatsPerChord: number
  melodyPreset: "smooth" | "bright" | "tight"
  pitchShiftSemitones: number
  hummingGain: number
  chordGain: number
  beatGain: number
}

export interface TemplateComposeInput {
  hummingInputPath: string
  beatInputPath: string
  outputDir: string
  bpm: number
  prompt: string
  targetSeconds?: number
}

export interface TemplateComposeOutput {
  targetSeconds: number
  bpm: number
  arrangement: {
    bars: number
    beatsPerChord: number
    progression: string[]
    events: ChordEvent[]
  }
  template: ArrangementProfile
  files: {
    tunedHummingPath: string
    chordBedPath: string
    beatAlignedPath: string
    mixedPath: string
  }
  warnings: string[]
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

function chooseTemplateByBpm(bpm: number): ArrangementProfile {
  if (bpm <= 95) {
    return {
      key: "C",
      mode: "major",
      style: "lofi-sway",
      description: "BPM<=95：Lo-fi 摇摆（低密度旋律 + 柔和和声）",
      progression: ["C", "Am", "F", "G", "C", "Em", "Am", "G"],
      beatsPerChord: 4,
      melodyPreset: "smooth",
      pitchShiftSemitones: 0,
      hummingGain: 0.9,
      chordGain: 0.53,
      beatGain: 0.5,
    }
  }

  if (bpm >= 131) {
    return {
      key: "C",
      mode: "major",
      style: "dance-drive",
      description: "BPM>=131：Dance 驱动（更短和弦步进 + 更紧凑律动）",
      progression: ["C", "G", "Am", "F", "C", "G", "F", "G"],
      beatsPerChord: 2,
      melodyPreset: "tight",
      pitchShiftSemitones: 1,
      hummingGain: 0.92,
      chordGain: 0.58,
      beatGain: 0.66,
    }
  }

  return {
    key: "C",
    mode: "major",
    style: "anthem-pop",
    description: "96<=BPM<=130：Pop 万能模板（抓耳和弦循环 + 主旋律前置）",
    progression: ["C", "G", "Am", "F", "C", "G", "F", "G"],
    beatsPerChord: 2,
    melodyPreset: "bright",
    pitchShiftSemitones: 0,
    hummingGain: 0.95,
    chordGain: 0.56,
    beatGain: 0.62,
  }
}

function buildArrangement(
  progression: string[],
  bpm: number,
  targetSeconds: number,
  beatsPerChord: number,
): { bars: number; events: ChordEvent[] } {
  const secondsPerBeat = 60 / bpm
  const chordDurationSec = beatsPerChord * secondsPerBeat
  const chordCount = Math.max(12, Math.ceil(targetSeconds / chordDurationSec))
  const bars = Math.max(8, Math.round((chordCount * beatsPerChord) / BEATS_PER_BAR))
  const events: ChordEvent[] = []

  for (let index = 0; index < chordCount; index += 1) {
    const chord = progression[index % progression.length]
    events.push({
      index,
      chord,
      startSec: Number((index * chordDurationSec).toFixed(5)),
      durationSec: Number(chordDurationSec.toFixed(5)),
    })
  }

  return { bars, events }
}

const NOTE_TO_SEMITONE: Record<string, number> = {
  C: 0,
  "C#": 1,
  Db: 1,
  D: 2,
  "D#": 3,
  Eb: 3,
  E: 4,
  F: 5,
  "F#": 6,
  Gb: 6,
  G: 7,
  "G#": 8,
  Ab: 8,
  A: 9,
  "A#": 10,
  Bb: 10,
  B: 11,
}

function parseChord(chordName: string): { root: string; isMinor: boolean } {
  const cleaned = chordName.trim()
  const isMinor = cleaned.endsWith("m")
  const root = isMinor ? cleaned.slice(0, -1) : cleaned
  return { root, isMinor }
}

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12)
}

function chordToFrequencies(chordName: string): number[] {
  const { root, isMinor } = parseChord(chordName)
  const semitone = NOTE_TO_SEMITONE[root] ?? 0
  const rootMidi = 48 + semitone
  const thirdMidi = rootMidi + (isMinor ? 3 : 4)
  const fifthMidi = rootMidi + 7
  const topMidi = rootMidi + 12
  return [
    midiToFreq(rootMidi - 12),
    midiToFreq(rootMidi),
    midiToFreq(thirdMidi),
    midiToFreq(fifthMidi),
    midiToFreq(topMidi),
  ]
}

function chordEnvelope(localTime: number, durationSec: number): number {
  const attack = 0.04
  const release = 0.22
  if (localTime < 0) return 0
  if (localTime < attack) return localTime / attack
  if (localTime > durationSec - release) {
    return clamp((durationSec - localTime) / release, 0, 1)
  }
  return 1
}

async function renderChordBedToWav(
  outputPath: string,
  events: ChordEvent[],
  targetSeconds: number,
  bpm: number,
  gain: number,
): Promise<void> {
  const frameCount = Math.ceil(targetSeconds * SAMPLE_RATE)
  const left = new Float32Array(frameCount)
  const right = new Float32Array(frameCount)
  const beatPeriod = 60 / bpm

  for (let sampleIndex = 0; sampleIndex < frameCount; sampleIndex += 1) {
    const t = sampleIndex / SAMPLE_RATE
    const eventIndex = Math.min(events.length - 1, Math.floor((t + 1e-6) / events[0].durationSec))
    const event = events[eventIndex]
    const localTime = t - event.startSec
    const env = chordEnvelope(localTime, event.durationSec)

    if (env <= 0) continue

    const freqs = chordToFrequencies(event.chord)
    const beatPhase = (t % beatPeriod) / beatPeriod
    const pulse = 0.88 + Math.exp(-beatPhase * 10) * 0.16

    const osc0 = Math.sin(2 * Math.PI * freqs[0] * t) * 0.26
    const osc1 = Math.sin(2 * Math.PI * freqs[1] * t) * 0.28
    const osc2 = Math.sin(2 * Math.PI * freqs[2] * t) * 0.19
    const osc3 = Math.sin(2 * Math.PI * freqs[3] * t) * 0.16
    const osc4 = Math.sin(2 * Math.PI * freqs[4] * t) * 0.09
    const shimmer = Math.sin(2 * Math.PI * 0.08 * t) * 0.05

    const mono = (osc0 + osc1 + osc2 + osc3 + osc4) * env * pulse * gain
    left[sampleIndex] = mono * (0.92 + shimmer)
    right[sampleIndex] = mono * (1.08 - shimmer)
  }

  const wavBuffer = stereoFloatToWav(left, right)
  await writeFile(outputPath, wavBuffer)
}

function stereoFloatToWav(left: Float32Array, right: Float32Array): Buffer {
  const channelCount = 2
  const bitsPerSample = 16
  const blockAlign = (channelCount * bitsPerSample) / 8
  const byteRate = SAMPLE_RATE * blockAlign
  const dataSize = left.length * blockAlign
  const buffer = Buffer.alloc(44 + dataSize)

  buffer.write("RIFF", 0)
  buffer.writeUInt32LE(36 + dataSize, 4)
  buffer.write("WAVE", 8)
  buffer.write("fmt ", 12)
  buffer.writeUInt32LE(16, 16)
  buffer.writeUInt16LE(1, 20)
  buffer.writeUInt16LE(channelCount, 22)
  buffer.writeUInt32LE(SAMPLE_RATE, 24)
  buffer.writeUInt32LE(byteRate, 28)
  buffer.writeUInt16LE(blockAlign, 32)
  buffer.writeUInt16LE(bitsPerSample, 34)
  buffer.write("data", 36)
  buffer.writeUInt32LE(dataSize, 40)

  let offset = 44
  for (let i = 0; i < left.length; i += 1) {
    const l = Math.max(-1, Math.min(1, left[i]))
    const r = Math.max(-1, Math.min(1, right[i]))
    buffer.writeInt16LE(l < 0 ? l * 0x8000 : l * 0x7fff, offset)
    buffer.writeInt16LE(r < 0 ? r * 0x8000 : r * 0x7fff, offset + 2)
    offset += 4
  }

  return buffer
}

function buildAtempoFilterChain(tempoFactor: number): string {
  const parts: string[] = []
  let remaining = tempoFactor

  while (remaining > 2.0) {
    parts.push("atempo=2.0")
    remaining /= 2.0
  }
  while (remaining < 0.5) {
    parts.push("atempo=0.5")
    remaining /= 0.5
  }

  parts.push(`atempo=${remaining.toFixed(5)}`)
  return parts.join(",")
}

async function renderTunedHumming(
  inputPath: string,
  outputPath: string,
  bpm: number,
  targetSeconds: number,
  pitchShiftSemitones: number,
  gain: number,
): Promise<void> {
  const tempoFactor = clamp(bpm / 100, 0.78, 1.42)
  const pitchFactor = Math.pow(2, pitchShiftSemitones / 12)
  const atempoFactor = clamp(tempoFactor / pitchFactor, 0.5, 2.0)
  const filterParts = [
    "highpass=f=90",
    "lowpass=f=5200",
    "afftdn=nf=-23",
    "acompressor=threshold=-20dB:ratio=2.8:attack=5:release=90:makeup=4",
    `asetrate=${Math.round(SAMPLE_RATE * pitchFactor)}`,
    `aresample=${SAMPLE_RATE}`,
    buildAtempoFilterChain(atempoFactor),
    "aecho=0.7:0.35:40:0.16",
    "aecho=0.8:0.28:80:0.11",
    `volume=${gain.toFixed(3)}`,
    `atrim=0:${targetSeconds}`,
    `apad=pad_dur=${targetSeconds}`,
    `atrim=0:${targetSeconds}`,
  ]

  await execFileAsync("ffmpeg", [
    "-y",
    "-stream_loop",
    "-1",
    "-i",
    inputPath,
    "-vn",
    "-af",
    filterParts.join(","),
    "-ar",
    String(SAMPLE_RATE),
    "-ac",
    "2",
    outputPath,
  ])
}

async function preprocessHummingSegment(
  inputPath: string,
  outputPath: string,
): Promise<void> {
  const filterParts = [
    "highpass=f=85",
    "lowpass=f=5600",
    "afftdn=nf=-25",
    "silenceremove=start_periods=1:start_silence=0.05:start_threshold=-44dB",
    "dynaudnorm=f=180:g=15:m=12:p=0.9",
    "acompressor=threshold=-22dB:ratio=3.2:attack=4:release=120:makeup=7",
    "loudnorm=I=-15:TP=-1.5:LRA=8",
    "alimiter=limit=0.94",
  ]

  await execFileAsync("ffmpeg", [
    "-y",
    "-i",
    inputPath,
    "-vn",
    "-af",
    filterParts.join(","),
    "-ar",
    String(SAMPLE_RATE),
    "-ac",
    "2",
    outputPath,
  ])
}

async function loopBeat(inputPath: string, outputPath: string, targetSeconds: number): Promise<void> {
  await execFileAsync("ffmpeg", [
    "-y",
    "-stream_loop",
    "-1",
    "-i",
    inputPath,
    "-vn",
    "-t",
    String(targetSeconds),
    "-ar",
    String(SAMPLE_RATE),
    "-ac",
    "2",
    outputPath,
  ])
}

async function mixAllLayers(
  hummingPath: string,
  chordPath: string,
  beatPath: string,
  outputPath: string,
  hummingGain: number,
  chordGain: number,
  beatGain: number,
): Promise<void> {
  await execFileAsync("ffmpeg", [
    "-y",
    "-i",
    hummingPath,
    "-i",
    chordPath,
    "-i",
    beatPath,
    "-filter_complex",
    [
      `[0:a]volume=${hummingGain.toFixed(3)},alimiter=limit=0.94[hum]`,
      `[1:a]volume=${chordGain.toFixed(3)}[chord]`,
      `[2:a]volume=${beatGain.toFixed(3)}[beat]`,
      "[hum][chord][beat]amix=inputs=3:normalize=0:weights=1 1 1[mix0]",
      "[mix0]alimiter=limit=0.95,acompressor=threshold=-14dB:ratio=2.2:attack=8:release=140[mix]",
    ].join(";"),
    "-map",
    "[mix]",
    "-ar",
    String(SAMPLE_RATE),
    "-ac",
    "2",
    "-c:a",
    "mp3",
    outputPath,
  ])
}

export async function composeWithTemplate(input: TemplateComposeInput): Promise<TemplateComposeOutput> {
  const safeBpm = clamp(Math.round(input.bpm), 60, 180)
  const targetSeconds = clamp(Math.round(input.targetSeconds ?? 60), 45, 75)
  const template = chooseTemplateByBpm(safeBpm)
  const arrangement = buildArrangement(template.progression, safeBpm, targetSeconds, template.beatsPerChord)

  const hummingPreparedPath = path.join(input.outputDir, "humming-prepared.wav")
  const tunedHummingPath = path.join(input.outputDir, "humming-tuned.wav")
  const chordBedPath = path.join(input.outputDir, "chord-bed.wav")
  const beatAlignedPath = path.join(input.outputDir, "beat-aligned.wav")
  const mixedPath = path.join(input.outputDir, "mix-final.mp3")
  const warnings: string[] = []

  let hummingSourcePath = input.hummingInputPath
  try {
    await preprocessHummingSegment(input.hummingInputPath, hummingPreparedPath)
    hummingSourcePath = hummingPreparedPath
    warnings.push("哼音已完成段优化：去头部静音、动态归一与响度增强。")
  } catch (error) {
    warnings.push(
      `哼音段优化失败，已回退原始哼音：${error instanceof Error ? error.message : "unknown error"}`,
    )
  }

  await renderChordBedToWav(chordBedPath, arrangement.events, targetSeconds, safeBpm, 0.32)
  await Promise.all([
    renderTunedHumming(
      hummingSourcePath,
      tunedHummingPath,
      safeBpm,
      targetSeconds,
      template.pitchShiftSemitones,
      10,
    ),
    loopBeat(input.beatInputPath, beatAlignedPath, targetSeconds),
  ])

  await mixAllLayers(
    tunedHummingPath,
    chordBedPath,
    beatAlignedPath,
    mixedPath,
    template.hummingGain + 0.08,
    template.chordGain,
    template.beatGain,
  )

  warnings.push("哼音音量已提升，并通过压缩与限制器避免爆音。")

  return {
    targetSeconds,
    bpm: safeBpm,
    arrangement: {
      bars: arrangement.bars,
      beatsPerChord: template.beatsPerChord,
      progression: template.progression,
      events: arrangement.events,
    },
    template,
    files: {
      tunedHummingPath,
      chordBedPath,
      beatAlignedPath,
      mixedPath,
    },
    warnings: [
      "已使用本地模板编曲（无 AI 生成，模板仅按 BPM 选择）。",
      "当前和弦模板默认基于 C 调；如需转调，可在模板参数中扩展。",
      ...warnings,
    ],
  }
}
