/**
 * SensorProcessor - 传感器数据处理类
 * 负责分析压力数据并识别用户的脚部动作
 *
 * 主要功能:
 * - 压力数据分析(脚掌、脚跟、总压力)
 * - 动作识别(点脚、踏脚、跺脚)
 * - 动作信号生成(1-6)
 * - 置信度计算
 */

import { DEFAULT_PRESSURE_THRESHOLDS, SENSOR_LAYOUT } from '@/config/ble'
import type { SensorData, GameAction, GameActionType, PressureAnalysis, PressureThresholds, DualThresholdConfig } from '@/types/sensor'
import { GameActionType as ActionType } from '@/types/sensor'

// 🔥 性能优化：调试模式开关（生产环境请设为false）
const DEBUG_MODE = false  // true: 输出详细日志, false: 仅输出关键日志

// 设备状态（用于双阈值检测）
interface DeviceState {
  tapWasBelow: boolean    // 点脚：前掌压力是否已降至低阈值以下
  stompWasBelow: boolean  // 跺脚：脚跟压力是否已降至低阈值以下
  stepWasBelow: boolean   // 踏脚：全掌压力是否已降至低阈值以下
}

export class SensorProcessor {
  // 🔥 新版：双阈值配置
  private useDualThreshold: boolean = false
  private dualThresholdConfig?: DualThresholdConfig

  // 🔥 旧版：单阈值配置（向后兼容）
  private footPressureThreshold: number
  private heelPressureThreshold: number
  private stepPressureThreshold: number

  // 历史数据(用于前后帧对比)
  private lastSensorData: Map<string, SensorData> = new Map()

  // 🔥 双阈值状态跟踪
  private deviceStates: Map<string, DeviceState> = new Map()

  // 回调函数
  private onActionCallback?: (action: GameAction) => void

  constructor(thresholds?: Partial<PressureThresholds>) {
    // 初始化阈值
    this.footPressureThreshold = thresholds?.footPressureThreshold ?? DEFAULT_PRESSURE_THRESHOLDS.footPressureThreshold
    this.heelPressureThreshold = thresholds?.heelPressureThreshold ?? DEFAULT_PRESSURE_THRESHOLDS.heelPressureThreshold
    this.stepPressureThreshold = thresholds?.stepPressureThreshold ?? DEFAULT_PRESSURE_THRESHOLDS.stepPressureThreshold

    console.log('✅ SensorProcessor 初始化成功')
    console.log('⚙️ 压力阈值:', this.getThresholds())
  }

  /**
   * 处理传感器数据
   */
  processSensorData(sensorData: SensorData): void {
    const startTime = performance.now()

    if (DEBUG_MODE) console.log(`🔬 处理传感器数据: ${sensorData.deviceId.substring(0, 8)}...`)

    // 分析压力数据
    const pressureAnalysis = this.analyzePressure(sensorData)

    // 识别动作
    const gameAction = this.identifyAction(sensorData, pressureAnalysis)

    // 触发动作回调(只有有效动作才回调)
    if (gameAction.data.signal !== 0) {
      // 🔥 禁用高频日志，避免影响性能
      if (DEBUG_MODE) console.log(`🎯 识别到动作: 信号=${gameAction.data.signal}, 类型=${gameAction.actionType}, 置信度=${(gameAction.confidence * 100).toFixed(0)}%`)

      // 存储处理耗时
      const actionTime = performance.now()
      ;(window as any).__sensorProcessTime = actionTime - startTime

      // 🔥 左右脚延迟对比
      const isLeftFoot = sensorData.metadata.isLeftFoot as boolean
      const packetReceiveTime = (window as any).__lastPacketReceiveTime
      if (packetReceiveTime) {
        const totalDelay = actionTime - packetReceiveTime
        console.log(`👟 ${isLeftFoot ? '左脚' : '右脚'} 总处理延迟: ${totalDelay.toFixed(2)}ms`)
      }

      this.onActionCallback?.(gameAction)
    }

    // 保存历史数据
    this.lastSensorData.set(sensorData.deviceId, sensorData)
  }

