/**
 * 和弦音频引擎（采样优先 + 合成兜底）
 */

const PIANO_SAMPLE_FILE_MAP: Record<number, string> = {
  36: '/audio/piano/C2.mp3',
  48: '/audio/piano/C3.mp3',
  60: '/audio/piano/C4.mp3',
  62: '/audio/piano/D4.mp3',
  64: '/audio/piano/E4.mp3',
  65: '/audio/piano/F4.mp3',
  67: '/audio/piano/G4.mp3',
  69: '/audio/piano/A4.mp3',
  71: '/audio/piano/B4.mp3',
  72: '/audio/piano/C5.mp3',
  74: '/audio/piano/D5.mp3',
  76: '/audio/piano/E5.mp3',
  77: '/audio/piano/F5.mp3',
  79: '/audio/piano/G5.mp3',
  81: '/audio/piano/A5.mp3',
  83: '/audio/piano/B5.mp3',
  84: '/audio/piano/C6.mp3',
}

const DEFAULT_SUPPORTED_CHORDS = ['C', 'G', 'Am', 'F', 'Em', 'D', 'Dm', 'Bm', 'E', 'A']

type ParsedChord = {
  rootSemitone: number
  intervals: number[]
}

type HoldChordVoice = {
  chordBus: GainNode
  stopNodes: Array<AudioBufferSourceNode | OscillatorNode>
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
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

function midiToFrequency(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12)
}

export class ChordSynth {
  private context: AudioContext
  private outputGain: GainNode
  private limiter: DynamicsCompressorNode
  private sampleBuffers: Map<number, AudioBuffer> = new Map()
  private sampleLoadPromise: Promise<void> | null = null
  private heldVoices: Map<string, HoldChordVoice> = new Map()

  constructor(context: AudioContext) {
    this.context = context

    this.outputGain = this.context.createGain()
    this.outputGain.gain.value = 1

    this.limiter = this.context.createDynamicsCompressor()
    this.limiter.threshold.value = -8
    this.limiter.knee.value = 6
    this.limiter.ratio.value = 10
    this.limiter.attack.value = 0.003
    this.limiter.release.value = 0.15

    this.outputGain.connect(this.limiter)
    this.limiter.connect(this.context.destination)

    void this.ensureSamplesLoaded()
  }

  setOutputGainMultiplier(multiplier: number): void {
    const safe = clamp(multiplier, 0, 5)
    const now = this.context.currentTime
    this.outputGain.gain.cancelScheduledValues(now)
    this.outputGain.gain.setTargetAtTime(safe, now, 0.02)
  }

  /**
   * 播放指定和弦（一次性触发）
   */
  playChord(chordName: string, volume: number = 0.35, duration: number = 1.2): void {
    const midiNotes = this.getChordMidiNotes(chordName)
    if (midiNotes.length === 0) {
      console.warn(`未找到可播放的和弦: ${chordName}`)
      return
    }

    const now = this.context.currentTime
    const safeVolume = clamp(volume, 0, 2)
    const safeDuration = clamp(duration, 0.08, 6)

    if (this.sampleBuffers.size > 0) {
      this.playSampledChord(midiNotes, safeVolume, safeDuration, now)
      return
    }

    void this.ensureSamplesLoaded()
    this.playFallbackSynthesis(midiNotes, safeVolume, safeDuration, now)
  }

  /**
   * 开始长按延音
   */
  startChordHold(holdId: string, chordName: string, volume: number = 0.35): void {
    const midiNotes = this.getChordMidiNotes(chordName)
    if (midiNotes.length === 0) return

    const now = this.context.currentTime
    const safeVolume = clamp(volume, 0, 2)

    // 同一 holdId 重入时先释放旧音
    this.stopChordHold(holdId, 0.02)

    const holdVoice = this.sampleBuffers.size > 0
      ? this.createSampleHoldVoice(midiNotes, safeVolume, now)
      : this.createSynthesisHoldVoice(midiNotes, safeVolume, now)

    if (!holdVoice) {
      void this.ensureSamplesLoaded()
      return
    }

    this.heldVoices.set(holdId, holdVoice)
  }

