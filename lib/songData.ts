/**
 * 歌曲数据管理模块 - V2版本
 * 完全基于 V2 新格式(sections为对象)
 */

// ==================== V2类型定义 ====================

/**
 * V2歌词信息
 */
export interface V2LyricInfo {
  content: string      // 歌词内容
  sequence: string     // 序列号 "001", "002", etc.
  before?: string       // 歌词上方的补充文字
}

/**
 * V2节拍事件
 * 键为时间标识,如 "009a", "010b", "025"
 */
export interface V2SectionEvent {
  lyrics: V2LyricInfo
  chord: string        // 和弦名称,如 "Em", "C"
  hat?: string        // [暂不使用] 保留字段
  drum?: string       // [暂不使用] 保留字段
}

/**
 * V2歌曲数据格式
 */
export interface V2SongData {
  songName: string
  singer: string
  bpm: number
  difficultyLevel: string
  hasChordScore: boolean
  hasDrumScore: boolean
  sections: Record<string, V2SectionEvent>  // 时间key → 事件
}

/**
 * V2游戏事件(时间轴上的单个事件)
 */
export interface V2GameEvent {
  triggerTime: number      // 事件触发的绝对时间戳(毫秒)
  timeKey: string          // 原始时间标识,如 "009a"
  barNumber: number        // 小节号
  beatOffset: number       // 拍内偏移
  actionSignal: number     // 动作信号(1-6),由和弦映射而来
  chord: string           // 原始和弦名称,如 "Em"
  lyricContent: string    // 当前事件对应的歌词片段
  lyricSequence: string   // 歌词行号
  lyricBefore?: string     // 歌词上方文字
  hat?: string            // 🔥 添加这一行

} 

/**
 * V2游戏时间轴
 */
export interface V2GameTimeline {
  events: V2GameEvent[]          // 所有游戏事件,按时间排序
  duration: number               // 歌曲总时长(毫秒)
  bpm: number                   // 歌曲BPM
  millisecondsPerBeat: number   // 每拍毫秒数
  chordToSignalMap: Record<string, number>  // 和弦 → 信号映射
  totalEvents: number           // 总事件数
}

/**
 * 歌单列表项
 */
export interface SongListItem {
  id: string
  title: string
  artist: string
  bpm: number
  genre: string
  instruments: string
  difficulty: string
  order: number
  coverImage?: string  // 封面图片路径
}

/**
 * 歌单列表
 */
export interface SongList {
  _info: {
    description: string
    version: string
    total_songs: number
    fields: Record<string, string>
  }
  songs: SongListItem[]
}

// ==================== V2核心函数 ====================

/**
 * 检测歌曲数据格式版本
 */
export function isV2Format(data: any): data is V2SongData {
  return (
    data &&
    typeof data === 'object' &&
    'songName' in data &&
    'singer' in data &&
    'bpm' in data &&
    'sections' in data &&
    typeof data.sections === 'object' &&
    !Array.isArray(data.sections)
  )
}

/**
 * 解析时间标识key
 * 示例: "009a" → { barNumber: 9, beatOffset: 0 }
 * 示例: "010b" → { barNumber: 10, beatOffset: 2 }
 * 示例: "025" → { barNumber: 25, beatOffset: 0 }
 */
export function parseTimeKey(timeKey: string): { barNumber: number; beatOffset: number } {
  // 验证格式: 3位数字 + 可选的a或b
  if (!/^\d{3}[ab]?$/.test(timeKey)) {
    throw new Error(`无效的时间key: "${timeKey}", 应为"009a"或"025"格式`)
  }

  // 提取小节号(前3位数字)
  const barNumber = parseInt(timeKey.substring(0, 3), 10)

  if (isNaN(barNumber) || barNumber < 1) {
    throw new Error(`无效的小节号: ${timeKey}`)
  }

  // 检查是否有后缀(a或b)
  const suffix = timeKey.substring(3)
  const beatOffset = suffix === 'b' ? 2 : 0  // b=拍2, 其他=拍0

  return { barNumber, beatOffset }
}

