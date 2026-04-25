/**
 * 和弦映射配置工具函数
 * 提供智能推荐、验证、应用映射等核心功能
 */

import type { V2SongData, V2GameTimeline } from './songData'
import type {
  ChordMappingConfig,
  InputConfig,
  ChordStats,
  ValidationResult,
  ConfigPreset
} from '@/types/chord-mapping'

// ==================== 和弦难度评估 ====================

/**
 * 评估和弦难度
 * 基于和弦的复杂度进行分类
 */
export function getChordDifficulty(chord: string): 'easy' | 'medium' | 'hard' {
  // 简单和弦（大三和弦、小三和弦）
  const easyChords = ['C', 'G', 'D', 'A', 'E', 'F', 'Am', 'Em', 'Dm']
  if (easyChords.includes(chord)) return 'easy'

  // 困难和弦（包含7、maj7、dim、aug、复杂扩展音）
  const hardPatterns = ['7', 'maj7', 'dim', 'aug', 'sus4', '#', 'b9', '11', '13']
  if (hardPatterns.some(pattern => chord.includes(pattern))) return 'hard'

  // 其他为中等难度
  return 'medium'
}

// ==================== 和弦统计分析 ====================

/**
 * 分析歌曲中的和弦统计信息
 * 用于智能推荐映射
 */
export function analyzeChordStats(songData: V2SongData): ChordStats[] {
  // 统计和弦出现频率和首次出现位置
  const chordData: Record<string, { count: number; firstBar: number }> = {}
  const totalEvents = Object.keys(songData.sections).length

  Object.entries(songData.sections).forEach(([timeKey, event]) => {
    const chord = event.chord
    if (!chord || chord.trim() === '') return

    // 解析小节号（简化版，提取前3位数字）
    const barNumber = parseInt(timeKey.substring(0, 3), 10)

    if (!chordData[chord]) {
      chordData[chord] = { count: 0, firstBar: barNumber }
    }
    chordData[chord].count++
  })

  // 转换为ChordStats数组
  const stats: ChordStats[] = Object.entries(chordData).map(([chord, data]) => ({
    chord,
    frequency: data.count,
    percentage: Math.round((data.count / totalEvents) * 100),
    difficulty: getChordDifficulty(chord),
    firstAppearance: data.firstBar,
  }))

  // 按频率降序排序
  stats.sort((a, b) => b.frequency - a.frequency)

  return stats
}

// ==================== 智能和弦映射推荐 ====================

/**
 * 🔥 生成智能和弦映射建议（chord → action）
 *
 * 策略：
 * 1. 统计歌曲中所有和弦的出现频率
 * 2. 按频率降序排序
 * 3. 高频和弦（前2个）→ 简单动作（信号1,2：点脚）
 * 4. 中频和弦（3-4个）→ 中等动作（信号3,4：踏脚）
 * 5. 低频和弦（5-6个）→ 复杂动作（信号5,6：跺脚）
 * 6. 超过6个和弦的歌曲：后续和弦不映射（值为0）
 */
export function generateSmartChordMapping(songData: V2SongData): ChordMappingConfig {
  const stats = analyzeChordStats(songData)

  console.log('🎯 和弦统计分析:', stats)

  // 🔥 新的映射策略：和弦 → 信号
  const mapping: ChordMappingConfig = {}

  // 动作难度分配：
  // 信号1,2（点左/右脚）：最简单，分配给最常用的和弦
  // 信号3,4（踏左/右脚）：中等难度
  // 信号5,6（跺左/右脚）：较复杂
  const signalOrder = [1, 2, 3, 4, 5, 6]

  stats.forEach((stat, index) => {
    if (index < 6) {
      // 前6个最常用的和弦分配动作信号
      mapping[stat.chord] = signalOrder[index]
    } else {
      // 超过6个和弦的歌曲，后续和弦不映射
      mapping[stat.chord] = 0
    }
  })

  console.log('✅ 智能推荐映射 (和弦→信号):', mapping)

  return mapping
}

// ==================== 配置验证 ====================

/**
 * 🔥 验证和弦映射配置的有效性（chord → action）
 * 检查歌曲中的所有和弦是否都被正确映射
 */