  /**
   * 结束长按延音
   */
  stopChordHold(holdId: string, releaseSec: number = 0.12): void {
    const voice = this.heldVoices.get(holdId)
    if (!voice) return

    const now = this.context.currentTime
    const safeRelease = clamp(releaseSec, 0.02, 1.5)

    voice.chordBus.gain.cancelScheduledValues(now)
    voice.chordBus.gain.setValueAtTime(Math.max(voice.chordBus.gain.value, 0.0001), now)
    voice.chordBus.gain.exponentialRampToValueAtTime(0.0001, now + safeRelease)

    voice.stopNodes.forEach((node) => {
      try {
        node.stop(now + safeRelease + 0.08)
      } catch {
        // ignore duplicate stop errors
      }
    })

    this.heldVoices.delete(holdId)
  }

  stopAllHolds(releaseSec: number = 0.1): void {
    Array.from(this.heldVoices.keys()).forEach((holdId) => {
      this.stopChordHold(holdId, releaseSec)
    })
  }

  private playSampledChord(midiNotes: number[], volume: number, duration: number, now: number): void {
    const availableSampleMidis = Array.from(this.sampleBuffers.keys())
    if (availableSampleMidis.length === 0) {
      this.playFallbackSynthesis(midiNotes, volume, duration, now)
      return
    }

    const chordBus = this.context.createGain()
    const toneFilter = this.context.createBiquadFilter()

    toneFilter.type = 'lowpass'
    toneFilter.Q.value = 0.9
    toneFilter.frequency.setValueAtTime(3200, now)
    toneFilter.frequency.exponentialRampToValueAtTime(1800, now + Math.min(0.35, duration))

    const perNoteLevel = (volume * 0.72) / Math.sqrt(midiNotes.length)
    chordBus.gain.setValueAtTime(Math.max(0.0001, perNoteLevel), now)

    chordBus.connect(toneFilter)
    toneFilter.connect(this.outputGain)

    midiNotes.forEach((midi, index) => {
      const nearestSampleMidi = getNearestSampleMidi(midi, availableSampleMidis)
      if (nearestSampleMidi === null) return

      const sampleBuffer = this.sampleBuffers.get(nearestSampleMidi)
      if (!sampleBuffer) return

      const source = this.context.createBufferSource()
      const noteGain = this.context.createGain()

      source.buffer = sampleBuffer
      source.playbackRate.value = Math.pow(2, (midi - nearestSampleMidi) / 12)

      noteGain.gain.setValueAtTime(0.0001, now)
      noteGain.gain.linearRampToValueAtTime(1, now + 0.01)
      noteGain.gain.exponentialRampToValueAtTime(0.62, now + 0.24)
      noteGain.gain.exponentialRampToValueAtTime(0.0001, now + duration)

      source.connect(noteGain)
      noteGain.connect(chordBus)
      source.start(now + index * 0.008)
      source.stop(now + duration + 0.2)
    })
  }

  private playFallbackSynthesis(midiNotes: number[], volume: number, duration: number, now: number): void {
    const chordBus = this.context.createGain()
    const toneFilter = this.context.createBiquadFilter()

    toneFilter.type = 'lowpass'
    toneFilter.Q.value = 1
    toneFilter.frequency.setValueAtTime(2400, now)
    toneFilter.frequency.exponentialRampToValueAtTime(1300, now + Math.min(0.3, duration))

    chordBus.gain.setValueAtTime(Math.max(0.0001, (volume * 0.55) / Math.sqrt(midiNotes.length)), now)
    chordBus.connect(toneFilter)
    toneFilter.connect(this.outputGain)

    midiNotes.forEach((midi, index) => {
      const frequency = midiToFrequency(midi)
      const osc = this.context.createOscillator()
      const oscGain = this.context.createGain()

      osc.type = 'triangle'
      osc.frequency.value = frequency

      oscGain.gain.setValueAtTime(0.0001, now)
      oscGain.gain.linearRampToValueAtTime(1, now + 0.01)
      oscGain.gain.exponentialRampToValueAtTime(0.45, now + 0.25)
      oscGain.gain.exponentialRampToValueAtTime(0.0001, now + duration)

      osc.connect(oscGain)
      oscGain.connect(chordBus)
      osc.start(now + index * 0.01)
      osc.stop(now + duration + 0.05)
    })
  }

