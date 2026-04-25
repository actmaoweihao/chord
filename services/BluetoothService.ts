/**
 * BluetoothService - 蓝牙设备管理服务
 * 基于Web Bluetooth API实现智能鞋垫设备的连接和数据接收
 *
 * 主要功能:
 * - 设备扫描和连接
 * - 数据接收和缓冲管理
 * - 数据包解析(BLE协议)
 * - 设备状态管理
 */

import { BLE_CONFIG, FRAME_HEADER, OPCODES, CRC8_POLY, PACKET_STRUCTURE } from '@/config/ble'
import type { DeviceInfo, SensorData, BleDataPacket, SensorFrame } from '@/types/sensor'

// 🔥 性能优化：调试模式开关（生产环境请设为false）
const DEBUG_MODE = false  // true: 输出详细日志到控制台, false: 数据直接写入CSV

export class BluetoothService {
  // 设备管理
  private devices: Map<string, DeviceInfo> = new Map()

  // 数据缓冲管理
  private dataBuffers: Map<string, Uint8Array> = new Map()
  private expectedLengths: Map<string, number> = new Map()

  // 🔥 记录上一个包的接收时间（用于计算包间隔）
  private lastPacketReceiveTime: Map<string, number> = new Map()
  
  // 🔥 记录设备连接时间（用于计算连接时长）
  private deviceConnectTime: Map<string, number> = new Map()
  
  // 🔥 记录最后一次数据接收时间（用于诊断断连原因）
  private lastDataReceiveTime: Map<string, number> = new Map()

  // 事件回调
  private onDataCallback?: (data: SensorData) => void
  private onDeviceStateCallback?: (device: DeviceInfo) => void
  private onDeviceDisconnectCallback?: (device: DeviceInfo) => void  // 🔥 新增：断连回调
  private onRawDataCallback?: (data: {
    deviceId: string
    deviceName: string
    receiveTime: number
    receiveTimeAbsolute: Date
    data: Uint8Array
    packetInterval?: number
  }) => void

  constructor() {
    // 检查浏览器支持
    if (!navigator.bluetooth) {
      console.error('❌ 当前浏览器不支持 Web Bluetooth API')
      console.log('💡 请使用 Chrome 56+, Edge 79+, 或 Opera 43+')
      console.log('💡 确保网站运行在 HTTPS 或 localhost')
      throw new Error('Web Bluetooth API 不被支持')
    }

    // 检查HTTPS环境
    if (location.protocol !== 'https:' && location.hostname !== 'localhost') {
      console.warn('⚠️ Web Bluetooth API 需要 HTTPS 或 localhost 环境')
    }

    console.log('✅ BluetoothService 初始化成功')
  }

  /**
   * 扫描并请求设备连接
   * 注意: 必须由用户手势(如点击)触发,不能自动调用
   */
  async requestDevice(): Promise<DeviceInfo | null> {
    try {
      console.log('🔍 请求蓝牙设备...')

      // 请求设备(会弹出设备选择器)
      const device = await navigator.bluetooth.requestDevice({
        filters: [
          { namePrefix: 'Smart_Inshoes' },
          { namePrefix: 'Smart' },
        ],
        optionalServices: [BLE_CONFIG.SERVICE_UUID],
      })

      console.log(`✅ 选择设备: ${device.name} (ID: ${device.id})`)

      // 创建设备信息
      const deviceInfo: DeviceInfo = {
        id: device.id,
        name: device.name || 'Unknown Device',
        type: this.detectDeviceType(device.name || ''),
        connected: false,
        device,
      }

      this.devices.set(device.id, deviceInfo)
      return deviceInfo

    } catch (error) {
      if ((error as Error).name === 'NotFoundError') {
        console.log('ℹ️ 用户取消选择设备')
      } else {
        console.error('❌ 请求设备失败:', error)
      }
      return null
    }
  }

