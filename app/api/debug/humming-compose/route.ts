import { NextResponse } from "next/server"
import { tmpdir } from "os"
import path from "path"
import { mkdtemp, readFile, rm, writeFile } from "fs/promises"
import { resolveRainOssConfigFromEnv, uploadAudioToRainOss } from "@/lib/rainOss"
import { composeWithTemplate } from "@/lib/templateComposer"

export const runtime = "nodejs"

function toPositiveInt(input: string | undefined, fallback: number): number {
  const parsed = Number(input)
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback
  return Math.floor(parsed)
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function normalizeBeatLabel(input: string): string {
  return input.replace(/\s+/g, " ").trim()
}

function getExtensionFromFileName(name: string, fallback: string): string {
  const ext = path.extname(name || "").replace(".", "").trim().toLowerCase()
  return ext || fallback
}

function getContentTypeByExt(ext: string): string {
  if (ext === "wav") return "audio/wav"
  if (ext === "mp3") return "audio/mpeg"
  if (ext === "m4a") return "audio/mp4"
  if (ext === "ogg") return "audio/ogg"
  if (ext === "webm") return "audio/webm"
  return "application/octet-stream"
}

async function uploadLocalAudio(
  filePath: string,
  fileName: string,
  prefix: string,
): Promise<{ url?: string; warning?: string }> {
  const ossConfig = resolveRainOssConfigFromEnv()
  if (!ossConfig) {
    return {
      warning:
        "未检测到 OSS 环境变量，无法上传本地混音文件。请配置 RAIN_OSS_ENDPOINT / RAIN_OSS_ACCESS_KEY_ID / RAIN_OSS_SECRET_ACCESS_KEY。",
    }
  }

  const ext = getExtensionFromFileName(fileName, "mp3")
  const data = await readFile(filePath)
  const uploadFile = new File([new Uint8Array(data)], fileName, { type: getContentTypeByExt(ext) })
  const uploaded = await uploadAudioToRainOss(ossConfig, uploadFile, prefix)
  return { url: uploaded.url }
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url)
  const taskId = searchParams.get("taskId")?.trim()

  if (!taskId) {
    return NextResponse.json({ ok: false, error: "请提供 taskId" }, { status: 400 })
  }

  return NextResponse.json(
    {
      ok: false,
      error:
        "当前版本已改为本地同步模板编曲，不再创建异步 taskId。请直接调用 POST /api/debug/humming-compose 获取结果。",
      taskId,
    },
    { status: 410 },
  )
}

