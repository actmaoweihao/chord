/**
 * 和弦映射配置系统的类型定义
 * 🔥 重构：支持和弦到动作信号的自定义绑定（chord → action）
 */

/**
 * 🔥 和弦映射配置（和弦 → 动作信号）
 *
 * 设计理念：
 * 1. 识别歌曲中的所有和弦
 * 2. 为每个和弦分配一个动作信号
 * 3. 游戏判定时，检查用户输入的动作是否匹配当前和弦
 *
 * @example
 * {
 *   'Em': 1,    // Em和弦 → 信号1（点左脚/Q键）
 *   'C': 2,     // C和弦 → 信号2（点右脚/W键）
 *   'G': 3,     // G和弦 → 信号3（踏左脚/E键）
 *   'D': 4,     // D和弦 → 信号4（踏右脚/R键）
 *   'Am': 5,    // Am和弦 → 信号5（跺左脚/T键）
 *   'F': 6      // F和弦 → 信号6（跺右脚/Y键）
 * }
 */
export interface ChordMappingConfig {
  [chord: string]: number  // 和弦名称 → 动作信号(1-6), 0表示不映射
}

/**
 * 完整的输入配置（包含按键映射和和弦映射）
 */
export interface InputConfig {
  // 第1层：按键 → 动作信号
  keyMapping: {
    tapLeft: string      // 点左脚，默认 'Q'
    tapRight: string     // 点右脚，默认 'W'
    stepLeft: string     // 踏左脚，默认 'E'
    stepRight: string    // 踏右脚，默认 'R'
    stompLeft: string    // 跺左脚，默认 'T'
    stompRight: string   // 跺右脚，默认 'Y'
  }

  // 🔥 第2层：动作信号 → 和弦（支持键盘和鞋垫模式分别配置）
  chordMapping: ChordMappingConfig           // 通用和弦映射（向后兼容）
  keyboardChordMapping?: ChordMappingConfig  // 键盘模式专用和弦映射
  insoleChordMapping?: ChordMappingConfig    // 鞋垫模式专用和弦映射
}

/**
 * 配置预设（命名配置方案）
 * 可以保存多个预设并在不同歌曲之间复用
 */
export interface ConfigPreset {
  id: string                // 唯一标识符
  name: string             // 预设名称，如 "默认配置"、"左手优先"
  description: string      // 预设描述
  config: InputConfig      // 完整配置
  createdAt: Date          // 创建时间
  updatedAt: Date          // 最后更新时间
}

/**
 * 歌曲特定的配置
 * 每首歌曲可以关联一个预设或使用自定义配置
 */
export interface SongConfig {
  songId: string           // 歌曲ID
  presetId?: string        // 使用的预设ID（可选）
  customConfig?: InputConfig // 自定义配置（优先级高于预设）
}

/**
 * 和弦统计信息（用于智能推荐）
 */
export interface ChordStats {
  chord: string            // 和弦名称
  frequency: number        // 出现次数
  percentage: number       // 占比（%）
  difficulty: 'easy' | 'medium' | 'hard'  // 难度评估
  firstAppearance: number  // 首次出现的小节号
}

/**
 * 配置验证结果
 */
export interface ValidationResult {
  valid: boolean           // 是否有效
  errors: string[]         // 错误信息列表
  warnings: string[]       // 警告信息列表
}
