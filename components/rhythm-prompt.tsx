"use client"

import { useMemo } from "react"
import type { V2GameTimeline, V2GameEvent } from "@/lib/songData"

/**
 * 节拍提示数据
 */
interface BeatPrompt {
  beatIndex: number      // 拍子序号（0-3，表示4/4拍中的第几拍）
  hasEvent: boolean      // 是否有事件（和弦）
  chord?: string        // 和弦名称
  actionSignal?: number // 动作信号（1-6）
}

/**
 * 歌词行数据（按sequence分组后的一行歌词）
 */
interface LyricLine {
  sequence: string          // 行号，如 "001", "002"
  events: V2GameEvent[]    // 该行包含的所有事件
  startTime: number        // 该行开始时间（第一个事件的时间）
  endTime: number          // 该行结束时间（最后一个事件的时间）
}

interface RhythmPromptProps {
  timeline: V2GameTimeline | null
  currentTime: number      // 当前游戏时间（秒）
}

/**
 * 动作图标映射（复用game-screen-v2.tsx的定义）
 */
const actionIconMapping = {
  1: { icon: '↖', label: '点左脚', color: 'text-red-400' },
  2: { icon: '↗', label: '点右脚', color: 'text-blue-400' },
  3: { icon: '⬅', label: '踏左脚', color: 'text-purple-400' },
  4: { icon: '➡', label: '踏右脚', color: 'text-green-400' },
  5: { icon: '↙', label: '跺左脚', color: 'text-indigo-400' },
  6: { icon: '↘', label: '跺右脚', color: 'text-teal-400' },
}

/**
 * 节奏提示系统组件
 * 功能：
 * - 显示当前歌词行的节拍提示
 * - 显示和弦 + 动作图标
 * - 节拍点根据BPM同步闪烁
 */
export function RhythmPrompt({ timeline, currentTime }: RhythmPromptProps) {
  // 将事件按sequence分组为歌词行
  const lyricLines = useMemo<LyricLine[]>(() => {
    if (!timeline) return []

    // 按sequence分组
    const lineMap = new Map<string, V2GameEvent[]>()

    timeline.events.forEach(event => {
      const sequence = event.lyricSequence
      if (!lineMap.has(sequence)) {
        lineMap.set(sequence, [])
      }
      lineMap.get(sequence)!.push(event)
    })

    // 转换为LyricLine数组
    const lines: LyricLine[] = Array.from(lineMap.entries()).map(([sequence, events]) => {
      // 按时间排序
      events.sort((a, b) => a.triggerTime - b.triggerTime)

      return {
        sequence,
        events,
        startTime: events[0].triggerTime,
        endTime: events[events.length - 1].triggerTime,
      }
    })

    // 按sequence排序
    lines.sort((a, b) => a.sequence.localeCompare(b.sequence))

    return lines
  }, [timeline])

  // 查找当前应该高亮的行
  const currentLineIndex = useMemo(() => {
    const currentTimeMs = currentTime * 1000

    // 查找当前时间对应的歌词行
    // 考虑一个宽松的判定窗口（提前500ms高亮）
    const advanceTime = 500
    const targetTime = currentTimeMs + advanceTime

    for (let i = 0; i < lyricLines.length; i++) {
      const line = lyricLines[i]
      // 如果当前时间在这一行的时间范围内，或者接近开始时间
      if (targetTime >= line.startTime && currentTimeMs <= line.endTime + 1000) {
        return i
      }
    }

    // 如果没有精确匹配，找最近的未来行
    for (let i = 0; i < lyricLines.length; i++) {
      if (lyricLines[i].startTime > currentTimeMs) {
        return Math.max(0, i - 1) // 返回前一行
      }
    }

    // 默认返回最后一行
    return lyricLines.length - 1
  }, [lyricLines, currentTime])

  // 计算每拍的时长（毫秒）
  const beatDuration = useMemo(() => {
    if (!timeline) return 500
    return (60 / timeline.bpm) * 1000 // 例如：BPM=120，则每拍500ms
  }, [timeline])

  // 获取当前行的所有事件
  const currentLineEvents = useMemo<V2GameEvent[]>(() => {
    if (currentLineIndex < 0 || currentLineIndex >= lyricLines.length) {
      return []
    }
    return lyricLines[currentLineIndex].events
  }, [lyricLines, currentLineIndex])

  // 生成节拍提示数组（4/4拍，每小节4拍）
  const beatPrompts = useMemo<BeatPrompt[]>(() => {
    if (currentLineEvents.length === 0) {
      // 默认返回4个空拍
      return Array.from({ length: 4 }, (_, i) => ({
        beatIndex: i,
        hasEvent: false,
      }))
    }

    // 获取该行的起始小节和结束小节
    const firstEvent = currentLineEvents[0]
    const lastEvent = currentLineEvents[currentLineEvents.length - 1]
    const startBar = firstEvent.barNumber
    const endBar = lastEvent.barNumber

    // 计算总拍数（跨小节）
    const totalBeats = (endBar - startBar + 1) * 4

    // 初始化节拍数组
    const prompts: BeatPrompt[] = Array.from({ length: totalBeats }, (_, i) => ({
      beatIndex: i,
      hasEvent: false,
    }))

    // 填充事件到对应的拍子位置
    currentLineEvents.forEach(event => {
      // 计算该事件在节拍数组中的位置
      const beatPosition = (event.barNumber - startBar) * 4 + event.beatOffset
      if (beatPosition >= 0 && beatPosition < totalBeats) {
        prompts[beatPosition] = {
          beatIndex: beatPosition,
          hasEvent: true,
          chord: event.chord,
          actionSignal: event.actionSignal,
        }
      }
    })

    return prompts
  }, [currentLineEvents])

  // 如果没有时间轴或没有节拍提示，不显示
  if (!timeline || beatPrompts.length === 0) {
    return null
  }

  return (
    <div className="flex items-center justify-center gap-2 py-3 px-4 bg-black/20 backdrop-blur-sm border-b border-white/5">
      <div className="flex items-center gap-1 flex-wrap justify-center max-w-4xl">
        {beatPrompts.map((beat, index) => {
          if (beat.hasEvent && beat.chord && beat.actionSignal) {
            // 有和弦事件：显示 [和弦 + 图标]
            const actionInfo = actionIconMapping[beat.actionSignal as keyof typeof actionIconMapping]

            return (
              <div
                key={`beat-${index}`}
                className="flex items-center gap-1 px-2 py-1 rounded-md bg-white/10 border border-white/20"
              >
                <span className="text-sm font-bold text-yellow-300">{beat.chord}</span>
                <span className={`text-lg font-black ${actionInfo.color}`}>
                  {actionInfo.icon}
                </span>
              </div>
            )
          } else {
            // 空拍：显示节拍点 ·
            return (
              <span
                key={`beat-${index}`}
                className="inline-flex items-center justify-center w-6 h-6"
              >
                <span
                  className="inline-block w-2 h-2 bg-blue-400 rounded-full animate-pulse-beat"
                  style={{
                    animationDuration: `${beatDuration}ms`,
                    animationDelay: `${(index % 4) * (beatDuration / 4)}ms`,
                  }}
                >
                  ·
                </span>
              </span>
            )
          }
        })}
      </div>
    </div>
  )
}