  /**
   * 分析压力数据（🔥 支持左右脚不同的传感器布局）
   */
  private analyzePressure(sensorData: SensorData): PressureAnalysis {
    const pressureSensors = sensorData.pressureSensors

    if (pressureSensors.length !== SENSOR_LAYOUT.TOTAL_SENSORS) {
      return { footPressure: 0, heelPressure: 0, totalPressure: 0 }
    }

    // 🔥 根据左右脚选择对应的传感器布局
    const isLeftFoot = sensorData.metadata.isLeftFoot as boolean
    const layout = isLeftFoot ? SENSOR_LAYOUT.LEFT_FOOT : SENSOR_LAYOUT.RIGHT_FOOT

    // 脚掌压力
    let footPressure = 0
    for (let i of layout.FOOT_SENSORS) {
      footPressure += pressureSensors[i]
    }

    // 脚跟压力
    let heelPressure = 0
    for (let i of layout.HEEL_SENSORS) {
      heelPressure += pressureSensors[i]
    }

    // 总压力
    const totalPressure = pressureSensors.reduce((sum, p) => sum + p, 0)

    if (DEBUG_MODE) console.log(`💪 压力分析[${isLeftFoot ? '左脚' : '右脚'}]: 脚掌=${footPressure.toFixed(1)}, 脚跟=${heelPressure.toFixed(1)}, 总=${totalPressure.toFixed(1)}`)

    return { footPressure, heelPressure, totalPressure }
  }

  /**
   * 识别动作
   */
  private identifyAction(
    currentData: SensorData,
    pressureAnalysis: PressureAnalysis
  ): GameAction {
    // 🔥 根据配置选择不同的识别逻辑
    if (this.useDualThreshold && this.dualThresholdConfig) {
      return this.identifyActionDualThreshold(currentData, pressureAnalysis)
    } else {
      return this.identifyActionSingleThreshold(currentData, pressureAnalysis)
    }
  }

  /**
   * 🔥 新版：双阈值动作识别（先低于低阈值，再高于高阈值）
   */
  private identifyActionDualThreshold(
    currentData: SensorData,
    pressureAnalysis: PressureAnalysis
  ): GameAction {
    if (!this.dualThresholdConfig) {
      return this.createEmptyAction(currentData, 'no_dual_threshold_config')
    }

    const deviceId = currentData.deviceId
    const isLeftFoot = currentData.metadata.isLeftFoot as boolean
    const { footPressure, heelPressure, totalPressure } = pressureAnalysis

    // 获取或初始化设备状态
    if (!this.deviceStates.has(deviceId)) {
      this.deviceStates.set(deviceId, {
        tapWasBelow: false,
        stompWasBelow: false,
        stepWasBelow: false,
      })
    }
    const state = this.deviceStates.get(deviceId)!

    let actionType: GameActionType = ActionType.TAP
    let signal = 0
    let confidence = 0
    let reason = ''

    // 🔥 根据左右脚选择对应的阈值配置
    const thresholds = isLeftFoot ? this.dualThresholdConfig.left : this.dualThresholdConfig.right
    const { tapLowThreshold, tapHighThreshold, stompLowThreshold, stompHighThreshold, 
            stepLowThreshold, stepHighThreshold } = thresholds

    // 1. 踏脚检测（全掌压力）
    if (totalPressure < stepLowThreshold) {
      state.stepWasBelow = true
    } else if (state.stepWasBelow && totalPressure > stepHighThreshold) {
      actionType = ActionType.COMPLEX_CHORD
      signal = isLeftFoot ? 3 : 4
      confidence = Math.min(totalPressure / stepHighThreshold / 2, 1.0)
      reason = 'step_dual_threshold_triggered'
      state.stepWasBelow = false  // 重置状态
      if (DEBUG_MODE) console.log(`✅ 踏脚（双阈值）: ${isLeftFoot ? '左' : '右'} (信号${signal})`)
    }
    // 2. 点脚检测（前掌压力）
    else if (footPressure < tapLowThreshold) {
      state.tapWasBelow = true
    } else if (state.tapWasBelow && footPressure > tapHighThreshold) {
      actionType = ActionType.TAP
      signal = isLeftFoot ? 1 : 2
      confidence = Math.min(footPressure / tapHighThreshold / 2, 1.0)
      reason = 'tap_dual_threshold_triggered'
      state.tapWasBelow = false  // 重置状态
      if (DEBUG_MODE) console.log(`✅ 点脚（双阈值）: ${isLeftFoot ? '左' : '右'} (信号${signal})`)
    }
    // 3. 跺脚检测（脚跟压力）
    else if (heelPressure < stompLowThreshold) {
      state.stompWasBelow = true
    } else if (state.stompWasBelow && heelPressure > stompHighThreshold) {
      actionType = ActionType.DRUM
      signal = isLeftFoot ? 5 : 6
      confidence = Math.min(heelPressure / stompHighThreshold / 2, 1.0)
      reason = 'stomp_dual_threshold_triggered'
      state.stompWasBelow = false  // 重置状态
      if (DEBUG_MODE) console.log(`✅ 跺脚（双阈值）: ${isLeftFoot ? '左' : '右'} (信号${signal})`)
    }
    else {
      reason = 'dual_threshold_waiting'
    }

    return {
      id: `${deviceId}_${Date.now()}`,
      actionType,
      timestamp: currentData.timestamp,
      data: {
        signal,
        reason,
        isLeftFoot,
        footPressure,
        heelPressure,
        totalPressure,
      },
      deviceId,
      confidence,
    }
  }

