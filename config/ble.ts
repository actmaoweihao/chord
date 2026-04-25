/**
 * BLE (Bluetooth Low Energy) 配置常量
 * 用于智能鞋垫设备的蓝牙通信
 */

/** BLE服务和特征值配置 */
export const BLE_CONFIG = {
  // Nordic UART Service (NUS) UUID
  SERVICE_UUID: '6e400001-b5a3-f393-e0a9-e50e24dcca9e',

  // TX特征值UUID (设备 → 浏览器)
  TX_CHARACTERISTIC_UUID: '6e400003-b5a3-f393-e0a9-e50e24dcca9e',

  // RX特征值UUID (浏览器 → 设备)
  RX_CHARACTERISTIC_UUID: '6e400002-b5a3-f393-e0a9-e50e24dcca9e',

  // 设备名称
  DEVICE_NAMES: {
    LEFT: 'Smart_Inshoes_L',
    RIGHT: 'Smart_Inshoes_R',
  },
} as const

/** 数据包帧头常量 */
export const FRAME_HEADER = 0xA55A

/** 指令码常量 */
export const OPCODES = {
  SAMPLING_DATA: 0x0001,  // 采样数据（实际硬件使用，协议文档可能不同版本）
  // SAMPLING_DATA: 0x0004,  // 协议文档版本（备用）
} as const

/** CRC8多项式 */
export const CRC8_POLY = 0x07

/** 数据包结构常量 */
export const PACKET_STRUCTURE = {
  FRAME_HEADER_SIZE: 2,    // 帧头长度
  VERSION_SIZE: 1,         // 版本号长度
  LENGTH_SIZE: 2,          // 长度字段长度
  OPCODE_SIZE: 2,          // 指令码长度
  CHECKSUM_SIZE: 1,        // 校验码长度
  HEADER_SIZE: 7,          // 头部总长度 (2+1+2+2)

  // 负载结构（根据硬件协议文档）
  PAYLOAD_META_SIZE: 9,    // 负载元信息长度 (1+4+4: 左右脚标识+开始时间戳+结束时间戳)
  FRAME_SIZE: 44,          // 单帧数据长度 (32+6+6)
  FRAME_COUNT: 5,          // 帧数量

  // 完整包长度 = 头部(7) + 负载元信息(9) + 采样数据(5×44=220) + 校验(1) = 237字节
  TOTAL_PACKET_SIZE: 237,
} as const

/** 传感器布局常量 */
export const SENSOR_LAYOUT = {
  TOTAL_SENSORS: 16,

  // 🔥 右脚传感器布局
  RIGHT_FOOT: {
    FOOT_SENSORS: [0, 1, 2, 3, 4, 5, 6, 7],  // 🟢 前掌：S0-S7（8个传感器）
    MIDDLE_SENSORS: [8, 9],                   // 🟡 中足：S8, S9（2个传感器）
    HEEL_SENSORS: [10, 11, 12, 13, 14, 15],  // 🔴 脚跟：S10-S15（6个传感器）
  },

  // 🔥 左脚传感器布局（与右脚规则相同）
  LEFT_FOOT: {
    FOOT_SENSORS: [0, 1, 2, 3, 4, 5, 6, 7],  // 🟢 前掌：S0-S7（8个传感器）
    MIDDLE_SENSORS: [8, 9],                   // 🟡 中足：S8, S9（2个传感器）
    HEEL_SENSORS: [10, 11, 12, 13, 14, 15],  // 🔴 脚跟：S10-S15（6个传感器）
  },

  // ⚠️ 向后兼容：保留旧的通用配置
  FOOT_SENSORS: [0, 1, 2, 3, 4, 5, 6, 7],
  MIDDLE_SENSORS: [8, 9],
  HEEL_SENSORS: [10, 11, 12, 13, 14, 15],
} as const

/** 压力传感器ADC最大值 */
export const ADC_MAX_VALUE = 4095

/** 默认压力阈值 */
export const DEFAULT_PRESSURE_THRESHOLDS = {
  footPressureThreshold: 350,   // 点脚阈值（降低以提高灵敏度，减少延迟感）
  heelPressureThreshold: 300,   // 跺脚阈值（降低以提高灵敏度）
  stepPressureThreshold: 450,   // 踏脚阈值（需要双脚同时用力，保持相对较高）
} as const

/** 判定窗口 (毫秒) */
export const TIMING_WINDOWS = {
  PERFECT: 70,   // ±70ms
  GOOD: 120,     // ±120ms
} as const
