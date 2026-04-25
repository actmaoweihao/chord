export type BeatPreset = {
  id: string
  name: string
  description: string
  kick: string
  snare: string
  hat: string
}

export const BEAT_PRESETS: BeatPreset[] = [
  {
    id: "8beat-basic",
    name: "8 Beat 基础咚次哒次",
    description: "流行歌常用稳定四拍，适合先测 BPM。",
    kick: "1000100010001000",
    snare: "0000100000001000",
    hat: "1010101010101010",
  },
  {
    id: "8beat-syncopated",
    name: "8 Beat 加反拍",
    description: "底鼓更活跃，带一点切分律动。",
    kick: "1000101010001010",
    snare: "0000100000001000",
    hat: "1010101010101010",
  },
  {
    id: "16beat-pop",
    name: "16 Beat 流行密集踩镲",
    description: "连续十六分踩镲，适合快一点的 groove。",
    kick: "1000100010101000",
    snare: "0000100000001000",
    hat: "1111111111111111",
  },
  {
    id: "four-on-floor",
    name: "Four On The Floor",
    description: "每拍都有底鼓，电子/舞曲感明显。",
    kick: "1000100010001000",
    snare: "0000100000001000",
    hat: "0010001000100010",
  },
  {
    id: "half-time",
    name: "Half Time 慢摇",
    description: "军鼓落在第三拍，节奏更松。",
    kick: "1000000010100000",
    snare: "0000000010000000",
    hat: "1010101010101010",
  },
  {
    id: "clap-test",
    name: "拍手测试 Click",
    description: "只保留清晰强拍，方便测试 BPM 检测。",
    kick: "1000100010001000",
    snare: "0000000000000000",
    hat: "0000000000000000",
  },
]

const SAMPLE_RATE = 44100

function renderKick(context: OfflineAudioContext, startTime: number) {
  const oscillator = context.createOscillator()
  const gain = context.createGain()

  oscillator.type = "sine"
  oscillator.frequency.setValueAtTime(150, startTime)
  oscillator.frequency.exponentialRampToValueAtTime(45, startTime + 0.12)
  gain.gain.setValueAtTime(0.9, startTime)
  gain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.22)

  oscillator.connect(gain)
  gain.connect(context.destination)
  oscillator.start(startTime)
  oscillator.stop(startTime + 0.24)
}

function renderNoiseHit(
  context: OfflineAudioContext,
  startTime: number,
  duration: number,
  filterFrequency: number,
  gainValue: number,
) {
  const noiseBuffer = context.createBuffer(1, Math.floor(SAMPLE_RATE * duration), SAMPLE_RATE)
  const data = noiseBuffer.getChannelData(0)

  for (let index = 0; index < data.length; index += 1) {
    data[index] = Math.random() * 2 - 1
  }

  const source = context.createBufferSource()
  const filter = context.createBiquadFilter()
  const gain = context.createGain()

  source.buffer = noiseBuffer
  filter.type = "highpass"
  filter.frequency.setValueAtTime(filterFrequency, startTime)
  gain.gain.setValueAtTime(gainValue, startTime)
  gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration)

  source.connect(filter)
  filter.connect(gain)
  gain.connect(context.destination)
  source.start(startTime)
  source.stop(startTime + duration)
}

function audioBufferToWav(buffer: AudioBuffer) {
  const channelData = buffer.getChannelData(0)
  const wavBuffer = new ArrayBuffer(44 + channelData.length * 2)
  const view = new DataView(wavBuffer)

  const writeString = (offset: number, value: string) => {
    for (let index = 0; index < value.length; index += 1) {
      view.setUint8(offset + index, value.charCodeAt(index))
    }
  }

  writeString(0, "RIFF")
  view.setUint32(4, 36 + channelData.length * 2, true)
  writeString(8, "WAVE")
  writeString(12, "fmt ")
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, buffer.sampleRate, true)
  view.setUint32(28, buffer.sampleRate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  writeString(36, "data")
  view.setUint32(40, channelData.length * 2, true)

  let offset = 44
  for (let index = 0; index < channelData.length; index += 1) {
    const sample = Math.max(-1, Math.min(1, channelData[index]))
    view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true)
    offset += 2
  }

  return wavBuffer
}

export async function renderPresetBeatToFile(preset: BeatPreset, bpm: number, bars: number) {
  const safeBpm = Math.max(40, Math.min(220, bpm))
  const safeBars = Math.max(1, Math.min(16, bars))
  const stepDurationSec = 60 / safeBpm / 4
  const totalSteps = safeBars * 16
  const durationSec = totalSteps * stepDurationSec
  const context = new OfflineAudioContext(1, Math.ceil(durationSec * SAMPLE_RATE), SAMPLE_RATE)

  for (let step = 0; step < totalSteps; step += 1) {
    const patternIndex = step % 16
    const startTime = step * stepDurationSec

    if (preset.kick[patternIndex] === "1") {
      renderKick(context, startTime)
    }
    if (preset.snare[patternIndex] === "1") {
      renderNoiseHit(context, startTime, 0.18, 900, 0.45)
    }
    if (preset.hat[patternIndex] === "1") {
      renderNoiseHit(context, startTime, 0.055, 7000, 0.18)
    }
  }

  const renderedBuffer = await context.startRendering()
  const wavBuffer = audioBufferToWav(renderedBuffer)
  const fileName = `${preset.id}-${safeBpm}bpm-${safeBars}bars.wav`

  return new File([wavBuffer], fileName, { type: "audio/wav" })
}
