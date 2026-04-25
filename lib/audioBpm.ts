export type BpmCandidate = {
  bpm: number
  score: number
}

export type BpmAnalysisResult = {
  bpm: number | null
  confidence: number
  durationSec: number
  sampleRate: number
  peakCount: number
  averageIntervalSec: number | null
  candidates: BpmCandidate[]
}

const MIN_BPM = 60
const MAX_BPM = 200
const DEFAULT_PREFERRED_MIN_BPM = 70
const DEFAULT_PREFERRED_MAX_BPM = 120

function normalizeBpm(bpm: number) {
  let normalized = bpm
  while (normalized < MIN_BPM) normalized *= 2
  while (normalized > MAX_BPM) normalized /= 2
  return normalized
}

function median(values: number[]) {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  if (sorted.length % 2 === 1) return sorted[middle]
  return (sorted[middle - 1] + sorted[middle]) / 2
}

export function analyzeAudioBuffer(buffer: AudioBuffer): BpmAnalysisResult {
  const sampleRate = buffer.sampleRate
  const durationSec = buffer.duration
  const frameSize = 1024
  const hopSize = 512
  const channelCount = buffer.numberOfChannels
  const channelData = Array.from({ length: channelCount }, (_, index) => buffer.getChannelData(index))
  const frameCount = Math.max(0, Math.floor((buffer.length - frameSize) / hopSize))
  const energies: number[] = []

  for (let frame = 0; frame < frameCount; frame += 1) {
    const start = frame * hopSize
    let sum = 0

    for (let offset = 0; offset < frameSize; offset += 1) {
      let sample = 0
      for (let channel = 0; channel < channelCount; channel += 1) {
        sample += channelData[channel][start + offset] ?? 0
      }
      sample /= channelCount
      sum += sample * sample
    }

    energies.push(Math.sqrt(sum / frameSize))
  }

  const onsetStrengths = energies.map((energy, index) => {
    if (index === 0) return 0
    return Math.max(0, energy - energies[index - 1])
  })
  const baseline = median(onsetStrengths)
  const average =
    onsetStrengths.reduce((sum, value) => sum + value, 0) / Math.max(1, onsetStrengths.length)
  const variance =
    onsetStrengths.reduce((sum, value) => sum + (value - average) ** 2, 0) /
    Math.max(1, onsetStrengths.length)
  const threshold = Math.max(baseline * 3, average + Math.sqrt(variance) * 1.15, 0.01)
  const minPeakDistanceFrames = Math.max(1, Math.round((0.18 * sampleRate) / hopSize))
  const peaks: Array<{ timeSec: number; strength: number }> = []

  for (let index = 1; index < onsetStrengths.length - 1; index += 1) {
    const strength = onsetStrengths[index]
    const isLocalPeak = strength > onsetStrengths[index - 1] && strength >= onsetStrengths[index + 1]
    const farEnough =
      peaks.length === 0 ||
      index -
        Math.round((peaks[peaks.length - 1].timeSec * sampleRate) / hopSize) >=
          minPeakDistanceFrames

    if (strength >= threshold && isLocalPeak && farEnough) {
      peaks.push({ timeSec: (index * hopSize) / sampleRate, strength })
    } else if (strength >= threshold && isLocalPeak && peaks.length > 0) {
      const previousPeak = peaks[peaks.length - 1]
      if (strength > previousPeak.strength) {
        previousPeak.timeSec = (index * hopSize) / sampleRate
        previousPeak.strength = strength
      }
    }
  }

  const histogram = new Map<number, number>()
  const intervals: number[] = []

  for (let start = 0; start < peaks.length; start += 1) {
    for (let end = start + 1; end < peaks.length; end += 1) {
      const intervalSec = peaks[end].timeSec - peaks[start].timeSec
      if (intervalSec < 0.3) continue
      if (intervalSec > 2.2) break

      const normalizedBpm = normalizeBpm(60 / intervalSec)
      if (normalizedBpm < MIN_BPM || normalizedBpm > MAX_BPM) continue

      const bpmBin = Math.round(normalizedBpm)
      const weight =
        Math.min(peaks[start].strength, peaks[end].strength) / Math.max(0.001, intervalSec)
      histogram.set(bpmBin, (histogram.get(bpmBin) ?? 0) + weight)
      intervals.push(60 / normalizedBpm)
    }
  }

  const candidates = Array.from(histogram.entries())
    .map(([bpm, score]) => ({ bpm, score }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 5)

  const topScore = candidates[0]?.score ?? 0
  const totalScore = candidates.reduce((sum, item) => sum + item.score, 0)
  const confidence =
    topScore > 0
      ? Math.min(0.99, topScore / Math.max(topScore, totalScore) + Math.min(0.25, peaks.length / 80))
      : 0

  return {
    bpm: candidates[0]?.bpm ?? null,
    confidence,
    durationSec,
    sampleRate,
    peakCount: peaks.length,
    averageIntervalSec:
      intervals.length > 0
        ? intervals.reduce((sum, value) => sum + value, 0) / intervals.length
        : null,
    candidates,
  }
}

export async function analyzeAudioBlob(blob: Blob): Promise<BpmAnalysisResult> {
  const audioContext = new AudioContext()
  try {
    const arrayBuffer = await blob.arrayBuffer()
    const audioBuffer = await audioContext.decodeAudioData(arrayBuffer)
    return analyzeAudioBuffer(audioBuffer)
  } finally {
    await audioContext.close()
  }
}

export function pickPreferredBpm(
  result: Pick<BpmAnalysisResult, "bpm" | "candidates">,
  options?: { minBpm?: number; maxBpm?: number; fallback?: number | null },
) {
  const minBpm = options?.minBpm ?? DEFAULT_PREFERRED_MIN_BPM
  const maxBpm = options?.maxBpm ?? DEFAULT_PREFERRED_MAX_BPM

  const inRangeTopCandidate = result.candidates.find(
    (candidate) => candidate.bpm >= minBpm && candidate.bpm <= maxBpm,
  )
  if (inRangeTopCandidate) {
    return inRangeTopCandidate.bpm
  }

  if (typeof result.bpm === "number" && Number.isFinite(result.bpm)) {
    return result.bpm
  }

  if (result.candidates.length > 0) {
    return result.candidates[0].bpm
  }

  if (typeof options?.fallback === "number" && Number.isFinite(options.fallback)) {
    return options.fallback
  }

  return null
}
