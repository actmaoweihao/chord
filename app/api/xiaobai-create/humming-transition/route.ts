import { execFile } from "child_process"
import { existsSync } from "fs"
import { mkdir, mkdtemp, rm } from "fs/promises"
import { tmpdir } from "os"
import path from "path"
import { promisify } from "util"
import { NextResponse } from "next/server"
import {
  concatenateIntroAndMelody,
  MELODY_DURATION_SECONDS,
  prepareMelodyAssetFile,
  readMelodyManifest,
  resolveMelodySelection,
} from "@/lib/melodyLibrary"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const execFileAsync = promisify(execFile)

const DEFAULT_SOURCE_FILE_NAME = "录音.mp3"
const TARGET_SECONDS = 10
const FINAL_TARGET_SECONDS = 30
const MIN_TRANSITION_SECONDS = 2
const MAX_TRANSITION_SECONDS = 5

interface GenerateRequestOptions {
  sourceFileName: string
  bpm: number
  melodyId: string | null
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

function formatSeconds(value: number): string {
  return value.toFixed(6)
}

function roundSeconds(value: number): number {
  return Number(value.toFixed(3))
}

function sanitizeSourceFileName(input: unknown): string {
  if (typeof input !== "string") {
    return DEFAULT_SOURCE_FILE_NAME
  }

  const trimmed = input.trim()
  if (!trimmed) {
    return DEFAULT_SOURCE_FILE_NAME
  }

  return path.basename(trimmed)
}

function sanitizeBpm(input: unknown): number {
  const fallback = 120
  if (typeof input !== "number" || !Number.isFinite(input)) {
    return fallback
  }

  return clamp(Math.round(input), 40, 220)
}

function sanitizeMelodyId(input: unknown): string | null {
  if (typeof input !== "string") {
    return null
  }

  const trimmed = input.trim()
  return trimmed || null
}

async function readRequestOptions(req: Request): Promise<GenerateRequestOptions> {
  const contentType = req.headers.get("content-type") || ""
  if (!contentType.includes("application/json")) {
    return {
      sourceFileName: DEFAULT_SOURCE_FILE_NAME,
      bpm: 120,
      melodyId: null,
    }
  }

  try {
    const body = (await req.json()) as {
      sourceFileName?: unknown
      bpm?: unknown
      melodyId?: unknown
    }
    return {
      sourceFileName: sanitizeSourceFileName(body.sourceFileName),
      bpm: sanitizeBpm(body.bpm),
      melodyId: sanitizeMelodyId(body.melodyId),
    }
  } catch {
    return {
      sourceFileName: DEFAULT_SOURCE_FILE_NAME,
      bpm: 120,
      melodyId: null,
    }
  }
}

async function runFfmpeg(args: string[]) {
  await execFileAsync("ffmpeg", args, {
    maxBuffer: 4 * 1024 * 1024,
  })
}

async function probeDurationSeconds(inputPath: string): Promise<number> {
  const { stdout } = await execFileAsync(
    "ffprobe",
    [
      "-v",
      "error",
      "-show_entries",
      "format=duration",
      "-of",
      "default=noprint_wrappers=1:nokey=1",
      inputPath,
    ],
    { maxBuffer: 1024 * 1024 },
  )

  const duration = Number(String(stdout).trim())
  if (!Number.isFinite(duration) || duration <= 0) {
    throw new Error("无法识别录音时长")
  }

  return duration
}

function createTimingPlan(sourceDurationSeconds: number) {
  const transitionSeconds = clamp(TARGET_SECONDS - sourceDurationSeconds, MIN_TRANSITION_SECONDS, MAX_TRANSITION_SECONDS)
  const hummingSeconds = TARGET_SECONDS - transitionSeconds

  return {
    hummingSeconds,
    transitionSeconds,
    totalSeconds: TARGET_SECONDS,
  }
}

async function normalizeHummingAudio(inputPath: string, outputPath: string, hummingSeconds: number) {
  const humDuration = formatSeconds(hummingSeconds)
  const fadeOutStart = formatSeconds(Math.max(0, hummingSeconds - 0.12))

  await runFfmpeg([
    "-y",
    "-i",
    inputPath,
    "-vn",
    "-af",
    [
      "aformat=sample_fmts=fltp",
      "aresample=44100",
      `atrim=0:${humDuration}`,
      `apad=pad_dur=${humDuration}`,
      `atrim=0:${humDuration}`,
      "highpass=f=70",
      "lowpass=f=7600",
      "acompressor=threshold=0.12:ratio=2.4:attack=12:release=120:makeup=1.4",
      "alimiter=limit=0.92:level_in=1",
      "afade=t=in:st=0:d=0.02",
      `afade=t=out:st=${fadeOutStart}:d=0.12`,
    ].join(","),
    "-ar",
    "44100",
    "-ac",
    "2",
    "-c:a",
    "pcm_s16le",
    outputPath,
  ])
}

function buildElectroTransitionInputs(transitionSeconds: number): string[] {
  const duration = formatSeconds(transitionSeconds)

  return [
    `aevalsrc=0.46*sin(2*PI*(48+88*exp(-24*(t-floor(t*2)/2)))*t)*exp(-12*(t-floor(t*2)/2)):d=${duration}:s=44100`,
    `aevalsrc=0.20*sin(2*PI*(55+55*(floor(t*2)-2*floor(t)))*t):d=${duration}:s=44100`,
    `aevalsrc=0.13*sin(2*PI*(220*exp(0.057762265*(floor(t*8)-8*floor(t))))*t):d=${duration}:s=44100`,
    `anoisesrc=color=white:d=${duration}:r=44100`,
    `aevalsrc=0.06*sin(2*PI*(320+620*t)*t):d=${duration}:s=44100`,
  ]
}

function buildElectroTransitionFilter(transitionSeconds: number): string {
  const sweepFadeOutStart = formatSeconds(Math.max(0, transitionSeconds - 0.4))
  const masterFadeOutStart = formatSeconds(Math.max(0, transitionSeconds - 0.22))

  return [
    "[0:a]volume=0.80[kick]",
    "[1:a]volume=0.45[bass]",
    "[2:a]tremolo=f=8:d=0.55[lead]",
    "[3:a]highpass=f=5000,tremolo=f=16:d=0.85,volume=0.04[hat]",
    `[4:a]afade=t=in:st=0:d=0.4,afade=t=out:st=${sweepFadeOutStart}:d=0.4[sweep]`,
    [
      "[kick][bass][lead][hat][sweep]amix=inputs=5:normalize=0",
      "acompressor=threshold=0.16:ratio=5:attack=5:release=70",
      "afade=t=in:st=0:d=0.03",
      `afade=t=out:st=${masterFadeOutStart}:d=0.22[out]`,
    ].join(","),
  ].join(";")
}

async function generateElectroTransition(outputPath: string, transitionSeconds: number) {
  const args = ["-y"]

  for (const input of buildElectroTransitionInputs(transitionSeconds)) {
    args.push("-f", "lavfi", "-i", input)
  }

  args.push(
    "-filter_complex",
    buildElectroTransitionFilter(transitionSeconds),
    "-map",
    "[out]",
    "-ar",
    "44100",
    "-ac",
    "2",
    "-c:a",
    "pcm_s16le",
    outputPath,
  )

  await runFfmpeg(args)
}

async function concatenateFinalAudio(hummingPath: string, transitionPath: string, outputPath: string) {
  await runFfmpeg([
    "-y",
    "-i",
    hummingPath,
    "-i",
    transitionPath,
    "-filter_complex",
    [
      "[0:a]volume=1.0[humming]",
      "[1:a]volume=0.92[transition]",
      [
        "[humming][transition]concat=n=2:v=0:a=1",
        "atrim=0:10",
        "asetpts=N/SR/TB",
        "acompressor=threshold=0.18:ratio=1.8:attack=18:release=140",
        "alimiter=limit=0.93:level_in=1[out]",
      ].join(","),
    ].join(";"),
    "-map",
    "[out]",
    "-ar",
    "44100",
    "-ac",
    "2",
    "-c:a",
    "libmp3lame",
    "-q:a",
    "2",
    outputPath,
  ])
}

export async function POST(req: Request) {
  let tempDir = ""

  try {
    const options = await readRequestOptions(req)
    const publicDir = path.join(process.cwd(), "public")
    const generatedDir = path.join(publicDir, "generated")
    const inputPath = path.join(publicDir, options.sourceFileName)

    if (!existsSync(inputPath)) {
      return NextResponse.json(
        {
          ok: false,
          error: `未找到输入音频文件: ${options.sourceFileName}`,
        },
        { status: 404 },
      )
    }

    const sourceDurationSeconds = await probeDurationSeconds(inputPath)
    const timing = createTimingPlan(sourceDurationSeconds)
    const warnings: string[] = []

    if (sourceDurationSeconds < 5 || sourceDurationSeconds > 8) {
      warnings.push("录音不在 5-8 秒范围内，已自动裁剪或补齐哼唱段以保证总长 10 秒。")
    }

    await mkdir(generatedDir, { recursive: true })
    tempDir = await mkdtemp(path.join(tmpdir(), "humming-transition-"))

    const hummingPath = path.join(tempDir, "humming-normalized.wav")
    const transitionPath = path.join(tempDir, "electro-transition.wav")
    const stamp = Date.now()
    const introFileName = `humming-transition-intro-${stamp}.mp3`
    const outputFileName = `humming-transition-full-${stamp}.mp3`
    const transitionFileName = `humming-transition-only-${stamp}.wav`
    const introOutputPath = path.join(generatedDir, introFileName)
    const outputPath = path.join(generatedDir, outputFileName)
    const publicTransitionPath = path.join(generatedDir, transitionFileName)

    await normalizeHummingAudio(inputPath, hummingPath, timing.hummingSeconds)
    await generateElectroTransition(transitionPath, timing.transitionSeconds)
    await concatenateFinalAudio(hummingPath, transitionPath, introOutputPath)

    const melodyManifest = await readMelodyManifest()
    const melodySelection = resolveMelodySelection(melodyManifest, {
      bpm: options.bpm,
      melodyId: options.melodyId,
      limit: 6,
    })
    if (options.melodyId && melodySelection.matchedBy !== "selected") {
      warnings.push("指定的旋律素材未命中，已自动回退到最接近 BPM 的旋律。")
    }
    const preparedMelody = await prepareMelodyAssetFile(melodySelection, options.bpm, tempDir)
    await concatenateIntroAndMelody(introOutputPath, preparedMelody.filePath, outputPath)

    await runFfmpeg([
      "-y",
      "-i",
      transitionPath,
      "-ar",
      "44100",
      "-ac",
      "2",
      "-c:a",
      "pcm_s16le",
      publicTransitionPath,
    ])

    const introDurationSeconds = await probeDurationSeconds(introOutputPath)
    const finalDurationSeconds = await probeDurationSeconds(outputPath)

    return NextResponse.json({
      ok: true,
      sourceUrl: `/${encodeURIComponent(options.sourceFileName)}`,
      outputUrl: `/generated/${outputFileName}`,
      introUrl: `/generated/${introFileName}`,
      transitionUrl: `/generated/${transitionFileName}`,
      sourceDurationSeconds: roundSeconds(sourceDurationSeconds),
      hummingDurationSeconds: roundSeconds(timing.hummingSeconds),
      transitionDurationSeconds: roundSeconds(timing.transitionSeconds),
      introDurationSeconds: roundSeconds(introDurationSeconds),
      melodyDurationSeconds: MELODY_DURATION_SECONDS,
      totalDurationSeconds: roundSeconds(finalDurationSeconds),
      targetDurationSeconds: FINAL_TARGET_SECONDS,
      introTargetDurationSeconds: TARGET_SECONDS,
      style: "electro",
      melody: {
        id: preparedMelody.asset.id,
        requestedBpm: options.bpm,
        selectedBpm: preparedMelody.asset.bpm,
        bpmDelta: melodySelection.bpmDelta,
        title: preparedMelody.asset.title,
        style: preparedMelody.asset.style,
        key: preparedMelody.asset.key,
        energy: preparedMelody.asset.energy,
        source: preparedMelody.source,
        matchedBy: melodySelection.matchedBy,
        ossUrl: preparedMelody.asset.ossUrl,
        localUrl: preparedMelody.asset.localUrl,
      },
      generatedAt: new Date().toISOString(),
      warnings,
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : "生成失败"

    return NextResponse.json(
      {
        ok: false,
        error: message,
      },
      { status: 500 },
    )
  } finally {
    if (tempDir) {
      await rm(tempDir, { recursive: true, force: true })
    }
  }
}