export function validateChordMapping(
  mapping: ChordMappingConfig,
  songData: V2SongData
): ValidationResult {
  const errors: string[] = []
  const warnings: string[] = []

  // 收集歌曲中所有唯一和弦
  const songChords = new Set<string>()
  Object.values(songData.sections).forEach(event => {
    if (event.chord && event.chord.trim() !== '') {
      songChords.add(event.chord)
    }
  })

  // 🔥 新逻辑：检查每个和弦是否都有映射
  songChords.forEach(chord => {
    if (!(chord in mapping)) {
      errors.push(`和弦 "${chord}" 未配置映射`)
    } else if (mapping[chord] === 0) {
      warnings.push(`和弦 "${chord}" 被设置为不映射，游戏中将跳过`)
    } else if (mapping[chord] < 1 || mapping[chord] > 6) {
      errors.push(`和弦 "${chord}" 的映射信号 ${mapping[chord]} 无效（应为1-6）`)
    }
  })

  // 检查映射中的和弦是否在歌曲中存在
  Object.keys(mapping).forEach(chord => {
    if (!songChords.has(chord)) {
      warnings.push(`配置中的和弦 "${chord}" 在歌曲中未出现`)
    }
  })

  // 🔥 检查是否有重复的信号分配
  const signalUsage: Record<number, string[]> = {}
  Object.entries(mapping).forEach(([chord, signal]) => {
    if (signal > 0) {
      if (!signalUsage[signal]) {
        signalUsage[signal] = []
      }
      signalUsage[signal].push(chord)
    }
  })

  Object.entries(signalUsage).forEach(([signal, chords]) => {
    if (chords.length > 1) {
      warnings.push(`信号${signal}被分配给了多个和弦: ${chords.join(', ')}`)
    }
  })

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  }
}

// ==================== 应用和弦映射 ====================

/**
 * 🔥 应用和弦映射到游戏时间轴（chord → action）
 * 直接使用映射配置更新事件的actionSignal
 */
export function applyChordMappingToTimeline(
  timeline: V2GameTimeline,
  chordMapping: ChordMappingConfig
): V2GameTimeline {
  console.log('🔧 应用自定义和弦映射 (和弦→信号):', chordMapping)

  // 🔥 新逻辑：直接使用和弦查找对应的信号
  // 不需要反向映射了，因为mapping本身就是 chord → signal

  // 更新每个事件的actionSignal
  const updatedEvents = timeline.events.map(event => {
    const signal = chordMapping[event.chord] || 0
    return {
      ...event,
      actionSignal: signal,
      // 🔥 标记未映射的事件（用于游戏中跳过判定）
      skipJudgment: signal === 0
    }
  })

  // 统计未映射的和弦
  const unmappedChords = updatedEvents.filter(e => e.actionSignal === 0)
  if (unmappedChords.length > 0) {
    const uniqueChords = [...new Set(unmappedChords.map(e => e.chord))]
    console.warn('⚠️ 以下和弦未被映射:', uniqueChords.join(', '))
  }

  return {
    ...timeline,
    events: updatedEvents,
    chordToSignalMap: chordMapping,  // 🔥 直接使用原始映射
  }
}

// ==================== 配置持久化 ====================

/**
 * 保存配置到LocalStorage
 */
export function saveConfig(songId: string, config: InputConfig): void {
  try {
    const key = `chord-config-${songId}`
    localStorage.setItem(key, JSON.stringify(config))
    console.log(`✅ 配置已保存: ${songId}`)
  } catch (error) {
    console.error('❌ 保存配置失败:', error)
  }
}

/**
 * 🔥 检测旧格式映射并转换为新格式（chord → signal）
 * 旧格式：{ 1: 'Em', 2: 'C', ... }
 * 新格式：{ 'Em': 1, 'C': 2, ... }
 */
function convertOldMappingFormat(mapping: any): ChordMappingConfig {
  if (!mapping || typeof mapping !== 'object') return {}

  // 检测是否是旧格式：所有键都是数字
  const keys = Object.keys(mapping)
  const isOldFormat = keys.every(key => !isNaN(Number(key)))

  if (isOldFormat) {
    console.log('🔄 检测到旧格式配置，正在转换...')
    // 转换：{ 1: 'Em', 2: 'C' } → { 'Em': 1, 'C': 2 }
    const newMapping: ChordMappingConfig = {}
    Object.entries(mapping).forEach(([signal, chordOrChords]) => {
      if (Array.isArray(chordOrChords)) {
        // 旧格式支持多个和弦映射到一个信号，新格式不支持，只取第一个
        chordOrChords.forEach((chord, index) => {
          if (index === 0 && chord && typeof chord === 'string') {
            newMapping[chord] = Number(signal)
          }
        })
      } else if (chordOrChords && typeof chordOrChords === 'string') {
        newMapping[chordOrChords] = Number(signal)
      }
    })
    console.log('✅ 转换完成:', newMapping)
    return newMapping
  }

  // 已经是新格式，直接返回
  return mapping as ChordMappingConfig
}

/**
 * 从LocalStorage加载配置
 */
