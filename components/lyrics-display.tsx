"use client"

import { useMemo, useRef, useEffect } from "react"
import type { V2GameTimeline, V2GameEvent } from "@/lib/songData"
import type { ChordMappingConfig } from "@/types/chord-mapping"

/**
 * 歌词行数据（按sequence分组后的一行歌词）
 */
interface LyricLine {
  sequence: string          // 行号，如 "001", "002"
  content: string          // 完整歌词内容（多个事件合并）
  before?: string           // 歌词上方文字（如果有）
  events: V2GameEvent[]    // 该行包含的所有事件
  startTime: number        // 该行开始时间（第一个事件的时间）
  endTime: number          // 该行结束时间（最后一个事件的时间）
}

interface LyricsDisplayProps {
  timeline: V2GameTimeline | null
  currentTime: number      // 当前游戏时间（秒）
  scrollSpeed?: number     // 滚动速度系数 (0.5-3.0)
  inputMode: 'keyboard' | 'insole'
  keyMapping?: {
    tapLeft: string
    tapRight: string
    stepLeft: string
    stepRight: string
    stompLeft: string
    stompRight: string
  }
  chordMapping?: ChordMappingConfig
}

/**
 * 🔥 歌词字符数据（每个字符对应一个事件）
 */
interface LyricChar {
  char: string            // 字符
  event: V2GameEvent      // 对应的事件
  charIndex: number       // 字符在行内的索引
}

/**
 * 动作图标映射
 */
const actionIconMapping: Record<number, { icon: string; color: string; keyName: string }> = {
  1: { icon: '↖', color: 'text-red-400', keyName: 'tapLeft' },
  2: { icon: '↗', color: 'text-blue-400', keyName: 'tapRight' },
  3: { icon: '⬅', color: 'text-purple-400', keyName: 'stepLeft' },
  4: { icon: '➡', color: 'text-green-400', keyName: 'stepRight' },
  5: { icon: '↙', color: 'text-indigo-400', keyName: 'stompLeft' },
  6: { icon: '↘', color: 'text-teal-400', keyName: 'stompRight' },
}

const defaultKeyMapping = {
  tapLeft: 'Q',
  tapRight: 'W',
  stepLeft: 'E',
  stepRight: 'R',
  stompLeft: 'T',
  stompRight: 'Y',
}

/**
 * 🔥 解析 timeKey 获取小节号
 */
function parseBarNumber(timeKey: string): number {
  return parseInt(timeKey.substring(0, 3), 10)
}

/**
 * 🔥 从event的hat字段解析准确的拍数
 * 例如: "a0a0,o0o0" → 2拍, "c0o0,o0o0,o0o0,o0o0" → 4拍
 */
function getEventBeats(event: V2GameEvent): number {
  // 如果有hat字段，通过逗号数量判断拍数
  if (event.hat) {
    const beats = event.hat.split(',').length
    return beats
  }
  
  // 如果没有hat字段，根据timeKey判断
  // 例如: "024a" → 2拍, "025" → 4拍
  if (event.timeKey.includes('a') || event.timeKey.includes('b')) {
    return 2 // a或b后缀表示半小节（2拍）
  }
  
  return 4 // 默认一个完整小节（4拍）
}

/**
 * 歌词滚动显示组件（新版）
 *
 * 特性：
 * - 按sequence分组显示歌词
 * - 每个字符上方显示对应的和弦提示
 * - 高亮当前演唱字符
 * - 平滑滚动动画
 * - 小节分隔线 | 带闪烁效果
 */
