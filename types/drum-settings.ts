/**
 * 架子鼓游戏设置类型定义
 * 用于支持键盘和智能鞋垫双输入模式
 */

import type { PressureThresholds } from './sensor'

/**
 * 架子鼓输入模式
 */
export type DrumInputMode = 'keyboard' | 'insole'

/**
 * 架子鼓动作映射配置
 * 定义K键和S键分别绑定到哪些鞋垫动作信号
 */
export interface DrumActionMapping {
  kActions: number[]  // K键绑定的动作信号列表 (1-6)
  sActions: number[]  // S键绑定的动作信号列表 (1-6)
}

/**
 * 架子鼓游戏设置
 */
export interface DrumSettings {
  inputMode: DrumInputMode           // 输入模式
  actionMapping: DrumActionMapping   // 动作映射配置
  pressureThresholds?: PressureThresholds  // 压力阈值（仅鞋垫模式需要）
}

/**
 * 默认配置预设
 */
export const DRUM_PRESETS = {
  // 预设1: 左右脚分离（最常用）
  LEFT_RIGHT_SPLIT: {
    name: '左右脚分离',
    description: 'K键=左脚所有动作，S键=右脚所有动作',
    mapping: {
      kActions: [1, 3, 5] as number[],  // 点左脚、踏左脚、跺左脚
      sActions: [2, 4, 6] as number[],  // 点右脚、踏右脚、跺右脚
    }
  },

  // 预设2: 点踏分离
  TAP_STEP_SPLIT: {
    name: '点踏分离',
    description: 'K键=点脚动作，S键=踏脚+跺脚动作',
    mapping: {
      kActions: [1, 2] as number[],     // 点左脚、点右脚
      sActions: [3, 4, 5, 6] as number[],  // 踏左脚、踏右脚、跺左脚、跺右脚
    }
  },

  // 预设3: 单脚模式（适合只有一只鞋垫的情况）
  SINGLE_FOOT: {
    name: '单脚模式',
    description: 'K键=点脚，S键=踏脚+跺脚',
    mapping: {
      kActions: [1, 2] as number[],     // 点左脚、点右脚
      sActions: [3, 4, 5, 6] as number[],  // 踏左脚、踏右脚、跺左脚、跺右脚
    }
  },
}

/**
 * 默认设置
 */
export const DEFAULT_DRUM_SETTINGS: DrumSettings = {
  inputMode: 'keyboard',
  actionMapping: DRUM_PRESETS.LEFT_RIGHT_SPLIT.mapping,
  pressureThresholds: {
    footPressureThreshold: 500,   // 与演奏模式保持一致
    heelPressureThreshold: 500,   // 与演奏模式保持一致
    stepPressureThreshold: 500,   // 与演奏模式保持一致
  },
}

/**
 * 动作信号的元数据
 */
export const INSOLE_ACTION_METADATA = [
  { signal: 1, icon: '↖', name: '点左脚', description: '脚掌压力增大' },
  { signal: 2, icon: '↗', name: '点右脚', description: '脚掌压力增大' },
  { signal: 3, icon: '⬅', name: '踏左脚', description: '脚掌+脚跟同时增大' },
  { signal: 4, icon: '➡', name: '踏右脚', description: '脚掌+脚跟同时增大' },
  { signal: 5, icon: '↙', name: '跺左脚', description: '脚跟压力增大' },
  { signal: 6, icon: '↘', name: '跺右脚', description: '脚跟压力增大' },
] as const