/**
 * 生成和弦→信号映射
 * 根据歌曲中出现的唯一和弦，映射到信号1-6
 */
export function generateChordToSignalMap(songData: V2SongData): Record<string, number> {
  // 收集所有唯一和弦
  const uniqueChords = Array.from(
    new Set(
      Object.values(songData.sections)
        .map(event => event.chord)
        .filter(chord => chord && chord.trim() !== '')
    )
  ).sort()

  console.log(`🎵 歌曲《${songData.songName}》包含 ${uniqueChords.length} 个唯一和弦:`, uniqueChords)

  // 映射到信号1-6 (如果和弦超过6个，循环使用)
  const chordToSignalMap: Record<string, number> = {}
  uniqueChords.forEach((chord, index) => {
    chordToSignalMap[chord] = (index % 6) + 1
  })

  return chordToSignalMap
}

/**
 * 解析V2格式歌曲文件
 * 验证必需字段，返回标准化的V2SongData
 */
export function parseSongFile(jsonContent: any): V2SongData {
  // 验证必需字段
  if (!jsonContent.songName) throw new Error('缺少必需字段: songName')
  if (!jsonContent.singer) throw new Error('缺少必需字段: singer')

  // 验证BPM
  if (!jsonContent.bpm || typeof jsonContent.bpm !== 'number') {
    throw new Error('缺少必需字段: bpm')
  }
  if (jsonContent.bpm <= 0 || jsonContent.bpm > 300) {
    throw new Error(`BPM (${jsonContent.bpm}) 超出有效范围 (1-300)`)
  }

  // 验证sections
  if (!jsonContent.sections || typeof jsonContent.sections !== 'object' || Array.isArray(jsonContent.sections)) {
    throw new Error('缺少必需字段: sections (应为对象)')
  }

  const sectionKeys = Object.keys(jsonContent.sections)
  if (sectionKeys.length === 0) {
    throw new Error('sections不能为空')
  }

  // 抽查section格式(前10个或全部)
  const samplesToCheck = sectionKeys.slice(0, Math.min(10, sectionKeys.length))
  for (const key of samplesToCheck) {
    const section = jsonContent.sections[key]

    // 验证时间key格式
    if (!/^\d{3}[ab]?$/.test(key)) {
      throw new Error(`时间key "${key}" 格式无效, 应为"009a"或"025"格式`)
    }

    // 验证section结构
    if (!section.lyrics || typeof section.lyrics !== 'object') {
      throw new Error(`section "${key}" 缺少lyrics字段或格式错误`)
    }
    if (!section.lyrics.content || !section.lyrics.sequence) {
      throw new Error(`section "${key}" 的lyrics缺少content或sequence字段`)
    }
    if (!section.chord || typeof section.chord !== 'string') {
      throw new Error(`section "${key}" 缺少chord字段或格式错误`)
    }
  }

  console.log(`✅ 成功解析歌曲《${jsonContent.songName}》- ${jsonContent.singer}`)
  console.log(`   BPM: ${jsonContent.bpm}, 事件数: ${sectionKeys.length}, 已验证: ${samplesToCheck.length}个section`)

  return jsonContent as V2SongData
}

/**
 * 生成V2游戏事件时间轴
 * 根据BPM和时间key计算每个事件的触发时间(毫秒)
 */
