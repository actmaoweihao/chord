/**
 * 传感器数据类型定义
 * 用于智能鞋垫设备的数据处理
 */

/** IMU数据 (加速度计 + 陀螺仪) */
export interface IMUData {
  accelerometerX: number
  accelerometerY: number
  accelerometerZ: number
  gyroscopeX: number
  gyroscopeY: number
  gyroscopeZ: number
  magnetometerX?: number
  magnetometerY?: number
  magnetometerZ?: number
}

/** 传感器数据 */
export interface SensorData {
  timestamp: Date
  deviceId: string
  pressureSensors: number[]      // 16个压力值
  imuData: IMUData              // 加速度+陀螺仪数据
  processed: boolean             // 是否已处理
  signalType: string             // 信号类型
  qualityScore: number           // 质量分数
  rawData?: Uint8Array          // 原始数据
  tags: string[]                // 标签(如'left_foot', 'right_foot')
  metadata: Record<string, any> // 元数据
}

/** 游戏动作类型枚举 */
export enum GameActionType {
  TAP = 'tap',                    // 点脚
  DRUM = 'drum',                  // 跺脚
  COMPLEX_CHORD = 'complexChord', // 踏脚
  HOLD = 'hold',                  // 保持(保留)
  SWIPE = 'swipe',                // 滑动(保留)
}

/** 游戏动作 */
export interface GameAction {
  id: string
  actionType: GameActionType
  timestamp: Date
  data: {
    signal: number               // 0-6的信号值 (0=无效, 1-6=有效动作)
    reason: string               // 识别原因
    isLeftFoot?: boolean         // 是否左脚
    footPressure?: number        // 脚掌压力
    heelPressure?: number        // 脚跟压力
    footPressureChange?: number  // 脚掌压力变化
    heelPressureChange?: number  // 脚跟压力变化
    [key: string]: any
  }
  deviceId: string
  confidence: number             // 置信度 (0-1)
}

/** 设备类型 */
export type DeviceType = 'left' | 'right'

/** 设备信息 */
export interface DeviceInfo {
  id: string
  name: string
  type: DeviceType
  connected: boolean
  device?: BluetoothDevice
  server?: BluetoothRemoteGATTServer
  characteristic?: BluetoothRemoteGATTCharacteristic
  batteryLevel?: number          // 电池电量 (可选)
}

/** BLE数据包结构 */
export interface BleDataPacket {
  frameHeader: number      // 0xA55A
  version: number          // 版本号
  length: number           // 负载长度
  opcode: number           // 指令码 (0x0001)
  payload: Uint8Array      // 数据负载
  checksum: number         // CRC8 校验
  timestamp: Date          // 接收时间戳
  deviceId: string         // 设备 ID
}

/** 单帧传感器数据 */
export interface SensorFrame {
  frameIndex: number           // 帧索引 (0-4)
  timestamp: number            // 时间戳 (ms)
  pressureData: number[]       // 16 路压力数据
  imuData: {
    accelX: number             // 加速度 X
    accelY: number             // 加速度 Y
    accelZ: number             // 加速度 Z
    gyroX: number              // 陀螺仪 X
    gyroY: number              // 陀螺仪 Y
    gyroZ: number              // 陀螺仪 Z
  }
}

/** 采样数据 */
export interface SamplingData {
  isLeftFoot: boolean          // 是否左脚
  sampleCount: number          // 采样点个数
  startTimestamp: number       // 起始时间戳
  endTimestamp: number         // 结束时间戳
  frames: SensorFrame[]        // 5 帧数据
}

/** 压力阈值配置（旧版单阈值，已弃用但保留兼容） */
export interface PressureThresholds {
  footPressureThreshold: number    // 脚掌压力阈值 (默认50)
  heelPressureThreshold: number    // 脚跟压力阈值 (默认30)
  stepPressureThreshold: number    // 踏脚压力阈值 (默认80)
}

