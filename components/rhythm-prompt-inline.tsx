"use client"

import { useMemo } from "react"
import type { V2GameTimeline, V2GameEvent } from "@/lib/songData"

/**
 * 歌词行数据（从LyricsDisplay组件传入）
 */
interface LyricLine {
  sequence: string          // 行号，如 "001", "002"
  content: string          // 完整歌词内容
  above?: string           // 歌词上方文字（如果有）
  events: V2GameEvent[]    // 该行包含的所有事件
  startTime: number        // 该行开始时间（第一个事件的时间）
  endTime: number          // 该行结束时间（最后一个事件的时间）
}

interface RhythmPromptInlineProps {
  line: LyricLine           // 当前歌词行
  timeline: V2GameTimeline | null
  currentTime: number      // 当前游戏时间（秒）
  inputMode: 'keyboard' | 'insole'  // 输入模式
  keyMapping?: {            // 按键映射（键盘模式使用）
    tapLeft: string
    tapRight: string
    stepLeft: string
    stepRight: string
    stompLeft: string
    stompRight: string
  }
}

/**
 * 节拍项类型（包括和弦和节拍点）
 */
interface BeatItem {
  type: 'chord' | 'beat' | 'bar'  // 类型：和弦/节拍点/小节线
  chord?: string          // 和弦名称（如"Em"）
  actionSignal?: number   // 动作信号1-6
  beatIndex: number       // 拍子序号
  triggerTime: number     // 触发时间（毫秒）
  barNumber?: number      // 小节号
}

/**
 * 动作图标映射
 */
const actionIconMapping: Record<number, { icon: string; color: string; keyName: keyof typeof defaultKeyMapping }> = {
  1: { icon: '↖', color: 'text-red-400', keyName: 'tapLeft' },      // 点左脚
  2: { icon: '↗', color: 'text-blue-400', keyName: 'tapRight' },    // 点右脚
  3: { icon: '⬅', color: 'text-purple-400', keyName: 'stepLeft' },  // 踏左脚
  4: { icon: '➡', color: 'text-green-400', keyName: 'stepRight' },  // 踏右脚
  5: { icon: '↙', color: 'text-indigo-400', keyName: 'stompLeft' }, // 跺左脚
  6: { icon: '↘', color: 'text-teal-400', keyName: 'stompRight' },  // 跺右脚
}

// 默认按键映射
const defaultKeyMapping = {
  tapLeft: 'Q',
  tapRight: 'W',
  stepLeft: 'E',
  stepRight: 'R',
  stompLeft: 'T',
  stompRight: 'Y',
}

/**
 * 🔥 解析 timeKey 获取小节号和拍子偏移
 * 例如: "010b" → { barNumber: 10, beatOffset: 2 }
 */
function parseTimeKey(timeKey: string): { barNumber: number; beatOffset: number } {
  const barNumber = parseInt(timeKey.substring(0, 3), 10)
  const beatOffset = timeKey.includes('b') ? 2 : 0
  return { barNumber, beatOffset }
}

/**
 * 内联节奏提示组件（新版）
 *
 * 功能：
 * - 显示格式：|[Em Q] · [C W] ·| [G E]· [D R]·|
 * - 小节用 | 分隔，带闪烁效果
 * - 和弦块显示 [Em Q] 格式（和弦+按键/动作）
 * - 节拍点用 · 表示空拍
 * - 根据currentTime高亮当前节拍
 */