export function LyricsDisplay({
  timeline,
  currentTime,
  scrollSpeed = 1.0,
  inputMode,
  keyMapping = defaultKeyMapping,
  chordMapping = {} 
}: LyricsDisplayProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const currentLineRef = useRef<HTMLDivElement>(null)

  // 🔥 将事件按sequence分组为歌词行，并解析每个字符对应的事件
  const lyricLines = useMemo<LyricLine[]>(() => {
    if (!timeline) return []

    const lineMap = new Map<string, V2GameEvent[]>()

    timeline.events.forEach(event => {
      const sequence = event.lyricSequence
      if (!lineMap.has(sequence)) {
        lineMap.set(sequence, [])
      }
      lineMap.get(sequence)!.push(event)
    })

    const lines: LyricLine[] = Array.from(lineMap.entries()).map(([sequence, events]) => {
      events.sort((a, b) => a.triggerTime - b.triggerTime)

      const content = events
        .map(e => e.lyricContent)
        .join('')

      const before = events.find(e => e.lyricBefore)?.lyricBefore

      // 🔥 计算真实的结束时间（包括最后一个事件的所有节拍）
      const lastEvent = events[events.length - 1]
      const lastEventBeats = getEventBeats(lastEvent)
      const beatDuration = timeline.millisecondsPerBeat
      const realEndTime = lastEvent.triggerTime + (lastEventBeats * beatDuration)

      return {
        sequence,
        content,
        before,
        events,
        startTime: events[0].triggerTime,
        endTime: realEndTime,
      }
    })

    lines.sort((a, b) => parseInt(a.sequence) - parseInt(b.sequence))

    console.log(`📄 歌词解析完成: 共 ${lines.length} 行`)
    return lines
  }, [timeline])

  // 🔥 统一时间源：确保所有判断使用相同的时间值
  const currentTimeMs = useMemo(() => currentTime * 1000, [currentTime])

  // 查找当前应该高亮的行
  const currentLineIndex = useMemo(() => {
    for (let i = 0; i < lyricLines.length; i++) {
      const line = lyricLines[i]
      // 🔥 行切换和和弦点亮完全同步（无动画，瞬间切换）
      if (currentTimeMs >= line.startTime && currentTimeMs <= line.endTime + 50) {
        return i
      }
    }

    for (let i = 0; i < lyricLines.length; i++) {
      if (lyricLines[i].startTime > currentTimeMs) {
        return Math.max(0, i - 1)
      }
    }

    return lyricLines.length - 1
  }, [lyricLines, currentTimeMs])

  // 🔥 诊断日志：每秒输出一次状态（仅在开发调试时启用）
  useEffect(() => {
    const DEBUG_MODE = false  // 🔥 设为 true 启用调试日志
    if (!DEBUG_MODE) return

    const shouldLog = Math.floor(currentTime) !== Math.floor(currentTime - 0.1)
    if (!shouldLog) return

    console.log(`\n📊 歌词状态诊断:`)
    console.log(`  当前时间: ${currentTime.toFixed(1)}s (${currentTimeMs.toFixed(0)}ms)`)
    console.log(`  总行数: ${lyricLines.length}`)
    console.log(`  当前行索引: ${currentLineIndex}`)

    if (lyricLines[currentLineIndex]) {
      const line = lyricLines[currentLineIndex]
      console.log(`  当前行: sequence=${line.sequence}`)
      console.log(`    startTime: ${line.startTime}ms`)
      console.log(`    endTime: ${line.endTime}ms`)
      console.log(`    内容: "${line.content.substring(0, 20)}..."`)
      console.log(`    第一个和弦触发时间: ${line.events[0].triggerTime}ms`)
      console.log(`    是否匹配: ${line.startTime === line.events[0].triggerTime ? '✅' : '❌'}`)
    }

    // 显示接下来3行的信息
    console.log(`  接下来的行:`)
    for (let i = currentLineIndex + 1; i < Math.min(currentLineIndex + 4, lyricLines.length); i++) {
      const nextLine = lyricLines[i]
      console.log(`    [${i}] seq=${nextLine.sequence}, start=${nextLine.startTime}ms, end=${nextLine.endTime}ms`)
    }
  }, [currentLineIndex, currentTime, currentTimeMs, lyricLines])

  // 🔥 和弦高亮：从事件触发时刻开始亮（使用统一时间源）
  const isChordHighlighted = (event: V2GameEvent): boolean => {
    if (!timeline) return false

    const beatDuration = timeline.millisecondsPerBeat

    // ✅ 从触发时刻开始高亮，持续半拍
    const highlightStart = event.triggerTime
    const highlightEnd = event.triggerTime + beatDuration * 0.5

    return currentTimeMs >= highlightStart && currentTimeMs < highlightEnd
  }

  // 🔥 字符高亮：整个和弦对应的歌词从和弦点亮开始就全部高亮，直到和弦结束（使用统一时间源）
  const isCharHighlighted = (event: V2GameEvent): boolean => {
    if (!timeline) return false

    const beatDuration = timeline.millisecondsPerBeat
    const numBeats = getEventBeats(event)

    // ✅ 整个和弦对应的所有歌词文字，从和弦触发开始就高亮
    const highlightStart = event.triggerTime
    const highlightEnd = event.triggerTime + numBeats * beatDuration

    return currentTimeMs >= highlightStart && currentTimeMs < highlightEnd
  }

  // 🔥 移除自动滚动逻辑，因为歌词现在是垂直居中显示
  // useEffect(() => {
  //   if (!currentLineRef.current || !containerRef.current) return
  //   const container = containerRef.current
  //   const currentLine = currentLineRef.current
  //   const lineTop = currentLine.offsetTop
  //   const containerHeight = container.offsetHeight
  //   const targetScroll = lineTop - containerHeight / 3
  //   container.scrollTo({
  //     top: targetScroll,
  //     behavior: 'smooth'
  //   })
  // }, [currentLineIndex])

  if (!timeline || lyricLines.length === 0) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="text-center text-gray-400">
          <div className="text-xl">加载中...</div>
        </div>
      </div>
    )
  }

  // 🔥 节拍点高亮：在实际时刻闪烁
  const isBeatHighlighted = (beatStartTime: number, beatEndTime: number): boolean => {
    if (!timeline) return false
    const currentTimeMs = currentTime * 1000
    return currentTimeMs >= beatStartTime && currentTimeMs < beatEndTime
  }

  // 🔥 获取应该显示的信号（优先使用自定义映射）
  const getDisplaySignal = (event: V2GameEvent): number => {
    // 优先使用用户自定义的和弦映射
    if (chordMapping && chordMapping[event.chord]) {
      return chordMapping[event.chord]
    }
    // 否则使用事件原始的 actionSignal
    return event.actionSignal
  }

  // 🔥 计算字符的实际宽度（相对于em单位）
  const getCharWidth = (char: string): number => {
    // 中文字符、全角符号：接近1em
    if (/[\u4e00-\u9fa5\u3000-\u303f\uff00-\uffef]/.test(char)) {
      return 1.0
    }
    // 下划线占位符 - 与中文字符一致，避免节拍点重叠
    if (char === '_') {
      return 1.0
    }
    // 空格
    if (char === ' ') {
      return 0.3
    }
    // 英文字母、数字、标点：约0.5-0.6em
    return 0.55
  }

  // 🔥 计算字符串的总宽度（em）
  const calculateTextWidth = (text: string): number => {
    return text.split('').reduce((total, char) => total + getCharWidth(char), 0)
  }

  // 🔥 渲染完整的歌词块（和弦+圆点+歌词的统一结构）
  const renderLyricBlock = (line: LyricLine, isGray: boolean = false, nextLine?: LyricLine) => {
    if (!timeline) return null

    const beatDuration = timeline.millisecondsPerBeat

    return (
      <div className="flex items-start justify-start gap-0 mb-8 pl-4">
        {line.events.map((event, eventIndex) => {
          const displaySignal = getDisplaySignal(event)
          const chordHighlighted = !isGray && isChordHighlighted(event)
          const hasChord = displaySignal > 0

          const numBeats = getEventBeats(event)
          const beatDots = Math.max(0, numBeats - 1)

          const lyricContent = event.lyricContent
          const lyricChars = lyricContent.split('')
          
          // 🔥 歌词总宽度（根据字符类型动态计算实际宽度）
          const totalWidth = calculateTextWidth(lyricContent)
          const beforeWidth = event.lyricBefore ? calculateTextWidth(event.lyricBefore) : 0

          // 🔥 优化和弦框宽度计算（更准确的估算）
          const chordNameLength = event.chord.length
          const hasSignal = displaySignal > 0 && actionIconMapping[displaySignal]
          
          // 和弦名称宽度（text-xl在text-3xl下，实际宽度约为 length * 0.4em）
          const chordNameWidth = chordNameLength * 0.4
          
          // 按键提示宽度（更精确的估算）
          const signalWidth = hasSignal ? 0.9 : 0
          
          // padding (px-2 = 0.5em left + 0.5em right) + gap (gap-1 = 0.25em) + border (忽略不计)
          const paddingWidth = hasSignal ? 1.25 : 1.0
          
          // 计算基础和弦框宽度
          const baseChordWidth = chordNameWidth + signalWidth + paddingWidth
          
          // 总和弦框宽度 = 基础宽度 × (1 - 偏置百分比)
          const chordWidthBias = 0.20 // 20% 偏置调整
          const chordWidthEm = baseChordWidth * (1 - chordWidthBias)
          
          const availableWidth = totalWidth - chordWidthEm
          const dotSpacing = availableWidth / numBeats

          return (
            <div key={event.timeKey} className="inline-flex items-end gap-1">
              {/* 🔥 above 区域（如果有）- 左侧，底端对齐 */}
              {event.lyricBefore && (
                <div className="text-3xl md:text-4xl font-bold flex items-end pb-0">
                  <span className={`
                    transition-all duration-200
                    ${isGray ? 'text-gray-600' : 'text-red-400'}
                  `}>
                    {event.lyricBefore}
                  </span>
                </div>
              )}

              {/* 🔥 和弦+圆点+歌词区域 */}
              <div className="inline-flex flex-col items-start">
                {/* 🔥 和弦+圆点区域 */}
                <div className="relative text-3xl md:text-4xl mb-1" style={{ width: `${totalWidth}em`, minHeight: '2.5rem' }}>
                  {/* 和弦块 */}
                  <div className="absolute left-0 top-0 flex items-center" style={{ height: '2rem' }}>
                    <div 
                      className={`
                        inline-flex items-center gap-1 px-2 py-1 rounded border
                        ${chordHighlighted
                          ? 'bg-yellow-400/30 border-yellow-400 scale-110 shadow-lg shadow-yellow-400/50'
                          : isGray
                          ? 'bg-gray-800/30 border-gray-700 transition-all duration-500'
                          : 'bg-white/10 border-white/30 transition-all duration-500'
                        }
                      `}
                      style={chordHighlighted ? { transition: 'none !important' } as any : undefined}
                    >
                      {/* 和弦名称（灰色半透明）*/}
                      <span 
                        className={`
                          text-xl font-bold 
                          ${chordHighlighted ? 'text-yellow-300' : isGray ? 'text-gray-600 transition-colors duration-500' : 'text-gray-500/60 transition-colors duration-500'}
                        `}
                        style={chordHighlighted ? { transition: 'none !important' } as any : undefined}
                      >
                        {event.chord}
                      </span>
                      
                      {/* 按键/动作提示（白色明显）*/}
                      {displaySignal > 0 && actionIconMapping[displaySignal] && (
                        inputMode === 'keyboard' ? (
                          <span 
                            className={`
                              px-2 py-1 rounded-md border-2 text-base font-bold
                              ${chordHighlighted 
                                ? 'text-yellow-300 border-yellow-400 bg-yellow-400/20 shadow-md' 
                                : isGray 
                                ? 'text-gray-700 border-gray-600 bg-gray-700/20 transition-all duration-500' 
                                : 'text-white border-gray-500 bg-gray-500/20 transition-all duration-500'
                              }
                            `}
                            style={chordHighlighted ? { transition: 'none !important' } as any : undefined}
                          >
                            {keyMapping[actionIconMapping[displaySignal].keyName as keyof typeof keyMapping]}
                          </span>
                        ) : (
                          <span 
                            className={`
                              px-1.5 py-1 rounded-md border-2 text-lg font-bold
                              ${chordHighlighted 
                                ? actionIconMapping[displaySignal].color + ' border-yellow-400 bg-yellow-400/20 shadow-md'
                                : isGray 
                                ? 'text-gray-700 border-gray-600 bg-gray-700/20 transition-all duration-500' 
                                : 'text-white border-gray-500 bg-gray-500/20 transition-all duration-500'
                              }
                            `}
                            style={chordHighlighted ? { transition: 'none !important' } as any : undefined}
                          >
                            {actionIconMapping[displaySignal].icon}
                          </span>
                        )
                      )}
                    </div>
                  </div>

                  {/* 🔥 节拍点 - 均匀分布 */}
                  {Array.from({ length: beatDots }).map((_, beatIndex) => {
                    const beatNumber = beatIndex + 1
                    const positionEm = chordWidthEm + (beatNumber * dotSpacing)
                    
                    const beatStartTime = event.triggerTime + beatNumber * beatDuration
                    const beatEndTime = beatStartTime + beatDuration
                    const dotHighlighted = !isGray && isBeatHighlighted(beatStartTime, beatEndTime)

                    return (
                      <div 
                        key={`beat-${beatIndex}`}
                        className="absolute top-0 flex items-center"
                        style={{ left: `${positionEm}em`, height: '2rem' }}
                      >
                        <span className={`
                          text-base transition-all duration-150
                          ${dotHighlighted
                            ? 'text-yellow-300 scale-[1.5] font-black animate-pulse drop-shadow-[0_0_12px_rgba(253,224,71,1)]'
                            : isGray ? 'text-gray-700' : 'text-gray-600'
                          }
                        `}>
                          ●
                        </span>
                      </div>
                    )
                  })}
                </div>

                {/* 🔥 歌词区域 */}
                <div className="text-3xl md:text-4xl font-bold relative">
                  {lyricChars.map((char, charIndex) => {
                    const isUnderscore = char === '_'
                    const displayChar = isUnderscore ? '▁' : char

                    const highlighted = !isGray && isCharHighlighted(event)
                    const isFirstChar = charIndex === 0

                    return (
                      <span
                        key={`${event.timeKey}-${charIndex}`}
                        className={`
                          transition-all duration-200
                          ${highlighted
                            ? 'text-transparent bg-clip-text bg-gradient-to-r from-yellow-300 via-yellow-200 to-yellow-300 drop-shadow-[0_0_8px_rgba(253,224,71,0.8)]'
                            : isGray
                            ? isFirstChar && hasChord 
                              ? 'text-cyan-700' 
                              : isUnderscore ? 'text-gray-700' : 'text-gray-600'
                            : isFirstChar && hasChord
                            ? 'text-cyan-300'
                            : isUnderscore
                            ? 'text-gray-600'
                            : hasChord
                            ? 'text-gray-400'
                            : 'text-gray-500'
                          }
                        `}
                      >
                        {displayChar}
                      </span>
                    )
                  })}
                  
                  {/* 🔥 "下句提前唱"提示 - 绝对定位，不影响布局 */}
                  {(() => {
                    // 判断是否是当前行的最后一个event
                    const isLastEvent = eventIndex === line.events.length - 1
                    
                    // 检查下一行是否有above元素
                    const nextLineHasAbove = nextLine && nextLine.events.some(e => e.lyricBefore)
                    
                    if (!isLastEvent || !nextLineHasAbove || isGray) return null
                    
                    // 🔥 从倒数第二个节拍点开始显示（如果只有1拍，则在该拍显示）
                    const secondLastBeatIndex = Math.max(0, numBeats - 2)
                    const tipStartTime = event.triggerTime + secondLastBeatIndex * beatDuration
                    const tipEndTime = event.triggerTime + numBeats * beatDuration
                    const currentTimeMs = currentTime * 1000
                    const showTip = currentTimeMs >= tipStartTime && currentTimeMs < tipEndTime
                    
                    if (!showTip) return null
                    
                    return (
                      <span 
                        className="absolute left-full ml-2 bottom-0 inline-flex flex-col items-center justify-center px-2 py-1 rounded border border-orange-400 bg-orange-400/20 text-orange-300 animate-pulse leading-tight whitespace-nowrap"
                        style={{ fontSize: '0.4em' }}
                      >
                        <span>下句</span>
                        <span>提前唱</span>
                      </span>
                    )
                  })()}
                </div>
              </div>
            </div>
          )
        })}
      </div>
    )
  }

  return (
    <div
      ref={containerRef}
      className="relative h-full flex items-center justify-center overflow-hidden"
    >
      {/* 🔥 三行歌词显示：当前句（高亮）→ 下一句（高亮）→ 下下一句（半透明） */}
      <div className="w-full px-4">
        {lyricLines.map((line, index) => {
          const isCurrent = index === currentLineIndex

          // 只渲染当前行
          if (!isCurrent) {
            return null
          }

          const nextLine = lyricLines[index + 1]
          const nextNextLine = lyricLines[index + 2]

          return (
            <div
              key={line.sequence}
              ref={currentLineRef}
              className="space-y-8"
            >
              {/* 当前句（高亮）*/}
              {renderLyricBlock(line, false, nextLine)}

              {/* 下一句（高亮）*/}
              {nextLine && renderLyricBlock(nextLine, false, nextNextLine)}

              {/* 下下一句（半透明）*/}
              {nextNextLine && (
                <div className="opacity-30">
                  {renderLyricBlock(nextNextLine, true)}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}