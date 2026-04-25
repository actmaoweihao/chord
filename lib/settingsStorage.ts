/**
 * 设置管理工具 - 用于保存和加载游戏设置到 localStorage
 */

import type { DualThresholdConfig } from '@/types/sensor'

export interface SavedGameSettings {
  // 输入模式
  inputMode: "insole" | "keyboard"
  bpm?: number  // 🔥 添加这行
  
  // 🔥 新增：双阈值配置（新版）
  dualThresholdConfig?: DualThresholdConfig
  
  // 压力阈值设置（旧版，保留兼容）
  footPressureThreshold: number
  heelPressureThreshold: number
  stepPressureThreshold: number

  // 音频设置
  includeDrums: boolean
  includeBass: boolean
  bgMusicVolume?: number  // 🔥 背景音乐音量 (0-1)
  drumVolume?: number     // 🥁 鼓音量倍率 (0-3)
  chordVolume?: number    // 🎹 和弦音量倍率 (0-5)
  chordSustain?: number   // 🎼 和弦延音倍率 (0.3-3)

  // 歌词设置
  lyricsScrollSpeed: number

  // 和弦模式
  chordMode: "auto" | "manual"

  // 按键映射
  keyMapping: {
    tapLeft: string
    tapRight: string
    stepLeft: string
    stepRight: string
    stompLeft: string
    stompRight: string
  }
}

const STORAGE_KEY = 'musicHero_gameSettings'

/**
 * 加载保存的设置
 */
export function loadGameSettings(): SavedGameSettings | null {
  if (typeof window === 'undefined') return null

  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (!saved) return null

    const parsed = JSON.parse(saved)
    console.log('✅ 从 localStorage 加载设置:', parsed)
    return parsed
  } catch (error) {
    console.error('❌ 加载设置失败:', error)
    return null
  }
}

/**
 * 保存设置
 */
export function saveGameSettings(settings: SavedGameSettings): boolean {
  if (typeof window === 'undefined') return false

  try {
    const serialized = JSON.stringify(settings)
    localStorage.setItem(STORAGE_KEY, serialized)
    console.log('✅ 设置已保存到 localStorage:', settings)
    return true
  } catch (error) {
    console.error('❌ 保存设置失败:', error)
    return false
  }
}

/**
 * 清除保存的设置
 */
export function clearGameSettings(): boolean {
  if (typeof window === 'undefined') return false

  try {
    localStorage.removeItem(STORAGE_KEY)
    console.log('✅ 已清除保存的设置')
    return true
  } catch (error) {
    console.error('❌ 清除设置失败:', error)
    return false
  }
}

/**
 * 获取默认设置
 */
export function getDefaultSettings(): SavedGameSettings {
  return {
    inputMode: 'insole',
    // 🔥 双阈值配置默认值（左右脚独立）
    dualThresholdConfig: {
      left: {
        tapLowThreshold: 100,
        tapHighThreshold: 800,
        stompLowThreshold: 100,
        stompHighThreshold: 800,
        stepLowThreshold: 200,
        stepHighThreshold: 1500,
      },
      right: {
        tapLowThreshold: 100,
        tapHighThreshold: 800,
        stompLowThreshold: 100,
        stompHighThreshold: 800,
        stepLowThreshold: 200,
        stepHighThreshold: 1500,
      },
    },
    // 旧版单阈值（保留兼容）
    footPressureThreshold: 500,
    heelPressureThreshold: 500,
    stepPressureThreshold: 500,
    includeDrums: true,
    includeBass: true,
    bgMusicVolume: 0.5,  // 🔥 默认背景音乐音量 50%
    drumVolume: 1.0,     // 🥁 默认鼓音量 100%
    chordVolume: 1.0,    // 🎹 默认和弦音量 100%
    chordSustain: 1.0,   // 🎼 默认和弦延音 100%
    lyricsScrollSpeed: 1.0,
    chordMode: 'auto',
    keyMapping: {
      tapLeft: 'Q',
      tapRight: 'W',
      stepLeft: 'E',
      stepRight: 'R',
      stompLeft: 'T',
      stompRight: 'Y',
    },
  }
}
