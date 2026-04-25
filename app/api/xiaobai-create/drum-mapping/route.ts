import { NextResponse } from "next/server"

export interface DrumPattern {
  id: string
  name: string
  style: string
  targetBpm: number
  bpmRange: [number, number]
  description: string
}

const DRUM_PATTERN_LIBRARY: DrumPattern[] = [
  {
    id: "drum-pop-01",
    name: "轻快流行 8-beat",
    style: "Pop",
    targetBpm: 96,
    bpmRange: [88, 104],
    description: "适合轻快演唱，底鼓稳定、军鼓清晰。",
  },
  {
    id: "drum-funk-01",
    name: "律动 Funk Groove",
    style: "Funk",
    targetBpm: 102,
    bpmRange: [96, 112],
    description: "切分更明显，适合有律动感的段落。",
  },
  {
    id: "drum-ballad-01",
    name: "抒情慢板",
    style: "Ballad",
    targetBpm: 76,
    bpmRange: [66, 86],
    description: "鼓点更稀疏，适合抒情段落。",
  },
  {
    id: "drum-dance-01",
    name: "电子舞曲 Four-on-floor",
    style: "Dance",
    targetBpm: 124,
    bpmRange: [116, 132],
    description: "四踩地板底鼓，适合强节奏推进。",
  },
]

function getPatternScore(pattern: DrumPattern, bpm: number): number {
  const distance = Math.abs(pattern.targetBpm - bpm)
  const inRangeBonus = bpm >= pattern.bpmRange[0] && bpm <= pattern.bpmRange[1] ? -8 : 0
  return distance + inRangeBonus
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { bpm?: unknown }
    const bpm = typeof body.bpm === "number" && Number.isFinite(body.bpm) ? Math.round(body.bpm) : null

    if (bpm === null || bpm <= 0) {
      return NextResponse.json({ message: "bpm 参数无效" }, { status: 400 })
    }

    const sorted = [...DRUM_PATTERN_LIBRARY].sort((a, b) => getPatternScore(a, bpm) - getPatternScore(b, bpm))

    return NextResponse.json({
      bpm,
      matched: sorted[0],
      alternatives: sorted.slice(1, 3),
      matchedBy: "mock-db",
    })
  } catch (error) {
    console.error("drum mapping error:", error)
    return NextResponse.json({ message: "服务器错误" }, { status: 500 })
  }
}