  /**
   * 连接设备（带重试逻辑）
   */
  async connectDevice(deviceInfo: DeviceInfo, retryCount: number = 3): Promise<boolean> {
    for (let attempt = 1; attempt <= retryCount; attempt++) {
      try {
        if (!deviceInfo.device) {
          throw new Error('设备对象不存在')
        }

        console.log(`🔗 开始连接设备: ${deviceInfo.name} (尝试 ${attempt}/${retryCount})`)

        // 🔥 如果设备已连接GATT，先断开
        if (deviceInfo.device.gatt?.connected) {
          console.log('⚠️ 设备已连接GATT，先断开...')
          deviceInfo.device.gatt.disconnect()
          await this.delay(500) // 等待断开完成
        }

        // 连接GATT服务器
        const server = await deviceInfo.device.gatt?.connect()
        if (!server) {
          throw new Error('GATT服务器连接失败')
        }

        deviceInfo.server = server
        console.log('✅ GATT服务器已连接')

        // 🔥 等待连接稳定
        await this.delay(300)

        // 🔥 检查连接是否仍然活跃
        if (!server.connected) {
          throw new Error('GATT服务器在获取服务前断开')
        }

        // 获取主服务
        const service = await server.getPrimaryService(BLE_CONFIG.SERVICE_UUID)
        console.log(`✅ 获取到服务: ${service.uuid}`)

        // 🔥 再次检查连接
        if (!server.connected) {
          throw new Error('GATT服务器在获取特征值前断开')
        }

        // 获取TX特征值(设备 → 浏览器)
        const characteristic = await service.getCharacteristic(
          BLE_CONFIG.TX_CHARACTERISTIC_UUID
        )
        console.log(`✅ 获取到 TX 特征值: ${characteristic.uuid}`)

        deviceInfo.characteristic = characteristic

        // 监听设备断开事件
        deviceInfo.device.addEventListener('gattserverdisconnected', (event: Event) => {
          // 🔥 收集断连诊断信息
          const now = Date.now()
          const connectTime = this.deviceConnectTime.get(deviceInfo.id)
          const lastDataTime = this.lastDataReceiveTime.get(deviceInfo.id)
          
          // 计算连接时长
          const connectionDuration = connectTime ? (now - connectTime) / 1000 : 0
          
          // 计算距离最后一次数据接收的时间
          const timeSinceLastData = lastDataTime ? (now - lastDataTime) / 1000 : null
          
          // 🔥 详细的断连日志
          console.log(`🔌 ========== 设备断开连接 ==========`)
          console.log(`📱 设备名称: ${deviceInfo.name}`)
          console.log(`🆔 设备ID: ${deviceInfo.id}`)
          console.log(`⏱️  连接时长: ${connectionDuration.toFixed(2)} 秒`)
          
          if (timeSinceLastData !== null) {
            console.log(`📊 距最后数据: ${timeSinceLastData.toFixed(2)} 秒`)
            
            // 🔥 推测断连原因
            if (timeSinceLastData > 5) {
              console.log(`❌ 可能原因: 数据传输中断 (${timeSinceLastData.toFixed(1)}秒无数据)`)
              console.log(`💡 建议: 检查设备电量、距离或蓝牙信号`)
            } else if (timeSinceLastData > 1) {
              console.log(`⚠️ 可能原因: 信号不稳定`)
              console.log(`💡 建议: 减少设备距离或移除障碍物`)
            } else {
              console.log(`ℹ️ 可能原因: 正常断开或设备关机`)
            }
          } else {
            console.log(`📊 距最后数据: N/A (从未接收到数据)`)
            console.log(`❌ 可能原因: 连接建立失败或设备未发送数据`)
            console.log(`💡 建议: 检查设备是否正常工作`)
          }
          
          console.log(`🔄 状态: 准备自动重连...`)
          console.log(`=====================================`)
          
          // 更新设备状态
          deviceInfo.connected = false
          deviceInfo.server = undefined
          deviceInfo.characteristic = undefined
          this.onDeviceStateCallback?.(deviceInfo)
          
          // 🔥 触发断连回调，由DeviceContext处理自动重连
          this.onDeviceDisconnectCallback?.(deviceInfo)
        })

        // 启动数据通知
        await this.startNotifications(deviceInfo)

        deviceInfo.connected = true
        this.devices.set(deviceInfo.id, deviceInfo)
        this.onDeviceStateCallback?.(deviceInfo)

        // 🔥 记录连接时间
        this.deviceConnectTime.set(deviceInfo.id, Date.now())

        console.log(`🎉 设备连接成功: ${deviceInfo.name}`)
        return true

      } catch (error) {
        console.error(`❌ 连接设备失败 (尝试 ${attempt}/${retryCount}):`, error)

        // 🔥 如果不是最后一次尝试，等待后重试
        if (attempt < retryCount) {
          const delayMs = 1000 * attempt // 递增延迟: 1s, 2s, 3s
          console.log(`⏳ ${delayMs}ms 后重试...`)
          await this.delay(delayMs)
        } else {
          // 最后一次尝试失败
          deviceInfo.connected = false
          this.onDeviceStateCallback?.(deviceInfo)
          return false
        }
      }
    }

    return false
  }

