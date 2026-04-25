/**
 * DataCollector - 数据帧收集服务
 * 用于记录和分析从智能鞋垫接收到的原始数据帧
 *
 * 主要功能:
 * - 记录原始数据帧（包含高精度时间戳）
 * - 数据查询和过滤
 * - 统计信息计算
 * - 数据导出（JSON/CSV）
 * - 自动内存管理
 */

import type {
  RawDataFrameRecord,
  DataCollectorConfig,
  DataCollectorStats
} from '@/types/sensor'

// 🔥 调试模式开关（生产环境请设为false）
const DEBUG_MODE = false  // true: 输出详细解析日志, false: 仅输出关键日志（BluetoothService已开启详细日志）

// 默认配置
const DEFAULT_CONFIG: DataCollectorConfig = {
  maxFrames: 1000,
  autoExport: false,
  exportInterval: 60000,
  includeRawData: true,
}

export class DataCollector {
  // 配置
  private config: DataCollectorConfig

  // 数据存储
  private frames: RawDataFrameRecord[] = []

  // 收集状态
  private isCollecting: boolean = false
  private startTime: number | null = null
  private lastExportTime: number | null = null

  // 事件回调
  private onNewFrameCallback?: (frame: RawDataFrameRecord) => void
  private onBufferFullCallback?: () => void
  private onStatsUpdateCallback?: (stats: DataCollectorStats) => void

  constructor(config?: Partial<DataCollectorConfig>) {
    this.config = { ...DEFAULT_CONFIG, ...config }
    console.log('✅ DataCollector 初始化成功')
    console.log('⚙️ 配置:', this.config)
  }

  /**
   * 记录单个数据帧
   */
  recordFrame(data: {
    deviceId: string
    deviceName: string
    receiveTime: number
    data: Uint8Array
    packetInterval?: number
  }): RawDataFrameRecord {
    // 生成唯一ID
    const id = `frame_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`

    // 尝试解析数据包基本信息（包括硬件时间戳）
    const parseResult = this.tryParseFrameHeader(data.data)

    // 创建记录
    const record: RawDataFrameRecord = {
      id,
      deviceId: data.deviceId,
      deviceName: data.deviceName,
      receiveTime: data.receiveTime,
      receiveTimeAbsolute: new Date(),
      hardwareStartTime: parseResult.hardwareStartTime,
      hardwareEndTime: parseResult.hardwareEndTime,
      packetInterval: data.packetInterval,
      dataLength: data.data.length,
      rawData: data.data,
      parsed: parseResult.parsed,
    }

    // 添加到缓冲区
    this.frames.push(record)

    // 检查缓冲区大小
    if (this.frames.length > this.config.maxFrames) {
      // FIFO：删除最旧的帧
      this.frames.shift()
      this.onBufferFullCallback?.()
    }

    // 触发新帧回调
    this.onNewFrameCallback?.(record)

    // 触发统计更新回调
    this.onStatsUpdateCallback?.(this.getStats())

    console.log(`✅ 数据帧已记录: ID=${id.substring(0, 20)}..., 总计${this.frames.length}帧`)

    return record
  }