  private createSampleHoldVoice(midiNotes: number[], volume: number, now: number): HoldChordVoice | null {
    const availableSampleMidis = Array.from(this.sampleBuffers.keys())
    if (availableSampleMidis.length === 0) return null

    const chordBus = this.context.createGain()
    const toneFilter = this.context.createBiquadFilter()
    const stopNodes: Array<AudioBufferSourceNode | OscillatorNode> = []

    toneFilter.type = 'lowpass'
    toneFilter.Q.value = 0.95
    toneFilter.frequency.setValueAtTime(3000, now)
    toneFilter.frequency.exponentialRampToValueAtTime(1700, now + 0.35)

    chordBus.gain.setValueAtTime(0.0001, now)
    chordBus.gain.linearRampToValueAtTime((volume * 0.68) / Math.sqrt(midiNotes.length), now + 0.03)

    chordBus.connect(toneFilter)
    toneFilter.connect(this.outputGain)

    midiNotes.forEach((midi, index) => {
      const nearestSampleMidi = getNearestSampleMidi(midi, availableSampleMidis)
      if (nearestSampleMidi === null) return

      const sampleBuffer = this.sampleBuffers.get(nearestSampleMidi)
      if (!sampleBuffer) return

      const source = this.context.createBufferSource()
      const noteGain = this.context.createGain()

      source.buffer = sampleBuffer
      source.loop = true
      source.playbackRate.value = Math.pow(2, (midi - nearestSampleMidi) / 12)

      noteGain.gain.setValueAtTime(0.0001, now)
      noteGain.gain.linearRampToValueAtTime(1, now + 0.02)
      noteGain.gain.exponentialRampToValueAtTime(0.58, now + 0.2)

      source.connect(noteGain)
      noteGain.connect(chordBus)
      source.start(now + index * 0.006)
      stopNodes.push(source)
    })

    if (stopNodes.length === 0) return null
    return { chordBus, stopNodes }
  }

  private createSynthesisHoldVoice(midiNotes: number[], volume: number, now: number): HoldChordVoice | null {
    if (midiNotes.length === 0) return null

    const chordBus = this.context.createGain()
    const toneFilter = this.context.createBiquadFilter()
    const stopNodes: Array<AudioBufferSourceNode | OscillatorNode> = []

    toneFilter.type = 'lowpass'
    toneFilter.Q.value = 1
    toneFilter.frequency.setValueAtTime(2200, now)
    toneFilter.frequency.exponentialRampToValueAtTime(1400, now + 0.35)

    chordBus.gain.setValueAtTime(0.0001, now)
    chordBus.gain.linearRampToValueAtTime((volume * 0.52) / Math.sqrt(midiNotes.length), now + 0.02)

    chordBus.connect(toneFilter)
    toneFilter.connect(this.outputGain)

    midiNotes.forEach((midi, index) => {
      const osc = this.context.createOscillator()
      const noteGain = this.context.createGain()

      osc.type = 'triangle'
      osc.frequency.value = midiToFrequency(midi)

      noteGain.gain.setValueAtTime(0.0001, now)
      noteGain.gain.linearRampToValueAtTime(1, now + 0.02)
      noteGain.gain.exponentialRampToValueAtTime(0.55, now + 0.2)

      osc.connect(noteGain)
      noteGain.connect(chordBus)
      osc.start(now + index * 0.008)
      stopNodes.push(osc)
    })

    return { chordBus, stopNodes }
  }