export async function POST(req: Request) {
  let tempDir = ""
  try {
    const formData = await req.formData()
    const hummingFile = formData.get("hummingFile") ?? formData.get("recordedFile")
    const beatFile = formData.get("beatFile") ?? formData.get("referenceFile")
    const rawBeatLabel = formData.get("beatLabel")
    const rawPrompt = formData.get("prompt")
    const rawBpm = formData.get("bpm")

    if (!(hummingFile instanceof File)) {
      return NextResponse.json({ ok: false, error: "请先上传哼唱音频" }, { status: 400 })
    }
    if (!(beatFile instanceof File)) {
      return NextResponse.json({ ok: false, error: "请先在 2 区选择一个当前 Beat" }, { status: 400 })
    }

    const ossConfig = resolveRainOssConfigFromEnv()
    if (!ossConfig) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "未检测到 OSS 环境变量，当前调试链路需要 OSS 回传可试听链接。请配置 RAIN_OSS_ENDPOINT / RAIN_OSS_ACCESS_KEY_ID / RAIN_OSS_SECRET_ACCESS_KEY。",
        },
        { status: 500 },
      )
    }

    const assets: {
      humming?: { fileName: string; url: string }
      beat?: { fileName: string; url: string }
      warnings: string[]
    } = { warnings: [] }

    const bpm = clamp(toPositiveInt(typeof rawBpm === "string" ? rawBpm : "", 110), 60, 180)
    const defaultPrompt =
      "将用户哼唱整理成约1分钟的流行段落，保留主旋律辨识度，补全和弦进行并叠加节拍。"
    const promptFromForm = typeof rawPrompt === "string" ? rawPrompt.trim() : ""
    const composePrompt = promptFromForm || defaultPrompt
    const beatLabel = typeof rawBeatLabel === "string" ? rawBeatLabel.trim() : ""

    const [hummingUpload, beatUpload] = await Promise.all([
      uploadAudioToRainOss(ossConfig, hummingFile, "api-debug/humming/input"),
      uploadAudioToRainOss(ossConfig, beatFile, "api-debug/beat/input"),
    ])

    assets.humming = { fileName: hummingFile.name, url: hummingUpload.url }
    assets.beat = { fileName: beatFile.name, url: beatUpload.url }

    tempDir = await mkdtemp(path.join(tmpdir(), "hum-template-compose-"))

    const hummingExt = getExtensionFromFileName(hummingFile.name, "webm")
    const beatExt = getExtensionFromFileName(beatFile.name, "wav")
    const hummingInputPath = path.join(tempDir, `humming-input.${hummingExt}`)
    const beatInputPath = path.join(tempDir, `beat-input.${beatExt}`)

    await Promise.all([
      writeFile(hummingInputPath, Buffer.from(await hummingFile.arrayBuffer())),
      writeFile(beatInputPath, Buffer.from(await beatFile.arrayBuffer())),
    ])

    const composed = await composeWithTemplate({
      hummingInputPath,
      beatInputPath,
      outputDir: tempDir,
      bpm,
      prompt: composePrompt,
      targetSeconds: 60,
    })

    const [tunedUpload, chordUpload, beatAlignedUpload, mixUpload] = await Promise.all([
      uploadLocalAudio(
        composed.files.tunedHummingPath,
        `humming-tuned-${Date.now()}.wav`,
        "api-debug/humming/output/tuned",
      ),
      uploadLocalAudio(
        composed.files.chordBedPath,
        `chord-bed-${Date.now()}.wav`,
        "api-debug/humming/output/chord",
      ),
      uploadLocalAudio(
        composed.files.beatAlignedPath,
        `beat-aligned-${Date.now()}.wav`,
        "api-debug/humming/output/beat",
      ),
      uploadLocalAudio(composed.files.mixedPath, `mix-final-${Date.now()}.mp3`, "api-debug/humming/output/mix"),
    ])

    const postMixWarnings: string[] = [...composed.warnings]
    ;[tunedUpload.warning, chordUpload.warning, beatAlignedUpload.warning, mixUpload.warning]
      .filter(Boolean)
      .forEach((warning) => {
        if (warning) postMixWarnings.push(warning)
      })

    return NextResponse.json({
      ok: true,
      pipelineVersion: "template-bpm-only-v2",
      requestId: `humdbg-${Date.now()}`,
      strictProfile: {
        targetSeconds: composed.targetSeconds,
        strictBeat: true,
        bpm: composed.bpm,
        durationControl: "template-pipeline",
      },
      assets,
      template: {
        ok: true,
        engine: "local-template-v1",
        key: composed.template.key,
        mode: composed.template.mode,
        style: composed.template.style,
        description: composed.template.description,
        promptUsed: composePrompt,
        arrangement: {
          bars: composed.arrangement.bars,
          beatsPerChord: composed.arrangement.beatsPerChord,
          progression: composed.arrangement.progression,
          previewEvents: composed.arrangement.events.slice(0, 24),
        },
      },
      postMix: {
        ok: Boolean(mixUpload.url),
        targetSeconds: composed.targetSeconds,
        beatLabel: normalizeBeatLabel(beatLabel || beatFile.name),
        tunedHummingUrl: tunedUpload.url,
        chordBedUrl: chordUpload.url,
        beatAlignedUrl: beatAlignedUpload.url,
        mixedAudioUrl: mixUpload.url,
        warnings: postMixWarnings,
      },
      debug: {
        templateSelectedBy: "bpm-only",
        templateStyle: composed.template.style,
        hasTemplate: true,
        hasPostMix: true,
      },
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : "未知错误"
    return NextResponse.json({ ok: false, error: `生成失败: ${message}` }, { status: 500 })
  } finally {
    if (tempDir) {
      await rm(tempDir, { recursive: true, force: true })
    }
  }
}