/** 双阈值配置（新版 - 左右脚独立） */
export interface DualThresholdConfig {
  // 左脚
  left: {
    tapLowThreshold: number     // 点脚：前掌压力先低于此值
    tapHighThreshold: number    // 点脚：然后高于此值
    stompLowThreshold: number   // 跺脚：脚跟压力先低于此值
    stompHighThreshold: number  // 跺脚：然后高于此值
    stepLowThreshold: number    // 踏脚：全掌压力先低于此值
    stepHighThreshold: number   // 踏脚：然后高于此值
  }
  
  // 右脚
  right: {
    tapLowThreshold: number     // 点脚：前掌压力先低于此值
    tapHighThreshold: number    // 点脚：然后高于此值
    stompLowThreshold: number   // 跺脚：脚跟压力先低于此值
    stompHighThreshold: number  // 跺脚：然后高于此值
    stepLowThreshold: number    // 踏脚：全掌压力先低于此值
    stepHighThreshold: number   // 踏脚：然后高于此值
  }
}

/** 高级动作识别参数 */
export interface AdvancedDetectionParams {
  // 上升沿检测
  risingEdgeRate: number           // 上升沿速率阈值 (压力变化/ms) 默认0.5
  risingEdgeWindow: number         // 上升沿检测时间窗口 (ms) 默认50

  // 防抖动
  debounceTime: number             // 防抖动时间 (ms) 默认100
  minActionInterval: number        // 最小动作间隔 (ms) 默认150

  // 置信度
  minConfidence: number            // 最小置信度阈值 (0-1) 默认0.3
  confidenceDecayRate: number      // 置信度衰减速率 默认0.9

  // 组合动作
  comboTimeout: number             // 组合动作超时 (ms) 默认500
  enableComboDetection: boolean    // 是否启用组合动作检测 默认false

  // 灵敏度
  sensitivity: number              // 全局灵敏度倍数 (0.5-2.0) 默认1.0
}

/** 压力分析结果 */
export interface PressureAnalysis {
  footPressure: number      // 脚掌总压力
  heelPressure: number      // 脚跟总压力
  totalPressure: number     // 总压力
}

// ============================================
// 数据收集系统类型定义
// ============================================

/** 原始数据帧记录 */
export interface RawDataFrameRecord {
  id: string                    // 唯一ID (frame_timestamp_random)
  deviceId: string              // 设备ID
  deviceName: string            // 设备名称

  // 🔥 计算机接收时间
  receiveTime: number           // 高精度接收时间 (performance.now(), 相对时间)
  receiveTimeAbsolute: Date     // 绝对时间 (Date对象)

  // 🔥 硬件设备时间戳（从数据包中解析）
  hardwareStartTime?: number    // 硬件开始时间戳 (ms, 设备相对时间)
  hardwareEndTime?: number      // 硬件结束时间戳 (ms, 设备相对时间)

  // 🔥 包间隔时间（电脑侧测量）
  packetInterval?: number       // 包间隔 (ms, 当前包与上一个包在电脑上的接收时间差)

  dataLength: number            // 数据长度（字节）
  rawData: Uint8Array          // 原始数据
  parsed?: {                    // 可选的解析结果
    frameHeader: number         // 帧头 (0xA55A)
    version: number             // 版本号
    opcode: number             // 指令码
    payloadLength: number       // 负载长度
    isLeftFoot?: boolean        // 是否左脚
    sampleCount?: number        // 采样数
  }
}

/** 数据收集器配置 */
export interface DataCollectorConfig {
  maxFrames: number             // 最大缓存帧数（默认1000）
  autoExport: boolean           // 是否自动导出（默认false）
  exportInterval: number        // 自动导出间隔（毫秒，默认60000）
  includeRawData: boolean       // 导出时是否包含原始数据（默认true）
}

/** 数据收集统计 */
export interface DataCollectorStats {
  totalFrames: number           // 总帧数
  totalBytes: number            // 总字节数
  startTime: number | null      // 开始收集时间 (performance.now())
  endTime: number | null        // 结束收集时间 (performance.now())
  duration: number              // 持续时长（毫秒）
  frameRate: number             // 帧速率（帧/秒）
  dataRate: number              // 数据速率（字节/秒）
  deviceCounts: Record<string, number>  // 各设备的帧数统计
}