export function generateGameTimeline(songData: V2SongData): V2GameTimeline {
  const bpm = songData.bpm
  const millisecondsPerBeat = 60000 / bpm  // 每拍的毫秒数

  console.log(`⏱️  生成时间轴: BPM=${bpm}, 每拍=${millisecondsPerBeat.toFixed(2)}ms`)

  // 生成和弦映射
  const chordToSignalMap = generateChordToSignalMap(songData)

  // 🔥 找到最小的小节号，从这个小节开始计时（修复28秒延迟问题）
  const allBarNumbers = Object.keys(songData.sections).map(timeKey => {
    const { barNumber } = parseTimeKey(timeKey)
    return barNumber
  })
  const minBarNumber = Math.min(...allBarNumbers)

  console.log(`🎯 最小小节号: ${minBarNumber} (歌曲将从此小节开始计时)`)

  // 转换所有section为游戏事件
  const events: V2GameEvent[] = Object.entries(songData.sections).map(([timeKey, sectionEvent]) => {
    const { barNumber, beatOffset } = parseTimeKey(timeKey)

    // 🔥 修复: 从最小小节号开始计算，而不是从第1小节
    // 公式: ((当前小节号 - 最小小节号) * 4拍 + 拍内偏移) * 每拍毫秒数
    const triggerTime = ((barNumber - minBarNumber) * 4 + beatOffset) * millisecondsPerBeat

    // 获取和弦对应的信号
    const actionSignal = chordToSignalMap[sectionEvent.chord] || 0

    return {
      triggerTime: Math.round(triggerTime),
      timeKey,
      barNumber,
      beatOffset,
      actionSignal,
      chord: sectionEvent.chord,
      lyricContent: sectionEvent.lyrics.content,
      lyricSequence: sectionEvent.lyrics.sequence,
      lyricBefore: sectionEvent.lyrics.before,
    }
  })

  // 按触发时间排序
  events.sort((a, b) => a.triggerTime - b.triggerTime)

  // 计算总时长(最后一个事件的时间 + 4拍的缓冲)
  const lastEvent = events[events.length - 1]
  const duration = lastEvent ? lastEvent.triggerTime + (4 * millisecondsPerBeat) : 0

  const timeline: V2GameTimeline = {
    events,
    duration: Math.round(duration),
    bpm,
    millisecondsPerBeat,
    chordToSignalMap,
    totalEvents: events.length,
  }

  console.log(`✅ 时间轴生成完成:`)
  console.log(`   总事件数: ${timeline.totalEvents}`)
  console.log(`   总时长: ${(timeline.duration / 1000).toFixed(1)}秒`)
  console.log(`   和弦映射:`, chordToSignalMap)
  console.log(`   前5个事件:`, events.slice(0, 5).map(e =>
    `${e.timeKey}(${e.triggerTime}ms = ${(e.triggerTime/1000).toFixed(2)}s): ${e.chord} → 信号${e.actionSignal}`
  ))

  return timeline
}

// ==================== 数据加载函数 ====================

/**
 * 加载歌单列表
 */
export async function loadSongList(): Promise<SongList> {
  try {
    const response = await fetch('/data/songlist01.json')
    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`)
    }
    const data: SongList = await response.json()
    return data
  } catch (error) {
    console.error('Failed to load song list:', error)

    // 返回默认数据作为后备
    return {
      _info: {
        description: "默认歌单",
        version: "2.0",
        total_songs: 1,
        fields: {}
      },
      songs: [
        {
          id: "qingtian",
          title: "晴天",
          artist: "周杰伦",
          bpm: 68,
          genre: "流行",
          instruments: "吉他和弦",
          difficulty: "Lv.3",
          order: 1,
          coverImage: "/qingtian.jpg"
        }
      ]
    }
  }
}

/**
 * 加载V2格式歌曲并生成游戏时间轴
 * 统一加载接口
 */
export async function loadV2SongTimeline(fileName: string): Promise<V2GameTimeline | null> {
  try {
    // 🔥 添加缓存破坏参数，确保总是加载最新数据
    const response = await fetch(`/data/${fileName}?t=${Date.now()}`)
    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`)
    }
    const jsonData = await response.json()

    // 检测格式
    if (!isV2Format(jsonData)) {
      console.error(`❌ ${fileName} 不是V2格式`)
      return null
    }

    // 解析并生成时间轴
    const songData = parseSongFile(jsonData)
    const timeline = generateGameTimeline(songData)

    return timeline
  } catch (error) {
    console.error(`❌ 加载歌曲失败: ${fileName}`, error)
    return null
  }
}
