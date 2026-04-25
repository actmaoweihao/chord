/**
 * 通用鼓谱解析器
 * 处理鼓谱的解析、验证、扩写和播放逻辑
 */

import DrumConfig from '@/data/drum/DrumConfig.json'

export class DrumParser {
  config: typeof DrumConfig
  symbolMappings: typeof DrumConfig.symbolMappings
  validation: typeof DrumConfig.validation

  constructor() {
    this.config = DrumConfig
    this.symbolMappings = this.config.symbolMappings
    this.validation = this.config.validation
  }

  /**
   * 解析鼓谱模式
   * @param pattern - 鼓谱字符串，格式如 "1010,1020,1010,1020"
   * @returns 解析后的四分音符数组
   */
  parsePattern(pattern: string): string[] {
    if (!pattern || typeof pattern !== 'string') {
      return []
    }

    // 将逗号分隔的字符串转换为数组，每个元素代表一个四分音符位（4个十六分音符）
    const steps = pattern.split(',').map(step => step.trim())
    return steps
  }

  /**
   * 扩写鼓谱模式
   * @param pattern - 原始鼓谱字符串
   * @returns 扩写后的鼓谱字符串
   */
  expandPattern(pattern: string): string {
    if (!pattern || typeof pattern !== 'string') {
      return ''
    }

    return pattern.split(',').map(item => this.expandQuarterNote(item.trim())).join(',')
  }

  /**
   * 扩写单个四分音符
   * @param quarterNote - 四分音符字符串，如 "12" 或 "1"
   * @returns 扩写后的四分音符，如 "1020" 或 "1111"
   */
  expandQuarterNote(quarterNote: string): string {
    if (!quarterNote) return '0000'

    if (quarterNote.length === 1) {
      // 单个字符扩展为四个相同字符
      return quarterNote.repeat(4)
    } else if (quarterNote.length === 2) {
      // 两个字符扩展为x0x0格式
      return quarterNote[0] + '0' + quarterNote[1] + '0'
    }

    // 如果已经是4个字符，直接返回
    return quarterNote.length === 4 ? quarterNote : quarterNote.padEnd(4, '0')
  }

  /**
   * 验证鼓谱模式
   * @param pattern - 鼓谱字符串
   * @param type - 类型：'hat' 或 'drum'
   * @returns 验证结果 {valid: boolean, errors: Array}
   */
  validatePattern(pattern: string, type: 'hat' | 'drum'): { valid: boolean; errors: string[] } {
    const errors: string[] = []

    if (!pattern || typeof pattern !== 'string') {
      errors.push('鼓谱模式不能为空')
      return { valid: false, errors }
    }

    const steps = this.parsePattern(pattern)
    const allowedChars = this.validation.patternValidation.allowedCharacters[type]

    for (let i = 0; i < steps.length; i++) {
      const step = steps[i]

      // 检查长度
      if (step.length !== 4) {
        errors.push(`第${i + 1}个四分音符长度不正确，应为4个字符，实际为${step.length}个字符`)
      }

      // 检查字符
      for (let j = 0; j < step.length; j++) {
        const char = step[j]
        if (!allowedChars.includes(char)) {
          errors.push(`第${i + 1}个四分音符第${j + 1}个字符'${char}'不在允许的字符列表中: ${allowedChars.join(', ')}`)
        }
      }
    }

    return {
      valid: errors.length === 0,
      errors
    }
  }

  /**
   * 获取符号映射信息
   * @param symbol - 符号
   * @param type - 类型：'hat' 或 'drum'
   * @returns 符号映射信息
   */
  getSymbolMapping(symbol: string, type: 'hat' | 'drum') {
    if (!this.symbolMappings[type] || !this.symbolMappings[type][symbol as keyof typeof this.symbolMappings.hat]) {
      return null
    }
    return this.symbolMappings[type][symbol as keyof typeof this.symbolMappings.hat]
  }