  private async ensureSamplesLoaded(): Promise<void> {
    if (this.sampleLoadPromise) {
      return this.sampleLoadPromise
    }

    this.sampleLoadPromise = (async () => {
      try {
        const loaded = new Map<number, AudioBuffer>()
        for (const [midi, url] of Object.entries(PIANO_SAMPLE_FILE_MAP)) {
          const response = await fetch(url)
          if (!response.ok) {
            throw new Error(`加载采样失败: ${url}, status=${response.status}`)
          }
          const arrayBuffer = await response.arrayBuffer()
          const decoded = await this.context.decodeAudioData(arrayBuffer.slice(0))
          loaded.set(Number(midi), decoded)
        }
        this.sampleBuffers = loaded
        console.log(`🎹 和弦采样加载完成: ${loaded.size} 个样本`)
      } catch (error) {
        console.warn('⚠️ 加载和弦采样失败，继续使用合成兜底:', error)
        this.sampleLoadPromise = null
      }
    })()

    return this.sampleLoadPromise
  }

  private getChordMidiNotes(chordName: string): number[] {
    const parsed = this.parseChordSymbol(chordName)
    if (!parsed) return []
    const baseMidi = 48 + parsed.rootSemitone
    return parsed.intervals.map((interval) => baseMidi + interval)
  }