  /**
   * 延迟函数
   */
  private delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms))
  }

  /**
   * 启动数据通知
   */
  private async startNotifications(deviceInfo: DeviceInfo): Promise<void> {
    if (!deviceInfo.characteristic) {
      throw new Error('特征值不存在')
    }

    // 启用通知
    await deviceInfo.characteristic.startNotifications()
    console.log('🔔 已启用数据通知')

    // 监听数据
    deviceInfo.characteristic.addEventListener(
      'characteristicvaluechanged',
      (event: Event) => {
        const target = event.target as BluetoothRemoteGATTCharacteristic
        const value = target.value
        if (value) {
          this.handleDataReceived(value, deviceInfo.id)
        }
      }
    )
  }

  /**
   * 断开设备连接
   */
  async disconnectDevice(deviceId: string): Promise<void> {
    const deviceInfo = this.devices.get(deviceId)
    if (!deviceInfo || !deviceInfo.device) return

    try {
      if (deviceInfo.device.gatt?.connected) {
        deviceInfo.device.gatt.disconnect()
      }
      deviceInfo.connected = false
      deviceInfo.server = undefined
      deviceInfo.characteristic = undefined
      this.devices.set(deviceId, deviceInfo)
      this.onDeviceStateCallback?.(deviceInfo)
      
      // 🔥 清理时间记录
      this.deviceConnectTime.delete(deviceId)
      this.lastDataReceiveTime.delete(deviceId)
      this.lastPacketReceiveTime.delete(deviceId)
      
      console.log(`✅ 设备已断开: ${deviceInfo.name}`)
    } catch (error) {
      console.error('❌ 断开设备失败:', error)
    }
  }

  /**
   * 处理接收到的数据
   */
  private handleDataReceived(dataView: DataView, deviceId: string): void {
    // 将DataView转换为Uint8Array
    const data = new Uint8Array(dataView.buffer)

    // 🔥 更新最后数据接收时间
    this.lastDataReceiveTime.set(deviceId, Date.now())

    // 添加到缓冲区
    this.addToBuffer(deviceId, data)

    // 处理缓冲数据
    this.processBuffer(deviceId)
  }

  /**
   * 添加数据到缓冲区
   */
  private addToBuffer(deviceId: string, data: Uint8Array): void {
    const existingBuffer = this.dataBuffers.get(deviceId)

    if (existingBuffer) {
      // 合并数组
      const newBuffer = new Uint8Array(existingBuffer.length + data.length)
      newBuffer.set(existingBuffer)
      newBuffer.set(data, existingBuffer.length)
      this.dataBuffers.set(deviceId, newBuffer)
    } else {
      this.dataBuffers.set(deviceId, data)
    }
  }

  /**
   * 处理缓冲区数据
   */
  private processBuffer(deviceId: string): void {
    const buffer = this.dataBuffers.get(deviceId)
    if (!buffer || buffer.length === 0) return

    // 如果还没有确定期望长度,解析头部
    if (!this.expectedLengths.has(deviceId) || this.expectedLengths.get(deviceId) === 0) {
      if (buffer.length < PACKET_STRUCTURE.HEADER_SIZE) {
        return
      }

      // 检查帧头(大端模式)
      const frameHeader = (buffer[0] << 8) | buffer[1]
      if (frameHeader !== FRAME_HEADER) {
        this.dataBuffers.set(deviceId, new Uint8Array())
        return
      }

      // 解析长度字段(大端模式)
      const length = (buffer[3] << 8) | buffer[4]
      const totalLength = PACKET_STRUCTURE.HEADER_SIZE + length + PACKET_STRUCTURE.CHECKSUM_SIZE
      this.expectedLengths.set(deviceId, totalLength)
    }

    const expectedLength = this.expectedLengths.get(deviceId)!

    // 检查是否有完整数据包
    if (buffer.length >= expectedLength) {
      // 提取完整数据包
      const packetData = buffer.slice(0, expectedLength)
      const remainingData = buffer.slice(expectedLength)

      // 更新缓冲区
      this.dataBuffers.set(deviceId, remainingData)
      this.expectedLengths.set(deviceId, 0)

      // 解析数据包
      this.parseDataPacket(packetData, deviceId)

      // 递归处理剩余数据
      if (remainingData.length > 0) {
        this.processBuffer(deviceId)
      }
    }
  }

  /**
   * 解析数据包
   */
  private parseDataPacket(data: Uint8Array, deviceId: string): void {
    try {
      // 🔥 记录接收时间（完整包接收完成时）
      const receiveTime = performance.now()
      const receiveTimeAbsolute = new Date()
      // 存储到全局，用于后续延迟计算
      ;(window as any).__lastPacketReceiveTime = receiveTime

      // 解析帧头
      const frameHeader = (data[0] << 8) | data[1]
      if (frameHeader !== FRAME_HEADER) {
        if (DEBUG_MODE) console.warn(`⚠️ 无效的帧头: 0x${frameHeader.toString(16)}，跳过`)
        return
      }

      // 解析版本、长度、指令码
      const version = data[2]
      const length = (data[3] << 8) | data[4]
      const opcode = (data[5] << 8) | data[6]

      // 提取负载
      const payload = data.slice(PACKET_STRUCTURE.HEADER_SIZE, PACKET_STRUCTURE.HEADER_SIZE + length)
      const checksum = data[PACKET_STRUCTURE.HEADER_SIZE + length]

      // 验证校验码
      const crcValid = this.verifyCRC8(data.slice(0, PACKET_STRUCTURE.HEADER_SIZE + length), checksum)
      if (!crcValid) {
        return // 🔥 校验失败直接返回，不触发回调
      }

      // 🔥 数据收集钩子 - 只在完整且有效的数据包时触发
      if (this.onRawDataCallback && opcode === OPCODES.SAMPLING_DATA) {
        const deviceInfo = this.devices.get(deviceId)

        // 🔥 计算包间隔（简单的时间差）
        let packetInterval: number | undefined
        const lastReceiveTime = this.lastPacketReceiveTime.get(deviceId)

        if (lastReceiveTime !== undefined) {
          packetInterval = receiveTime - lastReceiveTime

          if (DEBUG_MODE) {
            console.log(`📦 包间隔: ${packetInterval.toFixed(2)}ms`)
          }
        }

        // 🔥 更新上一个包的接收时间
        this.lastPacketReceiveTime.set(deviceId, receiveTime)

        this.onRawDataCallback({
          deviceId,
          deviceName: deviceInfo?.name || 'Unknown Device',
          receiveTime,
          receiveTimeAbsolute,
          data: new Uint8Array(data), // 传递完整的数据包
          packetInterval,
        })
      }

      // 解析采样数据(指令码 0x0001)
      if (opcode === OPCODES.SAMPLING_DATA) {
        this.parseSamplingData(payload, deviceId)
      }

    } catch (error) {
      console.error('❌ 解析数据包失败:', error)
    }
  }

  /**
   * 验证CRC8校验码
   */
  private verifyCRC8(data: Uint8Array, checksum: number): boolean {
    let crc = 0

    for (let byte of data) {
      crc ^= byte
      for (let i = 0; i < 8; i++) {
        if ((crc & 0x80) !== 0) {
          crc = ((crc << 1) ^ CRC8_POLY) & 0xFF
        } else {
          crc = (crc << 1) & 0xFF
        }
      }
    }

    return crc === checksum
  }

  /**
   * 解析采样数据
   */
  private parseSamplingData(payload: Uint8Array, deviceId: string): void {
    if (payload.length < 9) {
      console.error('❌ 负载数据不足')
      return
    }

    // 解析第一个字节
    const firstByte = payload[0]
    const isLeftFoot = (firstByte & 0x80) === 0
    const sampleCount = firstByte & 0x7F

    // 解析时间戳(大端模式)
    const startTimestamp =
      (payload[1] << 24) | (payload[2] << 16) | (payload[3] << 8) | payload[4]
    const endTimestamp =
      (payload[5] << 24) | (payload[6] << 16) | (payload[7] << 8) | payload[8]

    // 解析5帧数据
    const frames = this.parseFrames(
      payload.slice(9),
      sampleCount,
      startTimestamp,
      endTimestamp
    )

    // 只使用第一帧数据(与Flutter版本一致)
    if (frames.length > 0) {
      const firstFrame = frames[0]

      const sensorData: SensorData = {
        timestamp: new Date(),
        deviceId,
        pressureSensors: firstFrame.pressureData,
        imuData: {
          accelerometerX: firstFrame.imuData.accelX,
          accelerometerY: firstFrame.imuData.accelY,
          accelerometerZ: firstFrame.imuData.accelZ,
          gyroscopeX: firstFrame.imuData.gyroX,
          gyroscopeY: firstFrame.imuData.gyroY,
          gyroscopeZ: firstFrame.imuData.gyroZ,
        },
        processed: false,
        signalType: 'raw',
        qualityScore: 1.0,
        rawData: payload,
        tags: [isLeftFoot ? 'left_foot' : 'right_foot'],
        metadata: {
          frameTimestamp: firstFrame.timestamp,
          isLeftFoot,
          frameIndex: 0,
        },
      }

      // 触发回调
      this.onDataCallback?.(sensorData)
    }
  }

  /**
   * 解析5帧数据
   */
  private parseFrames(
    data: Uint8Array,
    sampleCount: number,
    startTimestamp: number,
    endTimestamp: number
  ): SensorFrame[] {
    const frameCount = PACKET_STRUCTURE.FRAME_COUNT
    const frameSize = PACKET_STRUCTURE.FRAME_SIZE
    const frames: SensorFrame[] = []

    const timeStep = (endTimestamp - startTimestamp) / (frameCount - 1)

    for (let i = 0; i < frameCount; i++) {
      const offset = i * frameSize
      if (offset + frameSize > data.length) break

      const frameData = data.slice(offset, offset + frameSize)
      const frameTimestamp = Math.round(startTimestamp + timeStep * i)

      // 解析压力数据(前32字节,16个传感器,小端模式)
      const pressureData: number[] = []
      for (let j = 0; j < 16; j++) {
        const lowByte = frameData[j * 2]
        const highByte = frameData[j * 2 + 1]
        const adcValue = (highByte << 8) | lowByte
        pressureData.push(adcValue)
      }

      // 解析IMU数据(后12字节,小端模式,有符号)
      const imuData = {
        accelX: this.parseSignedShort(frameData[32], frameData[33]),
        accelY: this.parseSignedShort(frameData[34], frameData[35]),
        accelZ: this.parseSignedShort(frameData[36], frameData[37]),
        gyroX: this.parseSignedShort(frameData[38], frameData[39]),
        gyroY: this.parseSignedShort(frameData[40], frameData[41]),
        gyroZ: this.parseSignedShort(frameData[42], frameData[43]),
      }

      frames.push({
        frameIndex: i,
        timestamp: frameTimestamp,
        pressureData,
        imuData,
      })
    }

    return frames
  }

  /**
   * 解析有符号16位整数(小端模式)
   */
  private parseSignedShort(lowByte: number, highByte: number): number {
    const value = (highByte << 8) | lowByte
    return value > 32767 ? value - 65536 : value
  }

  /**
   * 识别设备类型(左脚/右脚)
   */
  private detectDeviceType(name: string): 'left' | 'right' {
    const lowerName = name.toLowerCase()
    if (lowerName.includes('_l') || lowerName.includes('left')) {
      return 'left'
    }
    if (lowerName.includes('_r') || lowerName.includes('right')) {
      return 'right'
    }
    return 'left' // 默认左脚
  }

  /**
   * 设置数据回调
   */
  onData(callback: (data: SensorData) => void): void {
    this.onDataCallback = callback
  }

  /**
   * 设置设备状态回调
   */
  onDeviceState(callback: (device: DeviceInfo) => void): void {
    this.onDeviceStateCallback = callback
  }

  /**
   * 🔥 设置设备断连回调
   */
  onDeviceDisconnect(callback: (device: DeviceInfo) => void): void {
    this.onDeviceDisconnectCallback = callback
  }

  /**
   * 设置原始数据回调（用于数据收集）
   */
  onRawData(callback: (data: {
    deviceId: string
    deviceName: string
    receiveTime: number
    receiveTimeAbsolute: Date
    data: Uint8Array
  }) => void): void {
    this.onRawDataCallback = callback
  }

  /**
   * 获取所有设备
   */
  getDevices(): DeviceInfo[] {
    return Array.from(this.devices.values())
  }

  /**
   * 获取已连接设备
   */
  getConnectedDevices(): DeviceInfo[] {
    return this.getDevices().filter(d => d.connected)
  }

  /**
   * 检查Web Bluetooth API支持
   */
  static isSupported(): boolean {
    return typeof navigator !== 'undefined' && 'bluetooth' in navigator
  }
}
