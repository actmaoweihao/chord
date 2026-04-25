import { execFile } from "child_process"
import { existsSync } from "fs"
import { mkdir, readFile, writeFile } from "fs/promises"
import path from "path"
import { promisify } from "util"

import { resolveRainOssConfigFromEnv, uploadAudioToRainOss } from "@/lib/rainOss"

const execFileAsync = promisify(execFile)

export const MELODY_LIBRARY_COUNT = 50
export const MELODY_DURATION_SECONDS = 20
export const MELODY_MANIFEST_URL = "/data/melody-library.json"

const SAMPLE_RATE = "44100"
const GENERATED_MELODY_DIR = "generated/melody-library"
const MANIFEST_RELATIVE_PATH = path.join("data", "melody-library.json")
const BPM_START = 72
const BPM_STEP = 2
const SEMITONE_RATIO = 0.057762265

export interface MelodyAsset {
  id: string
  title: string
  bpm: number
  durationSeconds: number
  style: "electro-pop" | "future-bass" | "synthwave" | "lofi-electro" | "dance-hook"
  key: string
  energy: number
  localUrl?: string
  ossUrl?: string
  objectKey?: string
  createdAt: string
}

export interface MelodyManifest {
  version: string
  generatedAt: string
  count: number
  durationSeconds: number
  bpmRange: [number, number]
  assets: MelodyAsset[]
}

export interface MelodySelection {
  asset: MelodyAsset | null
  bpmDelta: number | null
  source: "manifest" | "fallback"
}

export interface MelodyLibrarySummary {
  count: number
  bpmRange: [number, number]
  generatedAt: string
}

export interface MelodyCandidate extends MelodyAsset {
  bpmDelta: number
  matchScore: number
}

