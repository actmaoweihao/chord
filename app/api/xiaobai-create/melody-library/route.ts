import { NextResponse } from "next/server"

import {
  findMelodyAssetById,
  getMelodyLibrarySummary,
  listClosestMelodies,
  readMelodyManifest,
  seedMelodyLibraryToOss,
} from "@/lib/melodyLibrary"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

function readNumericSearchParam(searchParams: URLSearchParams, key: string): number | null {
  const rawValue = searchParams.get(key)
  if (!rawValue) {
    return null
  }

  const parsed = Number(rawValue)
  return Number.isFinite(parsed) ? parsed : null
}

export async function GET(request: Request) {
  const manifest = await readMelodyManifest()
  const searchParams = new URL(request.url).searchParams
  const bpm = readNumericSearchParam(searchParams, "bpm")
  const limit = readNumericSearchParam(searchParams, "limit")
  const melodyId = searchParams.get("melodyId")
  const summary = getMelodyLibrarySummary(manifest)
  const recommendedAssets =
    bpm === null ? [] : listClosestMelodies(manifest, { bpm, limit: limit ?? 6 }).map((asset) => ({ ...asset }))
  const selectedBaseAsset = findMelodyAssetById(manifest, melodyId)
  const selectedAsset =
    bpm === null || !selectedBaseAsset
      ? null
      : {
          ...selectedBaseAsset,
          bpmDelta: Math.abs(selectedBaseAsset.bpm - Math.round(bpm)),
          matchScore: Math.abs(selectedBaseAsset.bpm - Math.round(bpm)),
        }

  return NextResponse.json({
    ok: true,
    manifest: summary,
    hasLibrary: Boolean(summary),
    recommendedAssets,
    selectedAsset,
  })
}

export async function POST() {
  try {
    const manifest = await seedMelodyLibraryToOss()

    return NextResponse.json({
      ok: true,
      manifest,
    })
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "旋律素材库初始化失败",
      },
      { status: 500 },
    )
  }
}