export function loadConfig(songId: string): InputConfig | null {
  try {
    const key = `chord-config-${songId}`
    const stored = localStorage.getItem(key)
    if (stored) {
      const config = JSON.parse(stored)
      console.log(`✅ 配置已加载: ${songId}`, config)

      // 🔥 转换旧格式
      if (config.chordMapping) {
        config.chordMapping = convertOldMappingFormat(config.chordMapping)
      }
      if (config.keyboardChordMapping) {
        config.keyboardChordMapping = convertOldMappingFormat(config.keyboardChordMapping)
      }
      if (config.insoleChordMapping) {
        config.insoleChordMapping = convertOldMappingFormat(config.insoleChordMapping)
      }

      return config
    }
  } catch (error) {
    console.error('❌ 加载配置失败:', error)
  }
  return null
}

/**
 * 删除配置
 */
export function deleteConfig(songId: string): void {
  try {
    const key = `chord-config-${songId}`
    localStorage.removeItem(key)
    console.log(`✅ 配置已删除: ${songId}`)
  } catch (error) {
    console.error('❌ 删除配置失败:', error)
  }
}

/**
 * 获取默认配置
 */
export function getDefaultConfig(): InputConfig {
  return {
    keyMapping: {
      tapLeft: 'Q',
      tapRight: 'W',
      stepLeft: 'E',
      stepRight: 'R',
      stompLeft: 'T',
      stompRight: 'Y',
    },
    chordMapping: {},              // 通用和弦映射（向后兼容）
    keyboardChordMapping: {},      // 键盘模式专用和弦映射
    insoleChordMapping: {},        // 鞋垫模式专用和弦映射
  }
}

/**
 * 🔥 获取当前输入模式对应的和弦映射
 */
export function getChordMappingForMode(
  config: InputConfig,
  inputMode: 'keyboard' | 'insole'
): ChordMappingConfig {
  // 优先使用模式专用的映射
  if (inputMode === 'keyboard' && config.keyboardChordMapping && Object.keys(config.keyboardChordMapping).length > 0) {
    return config.keyboardChordMapping
  }
  if (inputMode === 'insole' && config.insoleChordMapping && Object.keys(config.insoleChordMapping).length > 0) {
    return config.insoleChordMapping
  }
  // 回退到通用映射
  return config.chordMapping || {}
}

// ==================== 配置预设管理 ====================

const PRESETS_KEY = 'chord-mapping-presets'

/**
 * 保存为预设
 */
export function saveAsPreset(name: string, description: string, config: InputConfig): ConfigPreset {
  try {
    const presets = loadAllPresets()
    const newPreset: ConfigPreset = {
      id: `preset-${Date.now()}`,
      name,
      description,
      config,
      createdAt: new Date(),
      updatedAt: new Date(),
    }
    presets.push(newPreset)
    localStorage.setItem(PRESETS_KEY, JSON.stringify(presets))
    console.log(`✅ 预设已保存: ${name}`)
    return newPreset
  } catch (error) {
    console.error('❌ 保存预设失败:', error)
    throw error
  }
}

/**
 * 加载所有预设
 */
export function loadAllPresets(): ConfigPreset[] {
  try {
    const stored = localStorage.getItem(PRESETS_KEY)
    if (stored) {
      const presets = JSON.parse(stored)
      // 转换日期字符串为Date对象
      return presets.map((p: any) => ({
        ...p,
        createdAt: new Date(p.createdAt),
        updatedAt: new Date(p.updatedAt),
      }))
    }
  } catch (error) {
    console.error('❌ 加载预设失败:', error)
  }
  return []
}

/**
 * 加载特定预设
 */
export function loadPreset(presetId: string): ConfigPreset | null {
  const presets = loadAllPresets()
  return presets.find(p => p.id === presetId) || null
}

/**
 * 删除预设
 */
export function deletePreset(presetId: string): void {
  try {
    const presets = loadAllPresets().filter(p => p.id !== presetId)
    localStorage.setItem(PRESETS_KEY, JSON.stringify(presets))
    console.log(`✅ 预设已删除: ${presetId}`)
  } catch (error) {
    console.error('❌ 删除预设失败:', error)
  }
}

/**
 * 更新预设
 */
export function updatePreset(presetId: string, updates: Partial<ConfigPreset>): void {
  try {
    const presets = loadAllPresets()
    const index = presets.findIndex(p => p.id === presetId)
    if (index !== -1) {
      presets[index] = {
        ...presets[index],
        ...updates,
        updatedAt: new Date(),
      }
      localStorage.setItem(PRESETS_KEY, JSON.stringify(presets))
      console.log(`✅ 预设已更新: ${presetId}`)
    }
  } catch (error) {
    console.error('❌ 更新预设失败:', error)
  }
}