export interface MelodySelectionOptions {
  bpm: number
  melodyId?: string | null
  limit?: number
  style?: MelodyAsset["style"] | null
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

function formatSeconds(value: number): string {
  return value.toFixed(6)
}

function getPublicDir(): string {
  return path.join(process.cwd(), "public")
}

function getGeneratedMelodyDir(): string {
  return path.join(getPublicDir(), GENERATED_MELODY_DIR)
}

function getManifestPath(): string {
  return path.join(getPublicDir(), MANIFEST_RELATIVE_PATH)
}

function getAudioContentType(fileName: string): string {
  return fileName.toLowerCase().endsWith(".wav") ? "audio/wav" : "audio/mpeg"
}

async function runFfmpeg(args: string[]) {
  await execFileAsync("ffmpeg", args, {
    maxBuffer: 4 * 1024 * 1024,
  })
}

async function downloadToFile(url: string, outputPath: string) {
  const response = await fetch(url)
  if (!response.ok) {
    throw new Error(`下载旋律素材失败(${response.status}): ${url}`)
  }

  await writeFile(outputPath, Buffer.from(await response.arrayBuffer()))
}

export function createMelodySpecs(count = MELODY_LIBRARY_COUNT): MelodyAsset[] {
  const styles: MelodyAsset["style"][] = ["electro-pop", "future-bass", "synthwave", "lofi-electro", "dance-hook"]
  const keys = ["C", "D", "E", "F", "G", "A"]

  return Array.from({ length: count }, (_, index) => {
    const bpm = BPM_START + index * BPM_STEP
    const style = styles[index % styles.length]
    const key = keys[index % keys.length]

    return {
      id: `melody-${String(index + 1).padStart(2, "0")}-${bpm}bpm`,
      title: `原创旋律 ${String(index + 1).padStart(2, "0")} / ${bpm} BPM`,
      bpm,
      durationSeconds: MELODY_DURATION_SECONDS,
      style,
      key,
      energy: Number((0.55 + (index % 10) * 0.04).toFixed(2)),
      createdAt: new Date(0).toISOString(),
    }
  })
}

function keyToRootFrequency(key: string, index: number): number {
  const roots: Record<string, number> = {
    C: 261.63,
    D: 293.66,
    E: 329.63,
    F: 349.23,
    G: 392,
    A: 440,
  }

  return (roots[key] || 261.63) * (index % 2 === 0 ? 1 : 0.5)
}

export async function renderMelodyAssetToFile(asset: MelodyAsset, outputPath: string) {
  const indexMatch = asset.id.match(/melody-(\d+)/)
  const index = indexMatch ? Number(indexMatch[1]) - 1 : 0
  const duration = formatSeconds(asset.durationSeconds)
  const step = formatSeconds((60 / asset.bpm) / 2)
  const bar = formatSeconds((60 / asset.bpm) * 4)
  const root = keyToRootFrequency(asset.key, index)
  const leadRoot = formatSeconds(root)
  const bassRoot = formatSeconds(root / 4)
  const padRoot = formatSeconds(root / 2)
  const phase = index % 7
  const tremolo = clamp(asset.bpm / 15, 5, 12).toFixed(3)
  const fadeOutStart = formatSeconds(Math.max(0, asset.durationSeconds - 1.2))
  const leadStep = `mod(floor(t/${step})+${phase}\\,6)`
  const bassStep = `mod(floor(t/${bar})+${phase}\\,2)`
  const sparkleStep = `mod(floor(t/${step})+${phase + 3}\\,6)`

  const leadExpr =
    `aevalsrc=0.15*sin(2*PI*(${leadRoot}*exp(${SEMITONE_RATIO}*(2*${leadStep})))*t)` +
    `*(0.62+0.38*sin(2*PI*${tremolo}*t)):d=${duration}:s=${SAMPLE_RATE}`
  const padExpr =
    `aevalsrc=0.07*(sin(2*PI*${padRoot}*t)+sin(2*PI*${padRoot}*1.5*t)+sin(2*PI*${padRoot}*2*t))` +
    `*(0.75+0.25*sin(2*PI*0.08*t)):d=${duration}:s=${SAMPLE_RATE}`
  const bassExpr =
    `aevalsrc=0.12*sin(2*PI*(${bassRoot}*exp(${SEMITONE_RATIO}*(7*${bassStep})))*t)` +
    `*(0.82+0.18*sin(2*PI*${(asset.bpm / 60).toFixed(3)}*t)):d=${duration}:s=${SAMPLE_RATE}`
  const sparkleExpr =
    `aevalsrc=0.045*sin(2*PI*(${(root * 2).toFixed(6)}*exp(${SEMITONE_RATIO}*(2*${sparkleStep})))*t)` +
    `:d=${duration}:s=${SAMPLE_RATE}`
  const sweepExpr = `aevalsrc=0.035*sin(2*PI*(220+360*t/${duration})*t):d=${duration}:s=${SAMPLE_RATE}`

  await runFfmpeg([
    "-y",
    "-f",
    "lavfi",
    "-i",
    leadExpr,
    "-f",
    "lavfi",
    "-i",
    padExpr,
    "-f",
    "lavfi",
    "-i",
    bassExpr,
    "-f",
    "lavfi",
    "-i",
    sparkleExpr,
    "-f",
    "lavfi",
    "-i",
    sweepExpr,
    "-filter_complex",
    [
      "[0:a]lowpass=f=4200,volume=0.92[lead]",
      "[1:a]lowpass=f=2600,volume=0.78[pad]",
      "[2:a]lowpass=f=360,volume=0.86[bass]",
      "[3:a]highpass=f=1200,tremolo=f=8:d=0.55,volume=0.42[sparkle]",
      `[4:a]afade=t=in:st=0:d=2,afade=t=out:st=${fadeOutStart}:d=1.2,volume=0.35[sweep]`,
      [
        "[lead][pad][bass][sparkle][sweep]amix=inputs=5:normalize=0",
        "acompressor=threshold=0.18:ratio=4:attack=8:release=110",
        "afade=t=in:st=0:d=0.35",
        `afade=t=out:st=${fadeOutStart}:d=1.2`,
        "loudnorm=I=-17:TP=-1.5:LRA=10[out]",
      ].join(","),
    ].join(";"),
    "-map",
    "[out]",
    "-t",
    String(asset.durationSeconds),
    "-ar",
    SAMPLE_RATE,
    "-ac",
    "2",
    "-c:a",
    "libmp3lame",
    "-b:a",
    "192k",
    outputPath,
  ])
}

export async function readMelodyManifest(): Promise<MelodyManifest | null> {
  const manifestPath = getManifestPath()
  if (!existsSync(manifestPath)) {
    return null
  }

  try {
    const raw = await readFile(manifestPath, "utf8")
    const parsed = JSON.parse(raw) as MelodyManifest
    if (!Array.isArray(parsed.assets) || parsed.assets.length === 0) {
      return null
    }
    return parsed
  } catch {
    return null
  }
}

export async function writeMelodyManifest(assets: MelodyAsset[]): Promise<MelodyManifest> {
  const bpmValues = assets.map((asset) => asset.bpm)
  const manifest: MelodyManifest = {
    version: "melody-library-v1",
    generatedAt: new Date().toISOString(),
    count: assets.length,
    durationSeconds: MELODY_DURATION_SECONDS,
    bpmRange: [Math.min(...bpmValues), Math.max(...bpmValues)],
    assets,
  }

  await mkdir(path.dirname(getManifestPath()), { recursive: true })
  await writeFile(getManifestPath(), `${JSON.stringify(manifest, null, 2)}\n`, "utf8")
  return manifest
}

export function getMelodyLibrarySummary(manifest: MelodyManifest | null): MelodyLibrarySummary | null {
  if (!manifest || !Array.isArray(manifest.assets) || manifest.assets.length === 0) {
    return null
  }

  return {
    count: manifest.count,
    bpmRange: manifest.bpmRange,
    generatedAt: manifest.generatedAt,
  }
}

export function findMelodyAssetById(manifest: MelodyManifest | null, melodyId: string | null | undefined): MelodyAsset | null {
  const safeId = typeof melodyId === "string" ? melodyId.trim() : ""
  if (!safeId || !manifest?.assets?.length) {
    return null
  }

  return manifest.assets.find((asset) => asset.id === safeId) || null
}

function createMelodyMatchScore(asset: MelodyAsset, requestedBpm: number, preferredStyle?: MelodyAsset["style"] | null): number {
  const bpmDelta = Math.abs(asset.bpm - requestedBpm)
  const stylePenalty = preferredStyle && asset.style !== preferredStyle ? 2.5 : 0
  return Number((bpmDelta + stylePenalty).toFixed(3))
}

export function listClosestMelodies(
  manifest: MelodyManifest | null,
  { bpm, limit = 6, style = null }: Omit<MelodySelectionOptions, "melodyId">,
): MelodyCandidate[] {
  const safeBpm = clamp(Math.round(bpm), 40, 220)
  const safeLimit = clamp(Math.round(limit), 1, 12)
  const assets = manifest?.assets || []

  return [...assets]
    .map((asset) => ({
      ...asset,
      bpmDelta: Math.abs(asset.bpm - safeBpm),
      matchScore: createMelodyMatchScore(asset, safeBpm, style),
    }))
    .sort((left, right) => {
      if (left.matchScore !== right.matchScore) {
        return left.matchScore - right.matchScore
      }
      if (left.bpmDelta !== right.bpmDelta) {
        return left.bpmDelta - right.bpmDelta
      }
      return left.bpm - right.bpm
    })
    .slice(0, safeLimit)
}

export function selectClosestMelody(manifest: MelodyManifest | null, bpm: number): MelodySelection {
  const candidates = listClosestMelodies(manifest, { bpm, limit: 1 })
  if (candidates.length === 0) {
    return {
      asset: null,
      bpmDelta: null,
      source: "fallback",
    }
  }
  const asset = candidates[0]

  return {
    asset,
    bpmDelta: asset.bpmDelta,
    source: "manifest",
  }
}

export function resolveMelodySelection(
  manifest: MelodyManifest | null,
  options: MelodySelectionOptions,
): MelodySelection & {
  matchedBy: "selected" | "nearest" | "fallback"
  candidates: MelodyCandidate[]
} {
  const candidates = listClosestMelodies(manifest, options)
  const selectedAsset = findMelodyAssetById(manifest, options.melodyId)

  if (selectedAsset) {
    return {
      asset: selectedAsset,
      bpmDelta: Math.abs(selectedAsset.bpm - clamp(Math.round(options.bpm), 40, 220)),
      source: "manifest",
      matchedBy: "selected",
      candidates,
    }
  }

  const nearest = selectClosestMelody(manifest, options.bpm)
  if (nearest.asset) {
    return {
      ...nearest,
      matchedBy: "nearest",
      candidates,
    }
  }

  return {
    asset: null,
    bpmDelta: null,
    source: "fallback",
    matchedBy: "fallback",
    candidates,
  }
}

export async function prepareMelodyAssetFile(
  selection: MelodySelection,
  requestedBpm: number,
  outputDir: string,
): Promise<{ filePath: string; asset: MelodyAsset; source: MelodySelection["source"] }> {
  if (selection.asset) {
    const asset = selection.asset
    const outputPath = path.join(outputDir, `${asset.id}.mp3`)

    if (asset.ossUrl) {
      await downloadToFile(asset.ossUrl, outputPath)
      return { filePath: outputPath, asset, source: selection.source }
    }

    if (asset.localUrl) {
      const localPath = path.join(getPublicDir(), asset.localUrl.replace(/^\//, ""))
      if (existsSync(localPath)) {
        return { filePath: localPath, asset, source: selection.source }
      }
    }
  }

  const fallbackAsset: MelodyAsset = {
    ...createMelodySpecs(1)[0],
    id: `melody-fallback-${Math.round(requestedBpm)}bpm`,
    title: `临时旋律 / ${Math.round(requestedBpm)} BPM`,
    bpm: clamp(Math.round(requestedBpm), 40, 220),
    createdAt: new Date().toISOString(),
  }
  const fallbackPath = path.join(outputDir, `${fallbackAsset.id}.mp3`)
  await renderMelodyAssetToFile(fallbackAsset, fallbackPath)
  return { filePath: fallbackPath, asset: fallbackAsset, source: "fallback" }
}

export async function concatenateIntroAndMelody(
  introPath: string,
  melodyPath: string,
  outputPath: string,
  introSeconds = 10,
  melodySeconds = MELODY_DURATION_SECONDS,
) {
  const introEnd = formatSeconds(introSeconds)
  const melodyDuration = formatSeconds(melodySeconds)
  const totalDuration = formatSeconds(introSeconds + melodySeconds)

  await runFfmpeg([
    "-y",
    "-i",
    introPath,
    "-i",
    melodyPath,
    "-filter_complex",
    [
      `[0:a]atrim=0:${introEnd},asetpts=PTS-STARTPTS,afade=t=out:st=9.55:d=0.45[intro]`,
      `[1:a]atrim=0:${melodyDuration},asetpts=PTS-STARTPTS,afade=t=in:st=0:d=0.45,afade=t=out:st=18.9:d=1.1[melody]`,
      [
        "[intro][melody]concat=n=2:v=0:a=1",
        `atrim=0:${totalDuration}`,
        "asetpts=N/SR/TB",
        "loudnorm=I=-16:TP=-1.5:LRA=11[out]",
      ].join(","),
    ].join(";"),
    "-map",
    "[out]",
    "-ar",
    SAMPLE_RATE,
    "-ac",
    "2",
    "-c:a",
    "libmp3lame",
    "-b:a",
    "192k",
    outputPath,
  ])
}

export async function seedMelodyLibraryToOss(): Promise<MelodyManifest> {
  const ossConfig = resolveRainOssConfigFromEnv()
  if (!ossConfig) {
    throw new Error("未检测到 OSS 环境变量，无法上传 50 首旋律素材。")
  }

  const generatedDir = getGeneratedMelodyDir()
  await mkdir(generatedDir, { recursive: true })

  const seededAssets: MelodyAsset[] = []
  for (const spec of createMelodySpecs()) {
    const fileName = `${spec.id}.mp3`
    const filePath = path.join(generatedDir, fileName)

    await renderMelodyAssetToFile(spec, filePath)
    const data = await readFile(filePath)
    const file = new File([new Uint8Array(data)], fileName, {
      type: getAudioContentType(fileName),
    })
    const uploaded = await uploadAudioToRainOss(ossConfig, file, "xiaobai-create/melody-library")

    seededAssets.push({
      ...spec,
      localUrl: `/${GENERATED_MELODY_DIR}/${fileName}`.replace(/\\/g, "/"),
      ossUrl: uploaded.url,
      objectKey: uploaded.objectKey,
      createdAt: new Date().toISOString(),
    })
  }

  return writeMelodyManifest(seededAssets)
}