  private parseChordSymbol(symbol: string): ParsedChord | null {
    const normalized = symbol.trim()
    if (!normalized) return null

    const mainChord = normalized.split('/')[0]
    const match = mainChord.match(/^([A-Ga-g])([#b]?)(.*)$/)
    if (!match) return null

    const root = `${match[1].toUpperCase()}${match[2] || ''}`
    const suffix = (match[3] || '').trim().toLowerCase()

    const rootMap: Record<string, number> = {
      C: 0, 'C#': 1, Db: 1,
      D: 2, 'D#': 3, Eb: 3,
      E: 4,
      F: 5, 'F#': 6, Gb: 6,
      G: 7, 'G#': 8, Ab: 8,
      A: 9, 'A#': 10, Bb: 10,
      B: 11,
    }

    const exactIntervals: Record<string, number[]> = {
      '': [0, 4, 7],
      m: [0, 3, 7],
      min: [0, 3, 7],
      '7': [0, 4, 7, 10],
      maj7: [0, 4, 7, 11],
      m7: [0, 3, 7, 10],
      min7: [0, 3, 7, 10],
      sus4: [0, 5, 7],
      sus2: [0, 2, 7],
      sus: [0, 5, 7],
      dim: [0, 3, 6],
      m7b5: [0, 3, 6, 10],
      dim7: [0, 3, 6, 9],
      '6': [0, 4, 7, 9],
      m6: [0, 3, 7, 9],
      add9: [0, 4, 7, 14],
    }

    let intervals = exactIntervals[suffix]
    if (!intervals) {
      if (suffix.startsWith('maj7')) intervals = exactIntervals.maj7
      else if (suffix.startsWith('m7b5')) intervals = exactIntervals.m7b5
      else if (suffix.startsWith('m7')) intervals = exactIntervals.m7
      else if (suffix.startsWith('m') && !suffix.startsWith('maj')) intervals = exactIntervals.m
      else if (suffix.startsWith('dim')) intervals = exactIntervals.dim
      else if (suffix.startsWith('sus2')) intervals = exactIntervals.sus2
      else if (suffix.startsWith('sus4') || suffix.startsWith('sus')) intervals = exactIntervals.sus4
      else if (suffix.startsWith('7')) intervals = exactIntervals['7']
      else intervals = exactIntervals['']
    }

    return {
      rootSemitone: rootMap[root] ?? 0,
      intervals,
    }
  }

  playMetronome(tempo: number = 120): void {
    const interval = 60 / tempo
    const now = this.context.currentTime

    const click = this.context.createOscillator()
    const clickGain = this.context.createGain()

    click.connect(clickGain)
    clickGain.connect(this.outputGain)

    click.frequency.value = 800
    click.type = 'square'

    clickGain.gain.setValueAtTime(0.3, now)
    clickGain.gain.exponentialRampToValueAtTime(0.01, now + Math.min(0.1, interval))

    click.start(now)
    click.stop(now + 0.1)
  }

  getSupportedChords(): string[] {
    return DEFAULT_SUPPORTED_CHORDS
  }

  isChordSupported(chordName: string): boolean {
    return this.parseChordSymbol(chordName) !== null
  }
}

/**
 * 音频上下文管理
 */
export class AudioManager {
  private static instance: AudioManager | null = null
  private audioContext: AudioContext | null = null
  private chordSynth: ChordSynth | null = null
  private isInitialized: boolean = false
  private chordOutputGainMultiplier: number = 1

  private constructor() {}

  static getInstance(): AudioManager {
    if (!AudioManager.instance) {
      AudioManager.instance = new AudioManager()
    }
    return AudioManager.instance
  }

  async initialize(): Promise<boolean> {
    if (this.isInitialized) return true

    try {
      this.audioContext = new (window.AudioContext || (window as any).webkitAudioContext)({
        latencyHint: 'interactive',
        sampleRate: 48000,
      })

      if (this.audioContext.state === 'suspended') {
        await this.audioContext.resume()
      }

      this.chordSynth = new ChordSynth(this.audioContext)
      this.chordSynth.setOutputGainMultiplier(this.chordOutputGainMultiplier)
      this.isInitialized = true

      console.log('🎵 音频上下文初始化成功')
      console.log(`🎵 音频基础延迟: ${(this.audioContext.baseLatency * 1000).toFixed(2)}ms`)
      console.log(`🎵 音频输出延迟: ${(this.audioContext.outputLatency ? this.audioContext.outputLatency * 1000 : 'N/A')}ms`)
      console.log(`🎵 采样率: ${this.audioContext.sampleRate}Hz`)
      return true
    } catch (error) {
      console.error('音频上下文初始化失败:', error)
      return false
    }
  }

  getChordSynth(): ChordSynth | null {
    return this.chordSynth
  }

  getAudioContext(): AudioContext | null {
    return this.audioContext
  }

  isReady(): boolean {
    return this.isInitialized && this.audioContext?.state === 'running'
  }

  setChordOutputGainMultiplier(multiplier: number): void {
    this.chordOutputGainMultiplier = clamp(multiplier, 0, 5)
    this.chordSynth?.setOutputGainMultiplier(this.chordOutputGainMultiplier)
  }

  getChordOutputGainMultiplier(): number {
    return this.chordOutputGainMultiplier
  }

  startChordHold(holdId: string, chordName: string, volume?: number): void {
    this.chordSynth?.startChordHold(holdId, chordName, volume)
  }

  stopChordHold(holdId: string, releaseSec?: number): void {
    this.chordSynth?.stopChordHold(holdId, releaseSec)
  }

  stopAllChordHolds(releaseSec?: number): void {
    this.chordSynth?.stopAllHolds(releaseSec)
  }

  destroy(): void {
    this.chordSynth?.stopAllHolds(0.05)
    if (this.audioContext) {
      this.audioContext.close()
      this.audioContext = null
      this.chordSynth = null
      this.isInitialized = false
    }
  }
}

/**
 * React Hook for audio management
 */
export const useAudio = () => {
  const audioManager = AudioManager.getInstance()

  const initializeAudio = async (): Promise<boolean> => {
    return await audioManager.initialize()
  }

  const playChord = (chordName: string, volume?: number, duration?: number): void => {
    const synth = audioManager.getChordSynth()
    if (synth) {
      synth.playChord(chordName, volume, duration)
    } else {
      console.warn('音频未初始化，请先调用 initializeAudio()')
    }
  }

  const isAudioReady = (): boolean => {
    return audioManager.isReady()
  }

  const setChordOutputGain = (multiplier: number): void => {
    audioManager.setChordOutputGainMultiplier(multiplier)
  }

  const startChordHold = (holdId: string, chordName: string, volume?: number): void => {
    audioManager.startChordHold(holdId, chordName, volume)
  }

  const stopChordHold = (holdId: string, releaseSec?: number): void => {
    audioManager.stopChordHold(holdId, releaseSec)
  }

  const stopAllChordHolds = (releaseSec?: number): void => {
    audioManager.stopAllChordHolds(releaseSec)
  }

  return {
    initializeAudio,
    playChord,
    isAudioReady,
    setChordOutputGain,
    startChordHold,
    stopChordHold,
    stopAllChordHolds,
    audioManager,
  }
}
