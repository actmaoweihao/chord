/**
 * 架子鼓输入映射工具
 * 负责将智能鞋垫的动作信号映射到架子鼓按键(K/S)
 */

import type { DrumActionMapping } from '@/types/drum-settings'
import type { GameAction } from '@/types/sensor'

/**
 * 将鞋垫动作信号映射到架子鼓按键
 *
 * @param signal - 鞋垫动作信号 (1-6)
 * @param mapping - 动作映射配置
 * @returns 'k' | 's' | null - 对应的按键，如果信号未绑定则返回null
 *
 * @example
 * const mapping = { kActions: [1, 3, 5], sActions: [2, 4, 6] }
 * mapInsoleSignalToDrumKey(1, mapping) // 'k' (点左脚映射到K键)
 * mapInsoleSignalToDrumKey(2, mapping) // 's' (点右脚映射到S键)
 * mapInsoleSignalToDrumKey(7, mapping) // null (无效信号)
 */
export function mapInsoleSignalToDrumKey(
  signal: number,
  mapping: DrumActionMapping
): 'k' | 's' | null {
  // 验证信号有效性
  if (signal < 1 || signal > 6) {
    console.warn(`⚠️ 无效的动作信号: ${signal}`)
    return null
  }

  // 检查是否映射到K键
  if (mapping.kActions.includes(signal)) {
    return 'k'
  }

  // 检查是否映射到S键
  if (mapping.sActions.includes(signal)) {
    return 's'
  }

  // 信号未被绑定
  return null
}

/**
 * 从GameAction对象提取信号并映射到按键
 *
 * @param gameAction - 游戏动作对象
 * @param mapping - 动作映射配置
 * @returns 'k' | 's' | null
 */
export function mapGameActionToDrumKey(
  gameAction: GameAction | null,
  mapping: DrumActionMapping
): 'k' | 's' | null {
  if (!gameAction || gameAction.data.signal === 0) {
    return null
  }

  return mapInsoleSignalToDrumKey(gameAction.data.signal, mapping)
}

/**
 * 验证动作映射配置的有效性
 *
 * @param mapping - 动作映射配置
 * @returns 验证结果对象
 */
export function validateDrumActionMapping(mapping: DrumActionMapping): {
  isValid: boolean
  errors: string[]
} {
  const errors: string[] = []

  // 1. 检查K键和S键不能都为空
  if (mapping.kActions.length === 0 && mapping.sActions.length === 0) {
    errors.push('K键和S键至少要绑定一个动作')
  }

  // 2. 检查信号范围有效性
  const allSignals = [...mapping.kActions, ...mapping.sActions]
  const invalidSignals = allSignals.filter(s => s < 1 || s > 6)
  if (invalidSignals.length > 0) {
    errors.push(`包含无效的信号值: ${invalidSignals.join(', ')}`)
  }

  // 3. 检查是否有重复绑定（同一个信号不能同时绑定到K和S）
  const kSet = new Set(mapping.kActions)
  const sSet = new Set(mapping.sActions)
  const intersection = [...kSet].filter(x => sSet.has(x))
  if (intersection.length > 0) {
    errors.push(`以下信号被重复绑定到K和S键: ${intersection.join(', ')}`)
  }

  // 4. 检查数组中是否有重复元素
  if (mapping.kActions.length !== kSet.size) {
    errors.push('K键的动作列表中有重复元素')
  }
  if (mapping.sActions.length !== sSet.size) {
    errors.push('S键的动作列表中有重复元素')
  }

  return {
    isValid: errors.length === 0,
    errors,
  }
}

/**
 * 获取映射配置的可读描述
 *
 * @param mapping - 动作映射配置
 * @returns 可读的描述文本
 */
export function getActionMappingDescription(mapping: DrumActionMapping): string {
  const actionNames: Record<number, string> = {
    1: '点左脚',
    2: '点右脚',
    3: '踏左脚',
    4: '踏右脚',
    5: '跺左脚',
    6: '跺右脚',
  }

  const kDesc = mapping.kActions.length > 0
    ? mapping.kActions.map(s => actionNames[s]).join('、')
    : '未绑定'

  const sDesc = mapping.sActions.length > 0
    ? mapping.sActions.map(s => actionNames[s]).join('、')
    : '未绑定'

  return `K键: ${kDesc}\nS键: ${sDesc}`
}

/**
 * 将配置保存到localStorage
 *
 * @param mapping - 动作映射配置
 * @param key - 存储键名
 */
export function saveDrumActionMapping(
  mapping: DrumActionMapping,
  key: string = 'drum_action_mapping'
): void {
  try {
    localStorage.setItem(key, JSON.stringify(mapping))
    console.log('✅ 动作映射配置已保存')
  } catch (error) {
    console.error('❌ 保存配置失败:', error)
  }
}

/**
 * 从localStorage加载配置
 *
 * @param key - 存储键名
 * @returns 动作映射配置，如果不存在则返回null
 */
export function loadDrumActionMapping(
  key: string = 'drum_action_mapping'
): DrumActionMapping | null {
  try {
    const stored = localStorage.getItem(key)
    if (!stored) {
      return null
    }

    const mapping = JSON.parse(stored) as DrumActionMapping

    // 验证加载的配置
    const validation = validateDrumActionMapping(mapping)
    if (!validation.isValid) {
      console.warn('⚠️ 加载的配置无效:', validation.errors)
      return null
    }

    console.log('✅ 动作映射配置已加载')
    return mapping
  } catch (error) {
    console.error('❌ 加载配置失败:', error)
    return null
  }
}