  /**
   * 尝试解析数据帧头部和硬件时间戳
   */
  private tryParseFrameHeader(data: Uint8Array): {
    parsed?: RawDataFrameRecord['parsed']
    hardwareStartTime?: number
    hardwareEndTime?: number
  } {
    try {
      if (data.length < 7) {
        console.warn(`⚠️ 数据包太短: ${data.length} 字节`)
        return {}
      }

      const frameHeader = (data[0] << 8) | data[1]
      const version = data[2]
      const payloadLength = (data[3] << 8) | data[4]
      const opcode = (data[5] << 8) | data[6]

      if (DEBUG_MODE) console.log(`🔍 解析数据包: 帧头=0x${frameHeader.toString(16)}, 负载长度=${payloadLength}, 指令码=0x${opcode.toString(16)}`)

      // 如果有足够的数据，尝试解析采样信息
      let isLeftFoot: boolean | undefined
      let sampleCount: number | undefined
      let hardwareStartTime: number | undefined
      let hardwareEndTime: number | undefined

      if (opcode === 0x0001 && data.length >= 7 + 9) {
        // 解析负载数据（指令码 0x0001 = 采样数据，实际硬件使用）
        const payload = data.slice(7, 7 + payloadLength)

        if (payload.length >= 9) {
          const firstByte = payload[0]
          isLeftFoot = (firstByte & 0x80) === 0
          sampleCount = firstByte & 0x7F

          // 🔥 解析硬件时间戳（大端模式，单位：毫秒）
          // 注意：使用无符号右移确保正数
          hardwareStartTime = ((payload[1] << 24) | (payload[2] << 16) | (payload[3] << 8) | payload[4]) >>> 0
          hardwareEndTime = ((payload[5] << 24) | (payload[6] << 16) | (payload[7] << 8) | payload[8]) >>> 0

          if (DEBUG_MODE) {
            console.log(`⏱️ 硬件时间戳: 开始=${hardwareStartTime}ms, 结束=${hardwareEndTime}ms, 持续=${hardwareEndTime - hardwareStartTime}ms`)
            console.log(`📊 采样信息: ${isLeftFoot ? '左脚' : '右脚'}, ${sampleCount}帧`)
          }

          // 🔥 额外调试：打印原始字节
          if (DEBUG_MODE) {
            console.log(`🔬 时间戳原始字节:`)
            console.log(`  开始: [${payload[1]}, ${payload[2]}, ${payload[3]}, ${payload[4]}]`)
            console.log(`  结束: [${payload[5]}, ${payload[6]}, ${payload[7]}, ${payload[8]}]`)
          }
        }
      }

      return {
        parsed: {
          frameHeader,
          version,
          opcode,
          payloadLength,
          isLeftFoot,
          sampleCount,
        },
        hardwareStartTime,
        hardwareEndTime,
      }
    } catch (error) {
      console.warn('⚠️ 解析帧头失败:', error)
      return {}
    }
  }

  /**
   * 开始收集
   */
  startCollecting(): void {
    if (this.isCollecting) {
      console.warn('⚠️ 已经在收集中')
      return
    }

    this.isCollecting = true
    this.startTime = performance.now()
    console.log('🎬 开始收集数据帧')
  }

  /**
   * 停止收集
   */
  stopCollecting(): void {
    if (!this.isCollecting) {
      console.warn('⚠️ 当前未在收集中')
      return
    }

    this.isCollecting = false
    console.log('⏹️ 停止收集数据帧')
    console.log('📊 收集统计:', this.getStats())
  }

  /**
   * 获取所有数据帧
   */
  getFrames(): RawDataFrameRecord[] {
    return [...this.frames]
  }

  /**
   * 按设备ID获取数据帧
   */
  getFramesByDevice(deviceId: string): RawDataFrameRecord[] {
    return this.frames.filter(f => f.deviceId === deviceId)
  }

  /**
   * 按时间范围获取数据帧
   */
  getFramesByTimeRange(startTime: number, endTime: number): RawDataFrameRecord[] {
    return this.frames.filter(
      f => f.receiveTime >= startTime && f.receiveTime <= endTime
    )
  }

  /**
   * 获取最新的N帧数据
   */
  getLatestFrames(count: number): RawDataFrameRecord[] {
    return this.frames.slice(-count)
  }

  /**
   * 获取统计信息
   */
  getStats(): DataCollectorStats {
    const totalFrames = this.frames.length
    const totalBytes = this.frames.reduce((sum, f) => sum + f.dataLength, 0)

    const startTime = this.startTime
    const endTime = this.isCollecting ? performance.now() : (this.startTime ?? 0)
    const duration = startTime ? endTime - startTime : 0

    const frameRate = duration > 0 ? (totalFrames / duration) * 1000 : 0
    const dataRate = duration > 0 ? (totalBytes / duration) * 1000 : 0

    // 统计各设备的帧数
    const deviceCounts: Record<string, number> = {}
    for (const frame of this.frames) {
      deviceCounts[frame.deviceName] = (deviceCounts[frame.deviceName] || 0) + 1
    }

    return {
      totalFrames,
      totalBytes,
      startTime,
      endTime: this.isCollecting ? null : endTime,
      duration,
      frameRate,
      dataRate,
      deviceCounts,
    }
  }

  /**
   * 导出为JSON
   */
  exportToJSON(includeRawData: boolean = this.config.includeRawData): string {
    const exportData = this.frames.map(frame => {
      const exported: any = {
        id: frame.id,
        deviceId: frame.deviceId,
        deviceName: frame.deviceName,
        // 计算机接收时间
        receiveTime: frame.receiveTime,
        receiveTimeAbsolute: frame.receiveTimeAbsolute.toISOString(),
        // 包间隔
        packetInterval: frame.packetInterval,
        // 硬件时间戳
        hardwareStartTime: frame.hardwareStartTime,
        hardwareEndTime: frame.hardwareEndTime,
        // 其他信息
        dataLength: frame.dataLength,
        parsed: frame.parsed,
      }

      if (includeRawData) {
        // 将 Uint8Array 转换为普通数组
        exported.rawData = Array.from(frame.rawData)
      }

      return exported
    })

    return JSON.stringify({
      exportTime: new Date().toISOString(),
      stats: this.getStats(),
      frames: exportData,
    }, null, 2)
  }