  /**
   * 获取音频文件路径
   * @param symbol - 符号
   * @param type - 类型：'hat' 或 'drum'
   * @returns 音频文件路径
   */
  getAudioFilePath(symbol: string, type: 'hat' | 'drum'): string | null {
    const mapping = this.getSymbolMapping(symbol, type)
    if (!mapping || !mapping.audioFile) {
      return null
    }
    return `${this.config.playbackEngine.audioFiles.basePath}${mapping.audioFile}`
  }

  /**
   * 计算播放时序
   * @param bpm - 每分钟节拍数
   * @returns 时序信息
   */
  calculateTiming(bpm: number) {
    const sixteenthNoteDuration = 60 / (bpm * 4) // 秒
    const quarterNoteDuration = 60 / bpm // 秒
    const sixteenthNoteInterval = sixteenthNoteDuration * 1000 // 毫秒

    return {
      bpm,
      sixteenthNoteDuration,
      quarterNoteDuration,
      sixteenthNoteInterval
    }
  }

  /**
   * 生成播放序列
   * @param hatPattern - 踩镲模式
   * @param drumPattern - 鼓模式
   * @returns 播放序列数组
   */
  generatePlaybackSequence(hatPattern: string, drumPattern: string) {
    const hatSteps = this.parsePattern(hatPattern)
    const drumSteps = this.parsePattern(drumPattern)

    const totalSixteenthNotes = Math.max(
      hatSteps.reduce((sum, step) => sum + step.length, 0),
      drumSteps.reduce((sum, step) => sum + step.length, 0)
    )

    const sequence = []

    for (let sixteenthNote = 0; sixteenthNote < totalSixteenthNotes; sixteenthNote++) {
      // 计算当前十六分音符对应的字符
      let hatChar = '0'
      let drumChar = '0'
      let currentQuarterNote = 0

      // 计算hat字符
      let remaining = sixteenthNote
      for (let i = 0; i < hatSteps.length; i++) {
        const step = hatSteps[i] || '0000'
        if (remaining < step.length) {
          hatChar = step[remaining] || '0'
          currentQuarterNote = i
          break
        }
        remaining -= step.length
      }

      // 计算drum字符
      remaining = sixteenthNote
      for (let i = 0; i < drumSteps.length; i++) {
        const step = drumSteps[i] || '0000'
        if (remaining < step.length) {
          drumChar = step[remaining] || '0'
          break
        }
        remaining -= step.length
      }

      sequence.push({
        sixteenthNote,
        quarterNote: currentQuarterNote,
        beat: Math.floor(sixteenthNote / 4),
        hatChar,
        drumChar,
        hatAudio: this.getAudioFilePath(hatChar, 'hat'),
        drumAudio: this.getAudioFilePath(drumChar, 'drum')
      })
    }

    return sequence
  }

  /**
   * 转换旧版本符号到新版本
   * @param pattern - 包含旧符号的模式
   * @param type - 类型：'hat' 或 'drum'
   * @returns 转换后的模式
   */
  migrateLegacySymbols(pattern: string, type: 'hat' | 'drum'): string {
    if (!this.config.legacySupport.enabled) {
      return pattern
    }

    const migration = this.config.legacySupport.migration[type]
    let migratedPattern = pattern

    for (const [oldSymbol, newSymbol] of Object.entries(migration)) {
      const regex = new RegExp(oldSymbol, 'g')
      migratedPattern = migratedPattern.replace(regex, newSymbol)
    }

    return migratedPattern
  }

  /**
   * 获取所有可用的符号
   * @param type - 类型：'hat' 或 'drum'
   * @returns 符号数组
   */
  getAvailableSymbols(type: 'hat' | 'drum'): string[] {
    return Object.keys(this.symbolMappings[type] || {})
  }

  /**
   * 获取符号说明文档
   * @returns 符号说明
   */
  getSymbolDocumentation() {
    const doc: any = {
      hat: {},
      drum: {}
    }

    for (const [type, symbols] of Object.entries(this.symbolMappings)) {
      for (const [symbol, mapping] of Object.entries(symbols)) {
        doc[type][symbol] = {
          name: mapping.name,
          chinese: mapping.chinese,
          audioFile: mapping.audioFile,
          legacy: mapping.legacy
        }
      }
    }

    return doc
  }
}

// 创建单例实例
const drumParser = new DrumParser()

export default drumParser