  /**
   * 🔥 旧版：单阈值动作识别（基于压力变化）
   */
  private identifyActionSingleThreshold(
    currentData: SensorData,
    pressureAnalysis: PressureAnalysis
  ): GameAction {
    const deviceId = currentData.deviceId
    const isLeftFoot = currentData.metadata.isLeftFoot as boolean
    const { footPressure: currentFootPressure, heelPressure: currentHeelPressure } = pressureAnalysis

    // 获取历史数据
    const lastData = this.lastSensorData.get(deviceId)
    if (!lastData) {
      return this.createEmptyAction(currentData, 'no_historical_data')
    }

    // 分析历史数据的压力
    const lastPressureAnalysis = this.analyzePressure(lastData)
    const { footPressure: lastFootPressure, heelPressure: lastHeelPressure } = lastPressureAnalysis

    // 计算压力变化
    const footPressureChange = currentFootPressure - lastFootPressure
    const heelPressureChange = currentHeelPressure - lastHeelPressure

    if (DEBUG_MODE) console.log(`📈 压力变化: 脚掌Δ=${footPressureChange.toFixed(1)}, 脚跟Δ=${heelPressureChange.toFixed(1)}`)

    // 识别动作类型
    let actionType: GameActionType = ActionType.TAP
    let signal = 0
    let confidence = 0
    let reason = ''

    // 1. 踏脚(脚掌+脚跟同时增大)
    if (
      footPressureChange > this.stepPressureThreshold &&
      heelPressureChange > this.stepPressureThreshold
    ) {
      actionType = ActionType.COMPLEX_CHORD
      signal = isLeftFoot ? 3 : 4
      confidence = this.calculateConfidence(footPressureChange, heelPressureChange)
      reason = 'step_detected'
      if (DEBUG_MODE) console.log(`✅ 踏脚: ${isLeftFoot ? '左' : '右'} (信号${signal})`)
    }
    // 2. 点脚(脚掌压力增大)
    else if (footPressureChange > this.footPressureThreshold) {
      actionType = ActionType.TAP
      signal = isLeftFoot ? 1 : 2
      confidence = this.calculateConfidence(footPressureChange, 0)
      reason = 'tap_detected'
      if (DEBUG_MODE) console.log(`✅ 点脚: ${isLeftFoot ? '左' : '右'} (信号${signal})`)
    }
    // 3. 跺脚(脚跟压力增大)
    else if (heelPressureChange > this.heelPressureThreshold) {
      actionType = ActionType.DRUM
      signal = isLeftFoot ? 5 : 6
      confidence = this.calculateConfidence(0, heelPressureChange)
      reason = 'stomp_detected'
      if (DEBUG_MODE) console.log(`✅ 跺脚: ${isLeftFoot ? '左' : '右'} (信号${signal})`)
    }
    else {
      reason = 'no_significant_change'
    }

    return {
      id: `${deviceId}_${Date.now()}`,
      actionType,
      timestamp: currentData.timestamp,
      data: {
        signal,
        reason,
        isLeftFoot,
        footPressure: currentFootPressure,
        heelPressure: currentHeelPressure,
        footPressureChange,
        heelPressureChange,
      },
      deviceId,
      confidence,
    }
  }