  /**
   * 导出为CSV
   */
  exportToCSV(): string {
    const headers = [
      'ID',
      '设备ID',
      '设备名称',
      '计算机接收时间(相对ms)',
      '计算机接收时间(绝对)',
      '包间隔(ms)',
      '硬件开始时间(ms)',
      '硬件结束时间(ms)',
      '硬件持续时长(ms)',
      '数据长度',
      '帧头',
      '版本',
      '指令码',
      '负载长度',
      '左/右脚',
      '采样数',
      '原始数据(Hex)'
    ]

    const rows = this.frames.map(frame => {
      const hardwareDuration = (frame.hardwareStartTime !== undefined && frame.hardwareEndTime !== undefined)
        ? (frame.hardwareEndTime - frame.hardwareStartTime).toString()
        : ''

      return [
        frame.id,
        frame.deviceId,
        frame.deviceName,
        frame.receiveTime.toFixed(3),
        frame.receiveTimeAbsolute.toISOString(),
        frame.packetInterval?.toFixed(2) ?? '',
        frame.hardwareStartTime?.toString() ?? '',
        frame.hardwareEndTime?.toString() ?? '',
        hardwareDuration,
        frame.dataLength.toString(),
        frame.parsed?.frameHeader?.toString(16).toUpperCase() ?? '',
        frame.parsed?.version?.toString() ?? '',
        frame.parsed?.opcode?.toString(16).toUpperCase() ?? '',
        frame.parsed?.payloadLength?.toString() ?? '',
        frame.parsed?.isLeftFoot !== undefined ? (frame.parsed.isLeftFoot ? '左脚' : '右脚') : '',
        frame.parsed?.sampleCount?.toString() ?? '',
        this.arrayToHex(frame.rawData)
      ]
    })

    return [
      headers.join(','),
      ...rows.map(row => row.join(','))
    ].join('\n')
  }

  /**
   * 将 Uint8Array 转换为十六进制字符串
   */
  private arrayToHex(data: Uint8Array): string {
    return Array.from(data)
      .map(b => b.toString(16).padStart(2, '0').toUpperCase())
      .join(' ')
  }

  /**
   * 下载JSON文件
   */
  downloadJSON(filename?: string): void {
    const json = this.exportToJSON()
    const blob = new Blob([json], { type: 'application/json' })
    const url = URL.createObjectURL(blob)

    const a = document.createElement('a')
    a.href = url
    a.download = filename || `data_frames_${Date.now()}.json`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)

    console.log(`📥 已下载: ${a.download}`)
  }

  /**
   * 下载CSV文件
   */
  downloadCSV(filename?: string): void {
    const csv = this.exportToCSV()
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }) // BOM for Excel
    const url = URL.createObjectURL(blob)

    const a = document.createElement('a')
    a.href = url
    a.download = filename || `data_frames_${Date.now()}.csv`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)

    console.log(`📥 已下载: ${a.download}`)
  }

  /**
   * 清空所有数据
   */
  clearFrames(): void {
    this.frames = []
    this.startTime = null
    this.lastExportTime = null
    console.log('🗑️ 已清空所有数据帧')
  }

  /**
   * 设置新帧回调
   */
  onNewFrame(callback: (frame: RawDataFrameRecord) => void): void {
    this.onNewFrameCallback = callback
  }

  /**
   * 设置缓冲区满回调
   */
  onBufferFull(callback: () => void): void {
    this.onBufferFullCallback = callback
  }

  /**
   * 设置统计更新回调
   */
  onStatsUpdate(callback: (stats: DataCollectorStats) => void): void {
    this.onStatsUpdateCallback = callback
  }

  /**
   * 检查是否正在收集
   */
  isCollectingData(): boolean {
    return this.isCollecting
  }

  /**
   * 更新配置
   */
  updateConfig(config: Partial<DataCollectorConfig>): void {
    this.config = { ...this.config, ...config }
    console.log('⚙️ 配置已更新:', this.config)
  }

  /**
   * 获取当前配置
   */
  getConfig(): DataCollectorConfig {
    return { ...this.config }
  }
}