export function RhythmPromptInline({
  line,
  timeline,
  currentTime,
  inputMode,
  keyMapping = defaultKeyMapping
}: RhythmPromptInlineProps) {
  // 🔥 生成完整的节拍项目数组（包括和弦、节拍点、小节线）
  const beatItems = useMemo<BeatItem[]>(() => {
    if (!line || !timeline) return []

    const items: BeatItem[] = []

    // 按时间排序事件
    const sortedEvents = [...line.events].sort((a, b) => a.triggerTime - b.triggerTime)

    if (sortedEvents.length === 0) return []

    // 🔥 遍历所有事件，生成节拍项
    let lastBarNumber = -1

    sortedEvents.forEach((event, index) => {
      const { barNumber, beatOffset } = parseTimeKey(event.timeKey)

      // 🔥 检测到新小节，添加小节线
      if (barNumber !== lastBarNumber && lastBarNumber !== -1) {
        items.push({
          type: 'bar',
          beatIndex: index,
          triggerTime: event.triggerTime,
          barNumber,
        })
      }
      lastBarNumber = barNumber

      // 🔥 检查是否有实际歌词内容
      const hasLyrics = event.lyricContent && event.lyricContent.trim() !== '' && event.lyricContent !== '_'

      if (hasLyrics) {
        // 有歌词 → 显示和弦块
        items.push({
          type: 'chord',
          chord: event.chord,
          actionSignal: event.actionSignal,
          beatIndex: index,
          triggerTime: event.triggerTime,
        })
      } else {
        // 无歌词 → 显示节拍点
        items.push({
          type: 'beat',
          beatIndex: index,
          triggerTime: event.triggerTime,
        })
      }
    })

    return items
  }, [line, timeline])

  // 🔥 判断某个节拍项是否应该高亮
  const isHighlighted = (beatItem: BeatItem): boolean => {
    if (!timeline) return false

    const currentTimeMs = currentTime * 1000
    const halfBeatDuration = timeline.millisecondsPerBeat / 2

    // 高亮窗口：提前50ms开始，持续到半拍后
    const highlightStart = beatItem.triggerTime - 50
    const highlightEnd = beatItem.triggerTime + halfBeatDuration

    return currentTimeMs >= highlightStart && currentTimeMs < highlightEnd
  }

  // 🔥 判断小节线是否应该闪烁
  const isBarHighlighted = (beatItem: BeatItem): boolean => {
    if (!timeline || beatItem.type !== 'bar') return false

    const currentTimeMs = currentTime * 1000
    const barDuration = timeline.millisecondsPerBeat * 4 // 一个小节4拍

    // 小节线闪烁窗口：小节开始前后200ms
    const highlightStart = beatItem.triggerTime - 200
    const highlightEnd = beatItem.triggerTime + 200

    return currentTimeMs >= highlightStart && currentTimeMs < highlightEnd
  }

  if (!timeline || beatItems.length === 0) {
    return null
  }

  return (
    <div className="flex items-center justify-center gap-1 mb-2 flex-wrap">
      {beatItems.map((item, index) => {
        const highlighted = isHighlighted(item)
        const barHighlighted = isBarHighlighted(item)

        // 🔥 渲染小节线 |
        if (item.type === 'bar') {
          return (
            <span
              key={`bar-${index}`}
              className={`
                text-2xl font-bold mx-1 transition-all duration-200
                ${barHighlighted
                  ? 'text-yellow-300 scale-125 drop-shadow-[0_0_10px_rgba(250,204,21,0.8)]'
                  : 'text-gray-500'
                }
              `}
            >
              |
            </span>
          )
        }

        // 🔥 渲染节拍点 ·
        if (item.type === 'beat') {
          return (
            <span
              key={`beat-${index}`}
              className={`
                text-lg transition-all duration-200
                ${highlighted
                  ? 'text-yellow-300 scale-150 drop-shadow-[0_0_8px_rgba(250,204,21,0.8)]'
                  : 'text-gray-600'
                }
              `}
            >
              ·
            </span>
          )
        }

        // 🔥 渲染和弦块 [Em Q]
        if (item.type === 'chord' && item.chord && item.actionSignal) {
          const actionInfo = actionIconMapping[item.actionSignal]

          return (
            <div
              key={`chord-${index}`}
              className={`
                inline-flex items-center gap-1 px-2 py-0.5 rounded border
                ${highlighted
                  ? 'bg-yellow-400/30 border-yellow-400 scale-110 shadow-[0_0_15px_rgba(250,204,21,0.6)]'
                  : 'bg-white/10 border-white/30 transition-all duration-500'
                }
              `}
              style={{
                transitionProperty: highlighted ? 'none' : 'all',
                transitionDuration: highlighted ? '0ms' : '500ms'
              }}
            >
              {/* 和弦名称（灰色半透明）*/}
              <span
                className={`
                  text-sm font-bold
                  ${highlighted ? 'text-yellow-300' : 'text-gray-500/60'}
                `}
                style={{
                  transitionProperty: highlighted ? 'none' : 'color',
                  transitionDuration: highlighted ? '0ms' : '500ms'
                }}
              >
                {item.chord}
              </span>

              {/* 按键/动作提示（白色明显）*/}
              {inputMode === 'keyboard' ? (
                /* 键盘模式：显示按键 */
                <span
                  className={`
                    text-sm font-bold
                    ${highlighted ? 'text-yellow-300' : 'text-white'}
                  `}
                  style={{
                    transitionProperty: highlighted ? 'none' : 'color',
                    transitionDuration: highlighted ? '0ms' : '500ms'
                  }}
                >
                  {keyMapping[actionInfo.keyName]}
                </span>
              ) : (
                /* 鞋垫模式：显示动作图标 */
                <span
                  className={`
                    text-lg font-bold
                    ${highlighted ? actionInfo.color : 'text-white'}
                  `}
                  style={{
                    transitionProperty: highlighted ? 'none' : 'color',
                    transitionDuration: highlighted ? '0ms' : '500ms'
                  }}
                >
                  {actionInfo.icon}
                </span>
              )}
            </div>
          )
        }

        return null
      })}
    </div>
  )
}
