# 智能鞋蓝牙连接 - React + Web Bluetooth API 复用文档

## 📋 文档概述

本文档专门为 **React + Web Bluetooth API** 技术栈提供智能鞋（Smart_Inshoes）设备的完整集成方案。通过本文档，你可以在浏览器中直接连接和控制智能鞋设备，无需安装任何原生应用。

**适用设备**：Smart_Inshoes_L（左脚）、Smart_Inshoes_R（右脚）
**技术栈**：React 18+ + Web Bluetooth API + TypeScript
**浏览器支持**：Chrome 56+, Edge 79+, Opera 43+ (需要 HTTPS)

---

## 📚 目录

1. [技术架构](#技术架构)
2. [浏览器兼容性](#浏览器兼容性)
3. [数据协议规范](#数据协议规范)
4. [核心服务实现](#核心服务实现)
5. [React 组件实现](#react-组件实现)
6. [快速集成指南](#快速集成指南)
7. [API 参考](#api-参考)
8. [常见问题](#常见问题)

---

## 🏗️ 技术架构

### 整体架构图

```
┌─────────────────────────────────────────────────────────────┐
│                   React 应用层                                │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐      │
│  │ DeviceConnect│  │ GameControl  │  │ DataVisual   │      │
│  │ Component    │  │ Component    │  │ Component    │      │
│  └──────────────┘  └──────────────┘  └──────────────┘      │
└─────────────────────────────────────────────────────────────┘
                            ▼
┌─────────────────────────────────────────────────────────────┐
│                   React Context / Hooks                      │
│  ┌─────────────────────────────────────────────────────┐    │
│  │  DeviceContext (状态管理)                            │    │
│  │  - 设备列表                                           │    │
│  │  - 连接状态                                           │    │
│  │  - 传感器数据流                                       │    │
│  └─────────────────────────────────────────────────────┘    │
└─────────────────────────────────────────────────────────────┘
                            ▼
┌─────────────────────────────────────────────────────────────┐
│                   Service 层 (TypeScript)                     │
│  ┌──────────────────┐        ┌──────────────────────┐      │
│  │ BluetoothService │        │ SensorProcessor      │      │
│  │ (Web BLE API)    │◀──────▶│ (数据处理)           │      │
│  └──────────────────┘        └──────────────────────┘      │
└─────────────────────────────────────────────────────────────┘
           ▼                              ▼
┌─────────────────────────────────────────────────────────────┐
│                  Web Bluetooth API                            │
│  (浏览器原生 BLE 支持)                                         │
└─────────────────────────────────────────────────────────────┘
           ▼
┌─────────────────────────────────────────────────────────────┐
│         Smart_Inshoes_L / Smart_Inshoes_R                     │
│         (16路压力传感器 + 6轴IMU)                              │
└─────────────────────────────────────────────────────────────┘
```

### 数据流向

```
智能鞋设备
   ↓ (Web Bluetooth API)
BluetoothDevice.gatt.getPrimaryService()
   ↓
getCharacteristic() → startNotifications()
   ↓
characteristicvaluechanged Event
   ↓
ArrayBuffer → Uint8Array
   ↓
数据包解析 (parseDataPacket)
   ↓
传感器数据提取 (parseSensorData)
   ↓
压力分析 (analyzePressure)
   ↓
动作识别 (identifyAction)
   ↓
React State 更新 (setState/dispatch)
   ↓
UI 组件重新渲染
```

---

## 🌐 浏览器兼容性

### Web Bluetooth API 支持情况

| 浏览器 | 最低版本 | 支持情况 | 注意事项 |
|-------|---------|---------|---------|
| **Chrome** | 56+ | ✅ 完全支持 | 需要 HTTPS 或 localhost |
| **Edge** | 79+ | ✅ 完全支持 | 基于 Chromium |
| **Opera** | 43+ | ✅ 完全支持 | 基于 Chromium |
| **Android WebView** | 支持 | ✅ 支持 | Chrome WebView |
| **Firefox** | - | ❌ 不支持 | 实验性功能，需手动启用 |
| **Safari** | - | ❌ 不支持 | iOS/macOS 均不支持 |
| **IE** | - | ❌ 不支持 | 已停止支持 |

### 检测浏览器支持

```typescript
// 检测 Web Bluetooth API 是否可用
function checkBluetoothSupport(): boolean {
  if (!navigator.bluetooth) {
    console.error('Web Bluetooth API 不被支持');
    return false;
  }

  // 检查是否在 HTTPS 环境下
  if (location.protocol !== 'https:' && location.hostname !== 'localhost') {
    console.error('Web Bluetooth API 需要 HTTPS 或 localhost');
    return false;
  }

  return true;
}
```

### HTTPS 要求

**重要**：Web Bluetooth API 只能在以下环境使用：
- `https://` 协议的网站
- `localhost` 或 `127.0.0.1`
- 其他 secure context（如 `file://` 在某些浏览器中）

**开发环境配置**：
```bash
# 使用 Vite 开发服务器（自动 localhost）
npm run dev

# 或使用 Create React App
npm start

# 生产环境必须部署到 HTTPS 域名
```

---

## 📦 数据协议规范

### BLE 服务配置

```typescript
// BLE 服务和特征值 UUID
export const BLE_CONFIG = {
  // Nordic UART Service (NUS)
  SERVICE_UUID: '6e400001-b5a3-f393-e0a9-e50e24dcca9e',

  // TX 特征值（设备 → 浏览器）
  TX_CHARACTERISTIC_UUID: '6e400003-b5a3-f393-e0a9-e50e24dcca9e',

  // RX 特征值（浏览器 → 设备）
  RX_CHARACTERISTIC_UUID: '6e400002-b5a3-f393-e0a9-e50e24dcca9e',

  // 设备名称
  DEVICE_NAMES: {
    LEFT: 'Smart_Inshoes_L',
    RIGHT: 'Smart_Inshoes_R',
  },
};
```

### 数据包结构（与 Flutter 版本一致）

```typescript
/**
 * BLE 数据包格式
 *
 * ┌──────────────────────────────────────────────────────┐
 * │ 字段      │ 长度   │ 说明                            │
 * ├──────────────────────────────────────────────────────┤
 * │ 帧头      │ 2字节  │ 0xA55A (大端)                   │
 * │ 版本号    │ 1字节  │ 协议版本                         │
 * │ 长度      │ 2字节  │ 负载长度 (大端)                  │
 * │ 指令码    │ 2字节  │ 0x0001 (大端)                   │
 * │ 数据负载  │ N字节  │ 实际数据                         │
 * │ 校验码    │ 1字节  │ CRC8                            │
 * └──────────────────────────────────────────────────────┘
 */
interface BleDataPacket {
  frameHeader: number;      // 0xA55A
  version: number;          // 版本号
  length: number;           // 负载长度
  opcode: number;           // 指令码 (0x0001)
  payload: Uint8Array;      // 数据负载
  checksum: number;         // CRC8 校验
  timestamp: Date;          // 接收时间戳
  deviceId: string;         // 设备 ID
}

/**
 * 采样数据格式
 *
 * 每个数据包包含 5 帧采样数据
 * 每帧 44 字节 = 32字节压力 + 6字节加速度 + 6字节陀螺仪
 */
interface SensorFrame {
  frameIndex: number;           // 帧索引 (0-4)
  timestamp: number;            // 时间戳 (ms)
  pressureData: number[];       // 16 路压力数据
  imuData: {
    accelX: number;             // 加速度 X
    accelY: number;             // 加速度 Y
    accelZ: number;             // 加速度 Z
    gyroX: number;              // 陀螺仪 X
    gyroY: number;              // 陀螺仪 Y
    gyroZ: number;              // 陀螺仪 Z
  };
}

interface SamplingData {
  isLeftFoot: boolean;          // 是否左脚
  sampleCount: number;          // 采样点个数
  startTimestamp: number;       // 起始时间戳
  endTimestamp: number;         // 结束时间戳
  frames: SensorFrame[];        // 5 帧数据
}
```

### 压力传感器布局（与 Flutter 版本一致）

```
        前脚掌区域 (传感器 0-7)
    ┌─────────────────────────────┐
    │  0   1   2   3              │
    │                             │
    │  4   5   6   7              │
    └─────────────────────────────┘
              中足区域 (传感器 8-9)
    ┌─────────────────────────────┐
    │         8    9              │
    └─────────────────────────────┘
          脚跟区域 (传感器 10-15)
    ┌─────────────────────────────┐
    │  10  11  12                 │
    │                             │
    │  13  14  15                 │
    └─────────────────────────────┘
```

---

## 🔧 核心服务实现

### 1. TypeScript 类型定义

```typescript
// types/sensor.ts

/** 传感器数据 */
export interface SensorData {
  timestamp: Date;
  deviceId: string;
  pressureSensors: number[];      // 16 个压力值
  imuData: IMUData;
  processed: boolean;
  signalType: string;
  qualityScore: number;
  rawData?: Uint8Array;
  tags: string[];
  metadata: Record<string, any>;
}

/** IMU 数据 */
export interface IMUData {
  accelerometerX: number;
  accelerometerY: number;
  accelerometerZ: number;
  gyroscopeX: number;
  gyroscopeY: number;
  gyroscopeZ: number;
  magnetometerX?: number;
  magnetometerY?: number;
  magnetometerZ?: number;
}

/** 游戏动作类型 */
export enum GameActionType {
  TAP = 'tap',                    // 点脚
  DRUM = 'drum',                  // 跺脚
  COMPLEX_CHORD = 'complexChord', // 踏脚
  HOLD = 'hold',
  SWIPE = 'swipe',
}

/** 游戏动作 */
export interface GameAction {
  id: string;
  actionType: GameActionType;
  timestamp: Date;
  data: {
    signal: number;               // 0-6 的信号值
    reason: string;
    isLeftFoot?: boolean;
    footPressure?: number;
    heelPressure?: number;
    [key: string]: any;
  };
  deviceId: string;
  confidence: number;
}

/** 设备信息 */
export interface DeviceInfo {
  id: string;
  name: string;
  type: 'left' | 'right';
  connected: boolean;
  device?: BluetoothDevice;
  server?: BluetoothRemoteGATTServer;
  characteristic?: BluetoothRemoteGATTCharacteristic;
}
```

### 2. 蓝牙服务类 (BluetoothService)

```typescript
// services/BluetoothService.ts

import { BLE_CONFIG } from '../config/ble';
import { DeviceInfo, SensorData } from '../types/sensor';

export class BluetoothService {
  private devices: Map<string, DeviceInfo> = new Map();
  private dataBuffers: Map<string, Uint8Array> = new Map();
  private expectedLengths: Map<string, number> = new Map();

  // 事件回调
  private onDataCallback?: (data: SensorData) => void;
  private onDeviceStateCallback?: (device: DeviceInfo) => void;

  constructor() {
    // 检查浏览器支持
    if (!navigator.bluetooth) {
      throw new Error('当前浏览器不支持 Web Bluetooth API');
    }
  }

  /**
   * 扫描并请求设备连接
   * Web Bluetooth API 不支持后台扫描，必须由用户操作触发
   */
  async requestDevice(): Promise<DeviceInfo | null> {
    try {
      // 请求设备（会弹出设备选择器）
      const device = await navigator.bluetooth.requestDevice({
        filters: [
          { namePrefix: 'Smart_Inshoes' },
          { namePrefix: 'Smart' },
        ],
        optionalServices: [BLE_CONFIG.SERVICE_UUID],
      });

      console.log(`✅ 选择设备: ${device.name}`);

      // 创建设备信息
      const deviceInfo: DeviceInfo = {
        id: device.id,
        name: device.name || 'Unknown Device',
        type: this.detectDeviceType(device.name || ''),
        connected: false,
        device,
      };

      this.devices.set(device.id, deviceInfo);
      return deviceInfo;

    } catch (error) {
      console.error('❌ 请求设备失败:', error);
      return null;
    }
  }

  /**
   * 连接设备
   */
  async connectDevice(deviceInfo: DeviceInfo): Promise<boolean> {
    try {
      if (!deviceInfo.device) {
        throw new Error('设备对象不存在');
      }

      console.log(`🔗 开始连接设备: ${deviceInfo.name}`);

      // 连接 GATT 服务器
      const server = await deviceInfo.device.gatt?.connect();
      if (!server) {
        throw new Error('GATT 服务器连接失败');
      }

      deviceInfo.server = server;
      console.log('✅ GATT 服务器已连接');

      // 获取主服务
      const service = await server.getPrimaryService(BLE_CONFIG.SERVICE_UUID);
      console.log(`✅ 获取到服务: ${service.uuid}`);

      // 获取 TX 特征值（设备 → 浏览器）
      const characteristic = await service.getCharacteristic(
        BLE_CONFIG.TX_CHARACTERISTIC_UUID
      );
      console.log(`✅ 获取到 TX 特征值: ${characteristic.uuid}`);

      deviceInfo.characteristic = characteristic;

      // 监听设备断开事件
      deviceInfo.device.addEventListener('gattserverdisconnected', () => {
        console.log(`⚠️ 设备断开连接: ${deviceInfo.name}`);
        deviceInfo.connected = false;
        this.onDeviceStateCallback?.(deviceInfo);
      });

      // 启动数据通知
      await this.startNotifications(deviceInfo);

      deviceInfo.connected = true;
      this.devices.set(deviceInfo.id, deviceInfo);
      this.onDeviceStateCallback?.(deviceInfo);

      console.log(`🎉 设备连接成功: ${deviceInfo.name}`);
      return true;

    } catch (error) {
      console.error('❌ 连接设备失败:', error);
      return false;
    }
  }

  /**
   * 启动数据通知
   */
  private async startNotifications(deviceInfo: DeviceInfo): Promise<void> {
    if (!deviceInfo.characteristic) {
      throw new Error('特征值不存在');
    }

    // 启用通知
    await deviceInfo.characteristic.startNotifications();
    console.log('🔔 已启用数据通知');

    // 监听数据
    deviceInfo.characteristic.addEventListener(
      'characteristicvaluechanged',
      (event: Event) => {
        const target = event.target as BluetoothRemoteGATTCharacteristic;
        const value = target.value;
        if (value) {
          this.handleDataReceived(value, deviceInfo.id);
        }
      }
    );
  }

  /**
   * 断开设备连接
   */
  async disconnectDevice(deviceId: string): Promise<void> {
    const deviceInfo = this.devices.get(deviceId);
    if (!deviceInfo || !deviceInfo.device) return;

    try {
      if (deviceInfo.device.gatt?.connected) {
        deviceInfo.device.gatt.disconnect();
      }
      deviceInfo.connected = false;
      this.devices.set(deviceId, deviceInfo);
      this.onDeviceStateCallback?.(deviceInfo);
      console.log(`✅ 设备已断开: ${deviceInfo.name}`);
    } catch (error) {
      console.error('❌ 断开设备失败:', error);
    }
  }

  /**
   * 处理接收到的数据
   */
  private handleDataReceived(dataView: DataView, deviceId: string): void {
    // 将 DataView 转换为 Uint8Array
    const data = new Uint8Array(dataView.buffer);
    console.log(`📦 收到数据: ${data.length} 字节`);

    // 添加到缓冲区
    this.addToBuffer(deviceId, data);

    // 处理缓冲数据
    this.processBuffer(deviceId);
  }

  /**
   * 添加数据到缓冲区
   */
  private addToBuffer(deviceId: string, data: Uint8Array): void {
    const existingBuffer = this.dataBuffers.get(deviceId);

    if (existingBuffer) {
      // 合并数组
      const newBuffer = new Uint8Array(existingBuffer.length + data.length);
      newBuffer.set(existingBuffer);
      newBuffer.set(data, existingBuffer.length);
      this.dataBuffers.set(deviceId, newBuffer);
    } else {
      this.dataBuffers.set(deviceId, data);
    }
  }

  /**
   * 处理缓冲区数据
   */
  private processBuffer(deviceId: string): void {
    const buffer = this.dataBuffers.get(deviceId);
    if (!buffer || buffer.length === 0) return;

    // 如果还没有确定期望长度，解析头部
    if (!this.expectedLengths.has(deviceId) || this.expectedLengths.get(deviceId) === 0) {
      if (buffer.length < 7) {
        console.log('📦 缓冲区数据不足，等待更多数据');
        return;
      }

      // 检查帧头 (大端模式)
      const frameHeader = (buffer[0] << 8) | buffer[1];
      if (frameHeader !== 0xA55A) {
        console.warn('📦 无效帧头，清空缓冲区');
        this.dataBuffers.set(deviceId, new Uint8Array());
        return;
      }

      // 解析长度字段 (大端模式)
      const length = (buffer[3] << 8) | buffer[4];
      const totalLength = 7 + length + 1; // 头部 + 负载 + 校验
      this.expectedLengths.set(deviceId, totalLength);

      console.log(`📦 期望数据包长度: ${totalLength} 字节`);
    }

    const expectedLength = this.expectedLengths.get(deviceId)!;

    // 检查是否有完整数据包
    if (buffer.length >= expectedLength) {
      console.log(`📦 收到完整数据包: ${buffer.length} 字节`);

      // 提取完整数据包
      const packetData = buffer.slice(0, expectedLength);
      const remainingData = buffer.slice(expectedLength);

      // 更新缓冲区
      this.dataBuffers.set(deviceId, remainingData);
      this.expectedLengths.set(deviceId, 0);

      // 解析数据包
      this.parseDataPacket(packetData, deviceId);

      // 递归处理剩余数据
      if (remainingData.length > 0) {
        this.processBuffer(deviceId);
      }
    } else {
      console.log(`📦 数据包不完整: ${buffer.length}/${expectedLength}`);
    }
  }

  /**
   * 解析数据包
   */
  private parseDataPacket(data: Uint8Array, deviceId: string): void {
    try {
      // 解析帧头
      const frameHeader = (data[0] << 8) | data[1];
      if (frameHeader !== 0xA55A) {
        console.error('❌ 无效的帧头');
        return;
      }

      // 解析版本、长度、指令码
      const version = data[2];
      const length = (data[3] << 8) | data[4];
      const opcode = (data[5] << 8) | data[6];

      // 提取负载
      const payload = data.slice(7, 7 + length);
      const checksum = data[7 + length];

      console.log(`📊 数据包: 版本=${version}, 长度=${length}, 指令码=0x${opcode.toString(16)}`);

      // 验证校验码
      if (!this.verifyCRC8(data.slice(0, 7 + length), checksum)) {
        console.warn('⚠️ CRC8 校验失败');
        // 在实际应用中可以选择忽略或重新请求数据
      }

      // 解析采样数据（指令码 0x0001）
      if (opcode === 0x0001) {
        this.parseSamplingData(payload, deviceId);
      }

    } catch (error) {
      console.error('❌ 解析数据包失败:', error);
    }
  }

  /**
   * 验证 CRC8 校验码
   */
  private verifyCRC8(data: Uint8Array, checksum: number): boolean {
    let crc = 0;
    const poly = 0x07;

    for (let byte of data) {
      crc ^= byte;
      for (let i = 0; i < 8; i++) {
        if ((crc & 0x80) !== 0) {
          crc = ((crc << 1) ^ poly) & 0xFF;
        } else {
          crc = (crc << 1) & 0xFF;
        }
      }
    }

    return crc === checksum;
  }

  /**
   * 解析采样数据
   */
  private parseSamplingData(payload: Uint8Array, deviceId: string): void {
    if (payload.length < 9) {
      console.error('❌ 负载数据不足');
      return;
    }

    // 解析第一个字节
    const firstByte = payload[0];
    const isLeftFoot = (firstByte & 0x80) === 0;
    const sampleCount = firstByte & 0x7F;

    // 解析时间戳（大端模式）
    const startTimestamp =
      (payload[1] << 24) | (payload[2] << 16) | (payload[3] << 8) | payload[4];
    const endTimestamp =
      (payload[5] << 24) | (payload[6] << 16) | (payload[7] << 8) | payload[8];

    console.log(`📊 采样数据: ${isLeftFoot ? '左脚' : '右脚'}, ${sampleCount} 帧`);

    // 解析 5 帧数据
    const frames = this.parseFrames(
      payload.slice(9),
      sampleCount,
      startTimestamp,
      endTimestamp
    );

    // 只使用第一帧数据（与 Flutter 版本一致）
    if (frames.length > 0) {
      const firstFrame = frames[0];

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
      };

      // 触发回调
      this.onDataCallback?.(sensorData);
    }
  }

  /**
   * 解析 5 帧数据
   */
  private parseFrames(
    data: Uint8Array,
    sampleCount: number,
    startTimestamp: number,
    endTimestamp: number
  ): any[] {
    const frameCount = 5;
    const frameSize = 44; // 32 + 6 + 6
    const frames: any[] = [];

    const timeStep = (endTimestamp - startTimestamp) / (frameCount - 1);

    for (let i = 0; i < frameCount; i++) {
      const offset = i * frameSize;
      if (offset + frameSize > data.length) break;

      const frameData = data.slice(offset, offset + frameSize);
      const frameTimestamp = Math.round(startTimestamp + timeStep * i);

      // 解析压力数据（前 32 字节，16 个传感器，小端模式）
      const pressureData: number[] = [];
      for (let j = 0; j < 16; j++) {
        const lowByte = frameData[j * 2];
        const highByte = frameData[j * 2 + 1];
        const adcValue = (highByte << 8) | lowByte;
        pressureData.push(adcValue);
      }

      // 解析 IMU 数据（后 12 字节，小端模式，有符号）
      const imuData = {
        accelX: this.parseSignedShort(frameData[32], frameData[33]),
        accelY: this.parseSignedShort(frameData[34], frameData[35]),
        accelZ: this.parseSignedShort(frameData[36], frameData[37]),
        gyroX: this.parseSignedShort(frameData[38], frameData[39]),
        gyroY: this.parseSignedShort(frameData[40], frameData[41]),
        gyroZ: this.parseSignedShort(frameData[42], frameData[43]),
      };

      frames.push({
        frameIndex: i,
        timestamp: frameTimestamp,
        pressureData,
        imuData,
      });
    }

    return frames;
  }

  /**
   * 解析有符号 16 位整数（小端模式）
   */
  private parseSignedShort(lowByte: number, highByte: number): number {
    const value = (highByte << 8) | lowByte;
    return value > 32767 ? value - 65536 : value;
  }

  /**
   * 识别设备类型
   */
  private detectDeviceType(name: string): 'left' | 'right' {
    const lowerName = name.toLowerCase();
    if (lowerName.includes('_l') || lowerName.includes('left')) {
      return 'left';
    }
    if (lowerName.includes('_r') || lowerName.includes('right')) {
      return 'right';
    }
    return 'left'; // 默认左脚
  }

  /**
   * 设置数据回调
   */
  onData(callback: (data: SensorData) => void): void {
    this.onDataCallback = callback;
  }

  /**
   * 设置设备状态回调
   */
  onDeviceState(callback: (device: DeviceInfo) => void): void {
    this.onDeviceStateCallback = callback;
  }

  /**
   * 获取所有设备
   */
  getDevices(): DeviceInfo[] {
    return Array.from(this.devices.values());
  }

  /**
   * 获取连接的设备
   */
  getConnectedDevices(): DeviceInfo[] {
    return this.getDevices().filter(d => d.connected);
  }
}
```

### 3. 传感器数据处理类 (SensorProcessor)

```typescript
// services/SensorProcessor.ts

import { SensorData, GameAction, GameActionType } from '../types/sensor';

export class SensorProcessor {
  // 压力阈值（可配置）
  private footPressureThreshold = 50;
  private heelPressureThreshold = 30;
  private stepPressureThreshold = 80;

  // 历史数据（用于前后帧对比）
  private lastSensorData: Map<string, SensorData> = new Map();

  // 回调函数
  private onActionCallback?: (action: GameAction) => void;

  /**
   * 处理传感器数据
   */
  processSensorData(sensorData: SensorData): void {
    console.log(`🔬 处理传感器数据: ${sensorData.deviceId}`);

    // 分析压力数据
    const pressureAnalysis = this.analyzePressure(sensorData);

    // 识别动作
    const gameAction = this.identifyAction(sensorData, pressureAnalysis);

    // 触发动作回调
    if (gameAction.data.signal !== 0) {
      console.log(`🎯 识别到动作: 信号=${gameAction.data.signal}, 类型=${gameAction.actionType}`);
      this.onActionCallback?.(gameAction);
    }

    // 保存历史数据
    this.lastSensorData.set(sensorData.deviceId, sensorData);
  }

  /**
   * 分析压力数据
   */
  private analyzePressure(sensorData: SensorData): {
    footPressure: number;
    heelPressure: number;
    totalPressure: number;
  } {
    const pressureSensors = sensorData.pressureSensors;

    if (pressureSensors.length !== 16) {
      return { footPressure: 0, heelPressure: 0, totalPressure: 0 };
    }

    // 脚掌压力（传感器 0-7）
    let footPressure = 0;
    for (let i = 0; i < 8; i++) {
      footPressure += pressureSensors[i];
    }

    // 脚跟压力（传感器 10-15）
    let heelPressure = 0;
    for (let i = 10; i < 16; i++) {
      heelPressure += pressureSensors[i];
    }

    // 总压力
    const totalPressure = pressureSensors.reduce((sum, p) => sum + p, 0);

    console.log(`💪 压力分析: 脚掌=${footPressure.toFixed(1)}, 脚跟=${heelPressure.toFixed(1)}`);

    return { footPressure, heelPressure, totalPressure };
  }

  /**
   * 识别动作
   */
  private identifyAction(
    currentData: SensorData,
    pressureAnalysis: { footPressure: number; heelPressure: number }
  ): GameAction {
    const deviceId = currentData.deviceId;
    const isLeftFoot = currentData.metadata.isLeftFoot as boolean;
    const { footPressure: currentFootPressure, heelPressure: currentHeelPressure } = pressureAnalysis;

    // 获取历史数据
    const lastData = this.lastSensorData.get(deviceId);
    if (!lastData) {
      return this.createEmptyAction(currentData, 'no_historical_data');
    }

    // 分析历史数据的压力
    const lastPressureAnalysis = this.analyzePressure(lastData);
    const { footPressure: lastFootPressure, heelPressure: lastHeelPressure } = lastPressureAnalysis;

    // 计算压力变化
    const footPressureChange = currentFootPressure - lastFootPressure;
    const heelPressureChange = currentHeelPressure - lastHeelPressure;

    console.log(`📈 压力变化: 脚掌=${footPressureChange.toFixed(1)}, 脚跟=${heelPressureChange.toFixed(1)}`);

    // 识别动作类型
    let actionType = GameActionType.TAP;
    let signal = 0;
    let confidence = 0;
    let reason = '';

    // 1. 踏脚（脚掌+脚跟同时增大）
    if (
      footPressureChange > this.stepPressureThreshold &&
      heelPressureChange > this.stepPressureThreshold
    ) {
      actionType = GameActionType.COMPLEX_CHORD;
      signal = isLeftFoot ? 3 : 4;
      confidence = this.calculateConfidence(footPressureChange, heelPressureChange);
      reason = 'step_detected';
      console.log(`✅ 踏脚: ${isLeftFoot ? '左' : '右'}`);
    }
    // 2. 点脚（脚掌压力增大）
    else if (footPressureChange > this.footPressureThreshold) {
      actionType = GameActionType.TAP;
      signal = isLeftFoot ? 1 : 2;
      confidence = this.calculateConfidence(footPressureChange, 0);
      reason = 'tap_detected';
      console.log(`✅ 点脚: ${isLeftFoot ? '左' : '右'}`);
    }
    // 3. 跺脚（脚跟压力增大）
    else if (heelPressureChange > this.heelPressureThreshold) {
      actionType = GameActionType.DRUM;
      signal = isLeftFoot ? 5 : 6;
      confidence = this.calculateConfidence(0, heelPressureChange);
      reason = 'stomp_detected';
      console.log(`✅ 跺脚: ${isLeftFoot ? '左' : '右'}`);
    }
    else {
      reason = 'no_significant_change';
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
    };
  }

  /**
   * 创建空动作
   */
  private createEmptyAction(sensorData: SensorData, reason: string): GameAction {
    return {
      id: `${sensorData.deviceId}_${Date.now()}`,
      actionType: GameActionType.TAP,
      timestamp: sensorData.timestamp,
      data: { signal: 0, reason },
      deviceId: sensorData.deviceId,
      confidence: 0,
    };
  }

  /**
   * 计算置信度
   */
  private calculateConfidence(footChange: number, heelChange: number): number {
    const maxChange = Math.max(footChange, heelChange);
    return Math.min(maxChange / 100, 1.0);
  }

  /**
   * 设置压力阈值
   */
  setPressureThresholds(thresholds: {
    footPressureThreshold?: number;
    heelPressureThreshold?: number;
    stepPressureThreshold?: number;
  }): void {
    if (thresholds.footPressureThreshold !== undefined) {
      this.footPressureThreshold = thresholds.footPressureThreshold;
    }
    if (thresholds.heelPressureThreshold !== undefined) {
      this.heelPressureThreshold = thresholds.heelPressureThreshold;
    }
    if (thresholds.stepPressureThreshold !== undefined) {
      this.stepPressureThreshold = thresholds.stepPressureThreshold;
    }
    console.log('⚙️ 阈值已更新:', this.getThresholds());
  }

  /**
   * 获取当前阈值
   */
  getThresholds(): {
    footPressureThreshold: number;
    heelPressureThreshold: number;
    stepPressureThreshold: number;
  } {
    return {
      footPressureThreshold: this.footPressureThreshold,
      heelPressureThreshold: this.heelPressureThreshold,
      stepPressureThreshold: this.stepPressureThreshold,
    };
  }

  /**
   * 重置历史数据
   */
  resetHistory(): void {
    this.lastSensorData.clear();
    console.log('🔄 历史数据已重置');
  }

  /**
   * 设置动作回调
   */
  onAction(callback: (action: GameAction) => void): void {
    this.onActionCallback = callback;
  }
}
```

---

## ⚛️ React 组件实现

### 1. DeviceContext (状态管理)

```typescript
// contexts/DeviceContext.tsx

import React, { createContext, useContext, useState, useCallback, useEffect } from 'react';
import { BluetoothService } from '../services/BluetoothService';
import { SensorProcessor } from '../services/SensorProcessor';
import { DeviceInfo, SensorData, GameAction } from '../types/sensor';

interface DeviceContextType {
  devices: DeviceInfo[];
  connectedDevices: DeviceInfo[];
  sensorData: SensorData | null;
  gameAction: GameAction | null;
  isSupported: boolean;
  requestDevice: () => Promise<void>;
  connectDevice: (deviceId: string) => Promise<void>;
  disconnectDevice: (deviceId: string) => Promise<void>;
  setPressureThresholds: (thresholds: any) => void;
}

const DeviceContext = createContext<DeviceContextType | undefined>(undefined);

export const DeviceProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [bluetoothService] = useState(() => {
    try {
      return new BluetoothService();
    } catch (error) {
      console.error('BluetoothService 初始化失败:', error);
      return null;
    }
  });

  const [sensorProcessor] = useState(() => new SensorProcessor());
  const [devices, setDevices] = useState<DeviceInfo[]>([]);
  const [sensorData, setSensorData] = useState<SensorData | null>(null);
  const [gameAction, setGameAction] = useState<GameAction | null>(null);
  const [isSupported, setIsSupported] = useState(false);

  useEffect(() => {
    // 检查浏览器支持
    if (navigator.bluetooth) {
      setIsSupported(true);
    }

    if (!bluetoothService) return;

    // 设置回调
    bluetoothService.onData((data: SensorData) => {
      setSensorData(data);
      sensorProcessor.processSensorData(data);
    });

    bluetoothService.onDeviceState((device: DeviceInfo) => {
      setDevices(prev => {
        const index = prev.findIndex(d => d.id === device.id);
        if (index >= 0) {
          const newDevices = [...prev];
          newDevices[index] = device;
          return newDevices;
        }
        return [...prev, device];
      });
    });

    sensorProcessor.onAction((action: GameAction) => {
      setGameAction(action);
    });
  }, [bluetoothService, sensorProcessor]);

  const requestDevice = useCallback(async () => {
    if (!bluetoothService) {
      alert('蓝牙服务不可用');
      return;
    }

    const device = await bluetoothService.requestDevice();
    if (device) {
      setDevices(prev => [...prev, device]);
    }
  }, [bluetoothService]);

  const connectDevice = useCallback(async (deviceId: string) => {
    if (!bluetoothService) return;

    const device = devices.find(d => d.id === deviceId);
    if (device) {
      await bluetoothService.connectDevice(device);
    }
  }, [bluetoothService, devices]);

  const disconnectDevice = useCallback(async (deviceId: string) => {
    if (!bluetoothService) return;
    await bluetoothService.disconnectDevice(deviceId);
  }, [bluetoothService]);

  const setPressureThresholds = useCallback((thresholds: any) => {
    sensorProcessor.setPressureThresholds(thresholds);
  }, [sensorProcessor]);

  const connectedDevices = devices.filter(d => d.connected);

  return (
    <DeviceContext.Provider
      value={{
        devices,
        connectedDevices,
        sensorData,
        gameAction,
        isSupported,
        requestDevice,
        connectDevice,
        disconnectDevice,
        setPressureThresholds,
      }}
    >
      {children}
    </DeviceContext.Provider>
  );
};

export const useDevice = () => {
  const context = useContext(DeviceContext);
  if (!context) {
    throw new Error('useDevice must be used within DeviceProvider');
  }
  return context;
};
```

### 2. DeviceConnect 组件

```typescript
// components/DeviceConnect.tsx

import React from 'react';
import { useDevice } from '../contexts/DeviceContext';
import './DeviceConnect.css';

export const DeviceConnect: React.FC = () => {
  const {
    devices,
    connectedDevices,
    isSupported,
    requestDevice,
    connectDevice,
    disconnectDevice,
  } = useDevice();

  if (!isSupported) {
    return (
      <div className="device-connect error">
        <h2>❌ 不支持 Web Bluetooth</h2>
        <p>请使用 Chrome、Edge 或 Opera 浏览器</p>
        <p>确保网站运行在 HTTPS 或 localhost</p>
      </div>
    );
  }

  return (
    <div className="device-connect">
      <h2>🦿 智能鞋设备连接</h2>

      <div className="connected-devices">
        <h3>已连接设备 ({connectedDevices.length})</h3>
        {connectedDevices.map(device => (
          <div key={device.id} className="device-card connected">
            <div className="device-info">
              <div className="device-name">{device.name}</div>
              <div className="device-type">
                {device.type === 'left' ? '🦶 左脚' : '🦶 右脚'}
              </div>
            </div>
            <button
              onClick={() => disconnectDevice(device.id)}
              className="btn-disconnect"
            >
              断开
            </button>
          </div>
        ))}
      </div>

      <div className="available-devices">
        <h3>可用设备</h3>
        <button onClick={requestDevice} className="btn-scan">
          🔍 扫描设备
        </button>

        {devices
          .filter(d => !d.connected)
          .map(device => (
            <div key={device.id} className="device-card">
              <div className="device-info">
                <div className="device-name">{device.name}</div>
                <div className="device-type">
                  {device.type === 'left' ? '🦶 左脚' : '🦶 右脚'}
                </div>
              </div>
              <button
                onClick={() => connectDevice(device.id)}
                className="btn-connect"
              >
                连接
              </button>
            </div>
          ))}
      </div>
    </div>
  );
};
```

### 3. GameControl 组件

```typescript
// components/GameControl.tsx

import React, { useEffect, useState } from 'react';
import { useDevice } from '../contexts/DeviceContext';
import './GameControl.css';

export const GameControl: React.FC = () => {
  const { gameAction, connectedDevices } = useDevice();
  const [actionHistory, setActionHistory] = useState<string[]>([]);

  useEffect(() => {
    if (gameAction && gameAction.data.signal !== 0) {
      const actionText = getActionText(gameAction.data.signal);
      setActionHistory(prev => [actionText, ...prev].slice(0, 10));
    }
  }, [gameAction]);

  const getActionText = (signal: number): string => {
    const actions: Record<number, string> = {
      1: '点左脚',
      2: '点右脚',
      3: '踏左脚',
      4: '踏右脚',
      5: '跺左脚',
      6: '跺右脚',
    };
    return actions[signal] || '未知动作';
  };

  const getActionEmoji = (signal: number): string => {
    const emojis: Record<number, string> = {
      1: '👆',
      2: '👆',
      3: '🦶',
      4: '🦶',
      5: '💥',
      6: '💥',
    };
    return emojis[signal] || '❓';
  };

  if (connectedDevices.length === 0) {
    return (
      <div className="game-control">
        <h2>🎮 游戏控制</h2>
        <p className="no-device">请先连接设备</p>
      </div>
    );
  }

  return (
    <div className="game-control">
      <h2>🎮 游戏控制</h2>

      <div className="current-action">
        <h3>当前动作</h3>
        {gameAction && gameAction.data.signal !== 0 ? (
          <div className="action-display">
            <span className="action-emoji">
              {getActionEmoji(gameAction.data.signal)}
            </span>
            <span className="action-text">
              {getActionText(gameAction.data.signal)}
            </span>
            <span className="action-confidence">
              置信度: {(gameAction.confidence * 100).toFixed(0)}%
            </span>
          </div>
        ) : (
          <div className="action-display idle">等待动作...</div>
        )}
      </div>

      <div className="action-history">
        <h3>动作历史</h3>
        <ul>
          {actionHistory.map((action, index) => (
            <li key={index} className="history-item">
              <span className="history-index">{index + 1}.</span>
              <span className="history-action">{action}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
};
```

### 4. SensorVisualization 组件

```typescript
// components/SensorVisualization.tsx

import React, { useMemo } from 'react';
import { useDevice } from '../contexts/DeviceContext';
import './SensorVisualization.css';

export const SensorVisualization: React.FC = () => {
  const { sensorData, connectedDevices } = useDevice();

  const pressureAnalysis = useMemo(() => {
    if (!sensorData || sensorData.pressureSensors.length !== 16) {
      return null;
    }

    // 脚掌压力
    let footPressure = 0;
    for (let i = 0; i < 8; i++) {
      footPressure += sensorData.pressureSensors[i];
    }

    // 脚跟压力
    let heelPressure = 0;
    for (let i = 10; i < 16; i++) {
      heelPressure += sensorData.pressureSensors[i];
    }

    // 总压力
    const totalPressure = sensorData.pressureSensors.reduce((sum, p) => sum + p, 0);

    return { footPressure, heelPressure, totalPressure };
  }, [sensorData]);

  if (connectedDevices.length === 0) {
    return (
      <div className="sensor-visualization">
        <h2>📊 传感器可视化</h2>
        <p className="no-device">请先连接设备</p>
      </div>
    );
  }

  if (!sensorData) {
    return (
      <div className="sensor-visualization">
        <h2>📊 传感器可视化</h2>
        <p className="waiting">等待数据...</p>
      </div>
    );
  }

  const maxPressure = 4095; // ADC 最大值

  return (
    <div className="sensor-visualization">
      <h2>📊 传感器可视化</h2>

      {/* 压力汇总 */}
      {pressureAnalysis && (
        <div className="pressure-summary">
          <div className="summary-item">
            <div className="summary-label">脚掌压力</div>
            <div className="summary-value">{pressureAnalysis.footPressure.toFixed(0)}</div>
          </div>
          <div className="summary-item">
            <div className="summary-label">脚跟压力</div>
            <div className="summary-value">{pressureAnalysis.heelPressure.toFixed(0)}</div>
          </div>
          <div className="summary-item">
            <div className="summary-label">总压力</div>
            <div className="summary-value">{pressureAnalysis.totalPressure.toFixed(0)}</div>
          </div>
        </div>
      )}

      {/* 压力传感器热力图 */}
      <div className="pressure-heatmap">
        <h3>压力分布</h3>
        <div className="sensor-grid">
          {/* 前脚掌 */}
          <div className="sensor-row">
            {sensorData.pressureSensors.slice(0, 4).map((pressure, i) => (
              <div
                key={i}
                className="sensor-cell"
                style={{
                  backgroundColor: getPressureColor(pressure / maxPressure),
                }}
                title={`传感器 ${i}: ${pressure.toFixed(0)}`}
              >
                {i}
              </div>
            ))}
          </div>
          <div className="sensor-row">
            {sensorData.pressureSensors.slice(4, 8).map((pressure, i) => (
              <div
                key={i + 4}
                className="sensor-cell"
                style={{
                  backgroundColor: getPressureColor(pressure / maxPressure),
                }}
                title={`传感器 ${i + 4}: ${pressure.toFixed(0)}`}
              >
                {i + 4}
              </div>
            ))}
          </div>

          {/* 中足 */}
          <div className="sensor-row">
            <div className="sensor-spacer"></div>
            {sensorData.pressureSensors.slice(8, 10).map((pressure, i) => (
              <div
                key={i + 8}
                className="sensor-cell"
                style={{
                  backgroundColor: getPressureColor(pressure / maxPressure),
                }}
                title={`传感器 ${i + 8}: ${pressure.toFixed(0)}`}
              >
                {i + 8}
              </div>
            ))}
          </div>

          {/* 脚跟 */}
          <div className="sensor-row">
            {sensorData.pressureSensors.slice(10, 13).map((pressure, i) => (
              <div
                key={i + 10}
                className="sensor-cell"
                style={{
                  backgroundColor: getPressureColor(pressure / maxPressure),
                }}
                title={`传感器 ${i + 10}: ${pressure.toFixed(0)}`}
              >
                {i + 10}
              </div>
            ))}
          </div>
          <div className="sensor-row">
            {sensorData.pressureSensors.slice(13, 16).map((pressure, i) => (
              <div
                key={i + 13}
                className="sensor-cell"
                style={{
                  backgroundColor: getPressureColor(pressure / maxPressure),
                }}
                title={`传感器 ${i + 13}: ${pressure.toFixed(0)}`}
              >
                {i + 13}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* IMU 数据 */}
      <div className="imu-data">
        <h3>IMU 数据</h3>
        <div className="imu-grid">
          <div className="imu-section">
            <h4>加速度计</h4>
            <div>X: {sensorData.imuData.accelerometerX.toFixed(2)}</div>
            <div>Y: {sensorData.imuData.accelerometerY.toFixed(2)}</div>
            <div>Z: {sensorData.imuData.accelerometerZ.toFixed(2)}</div>
          </div>
          <div className="imu-section">
            <h4>陀螺仪</h4>
            <div>X: {sensorData.imuData.gyroscopeX.toFixed(2)}</div>
            <div>Y: {sensorData.imuData.gyroscopeY.toFixed(2)}</div>
            <div>Z: {sensorData.imuData.gyroscopeZ.toFixed(2)}</div>
          </div>
        </div>
      </div>
    </div>
  );
};

// 根据压力值生成热力图颜色
function getPressureColor(ratio: number): string {
  // 0 = 蓝色, 0.5 = 黄色, 1 = 红色
  if (ratio < 0.5) {
    const r = Math.round(ratio * 2 * 255);
    const g = Math.round(ratio * 2 * 255);
    const b = 255;
    return `rgb(${r}, ${g}, ${b})`;
  } else {
    const r = 255;
    const g = Math.round((1 - ratio) * 2 * 255);
    const b = 0;
    return `rgb(${r}, ${g}, ${b})`;
  }
}
```

---

## 🚀 快速集成指南

### 步骤 1：创建 React 项目

```bash
# 使用 Vite 创建 React + TypeScript 项目（推荐）
npm create vite@latest smart-shoes-app -- --template react-ts
cd smart-shoes-app
npm install

# 或使用 Create React App
npx create-react-app smart-shoes-app --template typescript
cd smart-shoes-app
```

### 步骤 2：复制核心文件

将以下文件复制到项目中：

```
src/
├── config/
│   └── ble.ts                      # BLE 配置
├── types/
│   └── sensor.ts                   # TypeScript 类型定义
├── services/
│   ├── BluetoothService.ts         # 蓝牙服务
│   └── SensorProcessor.ts          # 数据处理服务
├── contexts/
│   └── DeviceContext.tsx           # React Context
├── components/
│   ├── DeviceConnect.tsx           # 设备连接组件
│   ├── GameControl.tsx             # 游戏控制组件
│   └── SensorVisualization.tsx     # 传感器可视化
└── App.tsx                         # 主应用组件
```

### 步骤 3：配置 App.tsx

```typescript
// src/App.tsx

import React from 'react';
import { DeviceProvider } from './contexts/DeviceContext';
import { DeviceConnect } from './components/DeviceConnect';
import { GameControl } from './components/GameControl';
import { SensorVisualization } from './components/SensorVisualization';
import './App.css';

function App() {
  return (
    <DeviceProvider>
      <div className="app">
        <header className="app-header">
          <h1>👟 智能鞋控制台</h1>
          <p>基于 Web Bluetooth API 的智能鞋设备管理</p>
        </header>

        <main className="app-main">
          <div className="panel">
            <DeviceConnect />
          </div>

          <div className="panel">
            <GameControl />
          </div>

          <div className="panel">
            <SensorVisualization />
          </div>
        </main>

        <footer className="app-footer">
          <p>⚠️ 需要 HTTPS 或 localhost 环境</p>
          <p>支持 Chrome 56+, Edge 79+, Opera 43+</p>
        </footer>
      </div>
    </DeviceProvider>
  );
}

export default App;
```

### 步骤 4：添加样式（可选）

```css
/* src/App.css */

.app {
  min-height: 100vh;
  background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
  color: #fff;
  font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
}

.app-header {
  text-align: center;
  padding: 2rem;
  background: rgba(0, 0, 0, 0.2);
}

.app-header h1 {
  margin: 0;
  font-size: 2.5rem;
}

.app-main {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(350px, 1fr));
  gap: 1.5rem;
  padding: 2rem;
  max-width: 1400px;
  margin: 0 auto;
}

.panel {
  background: rgba(255, 255, 255, 0.95);
  border-radius: 12px;
  padding: 1.5rem;
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.1);
  color: #333;
}

.panel h2 {
  margin-top: 0;
  color: #667eea;
}

.app-footer {
  text-align: center;
  padding: 1rem;
  background: rgba(0, 0, 0, 0.2);
  font-size: 0.9rem;
}

button {
  background: #667eea;
  color: white;
  border: none;
  padding: 0.75rem 1.5rem;
  border-radius: 8px;
  font-size: 1rem;
  cursor: pointer;
  transition: all 0.3s;
}

button:hover {
  background: #5568d3;
  transform: translateY(-2px);
  box-shadow: 0 4px 12px rgba(102, 126, 234, 0.4);
}

button:disabled {
  background: #ccc;
  cursor: not-allowed;
  transform: none;
}
```

### 步骤 5：启动开发服务器

```bash
# Vite
npm run dev

# Create React App
npm start
```

### 步骤 6：测试连接

1. 打开浏览器访问 `http://localhost:5173` (Vite) 或 `http://localhost:3000` (CRA)
2. 确保智能鞋设备已开机
3. 点击"扫描设备"按钮
4. 在弹出的设备选择器中选择 `Smart_Inshoes_L` 或 `Smart_Inshoes_R`
5. 点击"连接"按钮
6. 观察传感器数据和游戏动作

### 步骤 7：部署到生产环境（HTTPS）

```bash
# 构建生产版本
npm run build

# 部署到支持 HTTPS 的托管服务
# 例如：Vercel, Netlify, GitHub Pages (配置 HTTPS)

# Vercel 部署
npm i -g vercel
vercel --prod

# Netlify 部署
npm i -g netlify-cli
netlify deploy --prod
```

---

## 📖 API 参考

### BluetoothService

#### 方法

```typescript
// 请求设备（用户操作触发）
async requestDevice(): Promise<DeviceInfo | null>

// 连接设备
async connectDevice(deviceInfo: DeviceInfo): Promise<boolean>

// 断开设备
async disconnectDevice(deviceId: string): Promise<void>

// 设置数据回调
onData(callback: (data: SensorData) => void): void

// 设置设备状态回调
onDeviceState(callback: (device: DeviceInfo) => void): void

// 获取所有设备
getDevices(): DeviceInfo[]

// 获取已连接设备
getConnectedDevices(): DeviceInfo[]
```

### SensorProcessor

#### 方法

```typescript
// 处理传感器数据
processSensorData(sensorData: SensorData): void

// 设置压力阈值
setPressureThresholds(thresholds: {
  footPressureThreshold?: number;
  heelPressureThreshold?: number;
  stepPressureThreshold?: number;
}): void

// 获取当前阈值
getThresholds(): {
  footPressureThreshold: number;
  heelPressureThreshold: number;
  stepPressureThreshold: number;
}

// 重置历史数据
resetHistory(): void

// 设置动作回调
onAction(callback: (action: GameAction) => void): void
```

### useDevice Hook

```typescript
const {
  devices,              // 所有设备列表
  connectedDevices,     // 已连接设备列表
  sensorData,           // 最新传感器数据
  gameAction,           // 最新游戏动作
  isSupported,          // 是否支持 Web Bluetooth
  requestDevice,        // 请求设备连接
  connectDevice,        // 连接设备
  disconnectDevice,     // 断开设备
  setPressureThresholds // 设置压力阈值
} = useDevice();
```

---

## ❓ 常见问题

### 1. 浏览器不支持 Web Bluetooth？

**问题**：页面显示"不支持 Web Bluetooth"

**解决方案**：
- 使用 Chrome 56+, Edge 79+, 或 Opera 43+
- 确保网站运行在 HTTPS 或 localhost
- Firefox 需要在 `about:config` 中启用实验性功能（不推荐）
- Safari 不支持 Web Bluetooth

```typescript
// 检测浏览器支持
if (!navigator.bluetooth) {
  console.error('浏览器不支持 Web Bluetooth API');
  console.log('请使用 Chrome, Edge 或 Opera 浏览器');
}

// 检查 HTTPS
if (location.protocol !== 'https:' && location.hostname !== 'localhost') {
  console.error('需要 HTTPS 环境');
}
```

### 2. 点击扫描按钮没有反应？

**问题**：点击"扫描设备"后没有弹出设备选择器

**解决方案**：
- 确保在用户手势事件（如点击）中调用 `requestDevice()`
- 检查浏览器控制台是否有错误信息
- 确保设备已开机并处于可发现状态

```typescript
// ❌ 错误：不能在页面加载时自动扫描
useEffect(() => {
  bluetoothService.requestDevice(); // 会失败
}, []);

// ✅ 正确：在用户点击时扫描
<button onClick={() => bluetoothService.requestDevice()}>
  扫描设备
</button>
```

### 3. 连接后没有数据？

**问题**：设备连接成功，但没有收到传感器数据

**解决方案**：
- 检查特征值 UUID 是否正确
- 确认通知已启用（`startNotifications()`）
- 查看浏览器控制台的数据包日志
- 检查数据包解析逻辑

```typescript
// 调试：打印接收到的原始数据
characteristic.addEventListener('characteristicvaluechanged', (event) => {
  const value = (event.target as any).value;
  console.log('收到数据:', new Uint8Array(value.buffer));
});
```

### 4. 数据包校验失败？

**问题**：CRC8 校验一直失败

**解决方案**：
- 临时禁用校验进行调试
- 确认 CRC8 多项式为 0x07
- 检查校验数据范围是否正确

```typescript
// 临时禁用校验
private verifyCRC8(data: Uint8Array, checksum: number): boolean {
  // return this.calculateCRC8(data) === checksum;
  return true; // 临时跳过校验
}
```

### 5. 动作识别不准确？

**问题**：足部动作识别错误或灵敏度不合适

**解决方案**：
- 调整压力阈值
- 查看压力变化日志，分析合适的阈值
- 使用 `setPressureThresholds()` 动态调整

```typescript
// 在组件中添加阈值调整 UI
const [thresholds, setThresholds] = useState({
  footPressureThreshold: 50,
  heelPressureThreshold: 30,
  stepPressureThreshold: 80,
});

const handleThresholdChange = () => {
  setPressureThresholds(thresholds);
};

// UI
<input
  type="range"
  min="10"
  max="200"
  value={thresholds.footPressureThreshold}
  onChange={(e) => setThresholds({
    ...thresholds,
    footPressureThreshold: Number(e.target.value)
  })}
/>
```

### 6. 设备断开后无法重连？

**问题**：设备断开后点击连接按钮没反应

**解决方案**：
- 监听 `gattserverdisconnected` 事件
- 在断开时清理设备状态
- 重连前检查设备状态

```typescript
device.addEventListener('gattserverdisconnected', () => {
  console.log('设备断开，清理状态');
  deviceInfo.connected = false;
  deviceInfo.server = undefined;
  deviceInfo.characteristic = undefined;
});

// 重连时检查
if (device.gatt?.connected) {
  console.log('设备已连接，无需重连');
  return;
}
```

### 7. 内存占用持续增长？

**问题**：长时间运行后浏览器内存占用过高

**解决方案**：
- 定期清理历史数据
- 限制缓冲区大小
- 及时清理事件监听器

```typescript
// 定期清理历史数据
useEffect(() => {
  const timer = setInterval(() => {
    sensorProcessor.resetHistory();
  }, 5 * 60 * 1000); // 每 5 分钟

  return () => clearInterval(timer);
}, []);

// 限制缓冲区
if (buffer.length > 10000) {
  this.dataBuffers.set(deviceId, new Uint8Array());
  console.warn('缓冲区溢出，已清空');
}
```

### 8. CORS 错误？

**问题**：在某些情况下遇到 CORS 跨域错误

**解决方案**：
- Web Bluetooth API 不涉及网络请求，不应有 CORS 问题
- 如果是其他 API 调用，确保后端配置 CORS
- 开发环境可以配置代理

```javascript
// vite.config.ts
export default {
  server: {
    proxy: {
      '/api': 'http://localhost:8080'
    }
  }
}
```

---

## 💡 最佳实践

### 1. 错误处理

```typescript
// 始终使用 try-catch
async function safeConnect(deviceId: string) {
  try {
    await connectDevice(deviceId);
    alert('连接成功！');
  } catch (error) {
    console.error('连接失败:', error);
    alert('连接失败，请重试');
  }
}
```

### 2. 用户体验

```typescript
// 显示加载状态
const [isConnecting, setIsConnecting] = useState(false);

const handleConnect = async (deviceId: string) => {
  setIsConnecting(true);
  try {
    await connectDevice(deviceId);
  } finally {
    setIsConnecting(false);
  }
};

// UI
<button disabled={isConnecting}>
  {isConnecting ? '连接中...' : '连接'}
</button>
```

### 3. 性能优化

```typescript
// 使用 React.memo 避免不必要的重渲染
export const SensorVisualization = React.memo(() => {
  // ...
});

// 使用 useMemo 缓存计算结果
const pressureAnalysis = useMemo(() => {
  return analyzePressure(sensorData);
}, [sensorData]);
```

### 4. TypeScript 类型安全

```typescript
// 定义清晰的类型
interface Props {
  deviceId: string;
  onConnect: (id: string) => void;
}

// 使用泛型
function createService<T extends BaseService>(ServiceClass: new () => T): T {
  return new ServiceClass();
}
```

### 5. 测试

```typescript
// 使用 Mock 进行单元测试
const mockBluetoothService = {
  requestDevice: jest.fn(),
  connectDevice: jest.fn(),
  onData: jest.fn(),
};

// 测试组件
test('should connect device on button click', async () => {
  render(<DeviceConnect />);
  const button = screen.getByText('连接');
  await userEvent.click(button);
  expect(mockBluetoothService.connectDevice).toHaveBeenCalled();
});
```

---

## 📝 附录

### A. 完整项目结构

```
smart-shoes-app/
├── public/
│   └── index.html
├── src/
│   ├── config/
│   │   └── ble.ts                      # BLE 配置常量
│   ├── types/
│   │   └── sensor.ts                   # TypeScript 类型定义
│   ├── services/
│   │   ├── BluetoothService.ts         # BLE 服务（~500 行）
│   │   └── SensorProcessor.ts          # 数据处理（~200 行）
│   ├── contexts/
│   │   └── DeviceContext.tsx           # React Context（~150 行）
│   ├── components/
│   │   ├── DeviceConnect.tsx           # 设备连接 UI
│   │   ├── DeviceConnect.css
│   │   ├── GameControl.tsx             # 游戏控制 UI
│   │   ├── GameControl.css
│   │   ├── SensorVisualization.tsx     # 传感器可视化
│   │   └── SensorVisualization.css
│   ├── App.tsx                         # 主应用
│   ├── App.css
│   ├── main.tsx                        # 入口文件
│   └── vite-env.d.ts
├── package.json
├── tsconfig.json
└── vite.config.ts                      # Vite 配置
```

### B. package.json 示例

```json
{
  "name": "smart-shoes-app",
  "version": "1.0.0",
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "tsc && vite build",
    "preview": "vite preview"
  },
  "dependencies": {
    "react": "^18.2.0",
    "react-dom": "^18.2.0"
  },
  "devDependencies": {
    "@types/react": "^18.2.0",
    "@types/react-dom": "^18.2.0",
    "@vitejs/plugin-react": "^4.0.0",
    "typescript": "^5.0.0",
    "vite": "^4.4.0"
  }
}
```

### C. 参考资料

- **Web Bluetooth API 官方文档**: https://developer.mozilla.org/en-US/docs/Web/API/Web_Bluetooth_API
- **Web Bluetooth Samples**: https://googlechrome.github.io/samples/web-bluetooth/
- **Can I Use (浏览器兼容性)**: https://caniuse.com/web-bluetooth
- **Nordic UART Service**: https://developer.nordicsemi.com/nRF_Connect_SDK/doc/latest/nrf/libraries/bluetooth_services/services/nus.html

---

## 🎉 总结

本文档提供了基于 **React + Web Bluetooth API** 的智能鞋设备完整集成方案：

✅ **无需原生应用**：直接在浏览器中连接和控制设备
✅ **完整的 TypeScript 实现**：类型安全、易于维护
✅ **React Hooks 和 Context**：现代化的状态管理
✅ **数据协议兼容**：与 Flutter 版本完全一致
✅ **可视化组件**：实时传感器数据展示
✅ **生产就绪**：错误处理、性能优化、最佳实践

通过本文档，你可以快速在 React 项目中集成智能鞋支持，实现完整的数据采集、处理和可视化功能。

---

**文档版本**: v1.0
**最后更新**: 2025-01
**维护者**: shoeChord Development Team

---

**祝你集成顺利！** 🚀👟🌐