  /**
   * 创建空动作
   */
  private createEmptyAction(sensorData: SensorData, reason: string): GameAction {
    return {
      id: `${sensorData.deviceId}_${Date.now()}`,
      actionType: ActionType.TAP,
      timestamp: sensorData.timestamp,
      data: { signal: 0, reason },
      deviceId: sensorData.deviceId,
      confidence: 0,
    }
  }

  /**
   * 计算置信度
   * 基于压力变化幅度,范围0-1
   */
  private calculateConfidence(footChange: number, heelChange: number): number {
    const maxChange = Math.max(footChange, heelChange)
    // 假设200为满置信度的压力变化
    return Math.min(maxChange / 200, 1.0)
  }

  /**
   * 设置压力阈值（旧版单阈值）
   */
  setPressureThresholds(thresholds: Partial<PressureThresholds>): void {
    this.useDualThreshold = false  // 切换到单阈值模式
    if (thresholds.footPressureThreshold !== undefined) {
      this.footPressureThreshold = thresholds.footPressureThreshold
    }
    if (thresholds.heelPressureThreshold !== undefined) {
      this.heelPressureThreshold = thresholds.heelPressureThreshold
    }
    if (thresholds.stepPressureThreshold !== undefined) {
      this.stepPressureThreshold = thresholds.stepPressureThreshold
    }
    console.log('⚙️ 阈值已更新（单阈值模式）:', this.getThresholds())
  }

  /**
   * 🔥 新增：设置双阈值配置
   */
  setDualThresholdConfig(config: DualThresholdConfig): void {
    this.useDualThreshold = true  // 切换到双阈值模式
    this.dualThresholdConfig = config
    this.deviceStates.clear()  // 清空状态
    console.log('⚙️ 双阈值配置已更新:', config)
  }

  /**
   * 🔥 新增：获取双阈值配置
   */
  getDualThresholdConfig(): DualThresholdConfig | undefined {
    return this.dualThresholdConfig
  }

  /**
   * 🔥 新增：检查是否使用双阈值模式
   */
  isUsingDualThreshold(): boolean {
    return this.useDualThreshold
  }

  /**
   * 获取当前阈值
   */
  getThresholds(): PressureThresholds {
    return {
      footPressureThreshold: this.footPressureThreshold,
      heelPressureThreshold: this.heelPressureThreshold,
      stepPressureThreshold: this.stepPressureThreshold,
    }
  }

  /**
   * 重置历史数据
   */
  resetHistory(): void {
    this.lastSensorData.clear()
    console.log('🔄 历史数据已重置')
  }

  /**
   * 设置动作回调
   */
  onAction(callback: (action: GameAction) => void): void {
    this.onActionCallback = callback
  }

  /**
   * 获取动作图标(用于UI显示)
   */
  static getActionIcon(signal: number): string {
    const icons: Record<number, string> = {
      1: '↖',  // 点左脚
      2: '↗',  // 点右脚
      3: '⬅',  // 踏左脚
      4: '➡',  // 踏右脚
      5: '↙',  // 跺左脚
      6: '↘',  // 跺右脚
    }
    return icons[signal] || '❓'
  }

  /**
   * 获取动作名称(用于UI显示)
   */
  static getActionName(signal: number): string {
    const names: Record<number, string> = {
      1: '点左脚',
      2: '点右脚',
      3: '踏左脚',
      4: '踏右脚',
      5: '跺左脚',
      6: '跺右脚',
    }
    return names[signal] || '未知动作'
  }
}
