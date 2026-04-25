/**
 * DeviceContext - 设备状态管理
 * 使用React Context提供全局的设备连接状态、传感器数据和游戏动作
 *
 * 主要功能:
 * - 管理设备列表和连接状态
 * - 提供实时传感器数据
 * - 提供识别的游戏动作
 * - 封装BluetoothService和SensorProcessor
 */

'use client'

import React, { createContext, useContext, useState, useCallback, useEffect, useRef } from 'react'
import { BluetoothService } from '@/services/BluetoothService'
import { SensorProcessor } from '@/services/SensorProcessor'
import type { DeviceInfo, SensorData, GameAction, PressureThresholds, DualThresholdConfig } from '@/types/sensor'

// 🔥 localStorage键名
const STORAGE_KEY_DEVICES = 'drum_bluetooth_devices'

// 🔥 设备信息的简化存储格式
interface StoredDeviceInfo {
  id: string
  name: string
  type: 'left' | 'right'
}

interface DeviceContextType {
  // 设备状态
  devices: DeviceInfo[]
  connectedDevices: DeviceInfo[]
  isSupported: boolean
  isReconnecting: boolean  // 🔥 新增：自动重连状态

  // 数据流 - 改为Map结构支持多设备
  sensorData: SensorData | null                           // 最新的传感器数据(任意设备)
  sensorDataMap: Map<string, SensorData>                  // 按设备ID存储的传感器数据
  gameAction: GameAction | null                           // 最新的游戏动作(任意设备)
  gameActionMap: Map<string, GameAction>                  // 按设备ID存储的游戏动作

  // 设备操作
  requestDevice: () => Promise<void>
  connectDevice: (deviceId: string) => Promise<void>
  disconnectDevice: (deviceId: string) => Promise<void>

  // 配置
  setPressureThresholds: (thresholds: Partial<PressureThresholds>) => void
  setDualThresholdConfig: (config: DualThresholdConfig) => void  // 🔥 新增：双阈值配置

  // 🔥 性能优化：直接回调通道（绕过React状态更新）
  registerDirectActionCallback: (callback: ((action: GameAction) => void) | null) => void

  // 🔥 数据收集：注册原始数据回调
  registerRawDataCallback: (callback: ((data: {
    deviceId: string
    deviceName: string
    receiveTime: number
    receiveTimeAbsolute: Date
    data: Uint8Array
    packetInterval?: number
  }) => void) | null) => void
}

const DeviceContext = createContext<DeviceContextType | undefined>(undefined)

export const DeviceProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // 服务实例(使用useRef避免重复创建)
  const bluetoothServiceRef = useRef<BluetoothService | null>(null)
  const sensorProcessorRef = useRef<SensorProcessor | null>(null)

  // 状态
  const [devices, setDevices] = useState<DeviceInfo[]>([])
  const [isSupported, setIsSupported] = useState(false)
  const [isReconnecting, setIsReconnecting] = useState(false)  // 🔥 新增：自动重连状态

  // 🔥 性能优化：使用ref存储高频更新的数据，避免触发重渲染
  const sensorDataRef = useRef<SensorData | null>(null)
  const sensorDataMapRef = useRef<Map<string, SensorData>>(new Map())
  const gameActionRef = useRef<GameAction | null>(null)
  const gameActionMapRef = useRef<Map<string, GameAction>>(new Map())

  // 🔥 保留state用于需要响应式的场景（如UI显示）
  const [sensorData, setSensorData] = useState<SensorData | null>(null)
  const [sensorDataMap, setSensorDataMap] = useState<Map<string, SensorData>>(new Map())
  const [gameAction, setGameAction] = useState<GameAction | null>(null)
  const [gameActionMap, setGameActionMap] = useState<Map<string, GameAction>>(new Map())

  // 🔥 节流：限制UI更新频率为100ms一次
  const lastUIUpdateTime = useRef<number>(0)

  // 🔥 性能优化：直接回调通道（绕过React状态更新，实现零延迟响应）
  const gameActionDirectCallbackRef = useRef<((action: GameAction) => void) | null>(null)

  // 🔥 自动重连管理
  const reconnectAttemptsRef = useRef<Map<string, number>>(new Map())  // 记录每个设备的重连次数
  const reconnectTimersRef = useRef<Map<string, NodeJS.Timeout>>(new Map())  // 记录每个设备的重连定时器
  const MAX_RECONNECT_ATTEMPTS = 5  // 最大重连尝试次数
  const INITIAL_RECONNECT_DELAY = 1000  // 初始重连延迟(ms)

  /**
   * 🔥 保存已连接设备到localStorage
   */
  const saveConnectedDevices = useCallback((connectedDevices: DeviceInfo[]) => {
    try {
      const storedDevices: StoredDeviceInfo[] = connectedDevices.map(d => ({
        id: d.id,
        name: d.name,
        type: d.type,
      }))
      localStorage.setItem(STORAGE_KEY_DEVICES, JSON.stringify(storedDevices))
      console.log('✅ 已保存设备信息到localStorage:', storedDevices.length, '个设备')
    } catch (error) {
      console.error('❌ 保存设备信息失败:', error)
    }
  }, [])

  /**
   * 🔥 从localStorage加载设备信息
   */
  const loadSavedDevices = useCallback((): StoredDeviceInfo[] => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_DEVICES)
      if (!saved) return []
      const devices = JSON.parse(saved) as StoredDeviceInfo[]
      console.log('📖 从localStorage加载设备信息:', devices.length, '个设备')
      return devices
    } catch (error) {
      console.error('❌ 加载设备信息失败:', error)
      return []
    }
  }, [])

  /**
   * 🔥 处理设备断连后的自动重连（带指数退避）
   */
  const handleDeviceDisconnect = useCallback(async (device: DeviceInfo) => {
    const deviceId = device.id
    
    // 清除之前的重连定时器
    const existingTimer = reconnectTimersRef.current.get(deviceId)
    if (existingTimer) {
      clearTimeout(existingTimer)
    }

    // 获取当前重连次数
    const attempts = reconnectAttemptsRef.current.get(deviceId) || 0
    
    if (attempts >= MAX_RECONNECT_ATTEMPTS) {
      console.warn(`⚠️ 设备 ${device.name} 已达到最大重连次数(${MAX_RECONNECT_ATTEMPTS})，停止重连`)
      console.log('💡 提示：请检查设备电量、距离或蓝牙信号强度，然后手动重新连接')
      reconnectAttemptsRef.current.delete(deviceId)
      setIsReconnecting(false)
      return
    }

    // 计算重连延迟（指数退避：1s, 2s, 4s, 8s, 16s）
    const delay = INITIAL_RECONNECT_DELAY * Math.pow(2, attempts)
    reconnectAttemptsRef.current.set(deviceId, attempts + 1)
    
    console.log(`🔄 设备 ${device.name} 将在 ${delay}ms 后进行第 ${attempts + 1}/${MAX_RECONNECT_ATTEMPTS} 次重连...`)
    setIsReconnecting(true)

    // 设置重连定时器
    const timer = setTimeout(async () => {
      if (!bluetoothServiceRef.current) return

      try {
        console.log(`🔗 尝试重连设备: ${device.name}`)
        const success = await bluetoothServiceRef.current.connectDevice(device, 1) // 单次尝试
        
        if (success) {
          console.log(`✅ 设备 ${device.name} 重连成功！`)
          // 重置重连计数
          reconnectAttemptsRef.current.delete(deviceId)
          reconnectTimersRef.current.delete(deviceId)
          setIsReconnecting(false)
          
          // 更新保存的设备列表
          const allDevices = bluetoothServiceRef.current.getDevices()
          const connected = allDevices.filter(d => d.connected)
          saveConnectedDevices(connected)
        } else {
          console.warn(`❌ 设备 ${device.name} 重连失败，将继续尝试...`)
          // 递归尝试下一次重连
          handleDeviceDisconnect(device)
        }
      } catch (error) {
        console.error(`❌ 重连设备 ${device.name} 时出错:`, error)
        // 递归尝试下一次重连
        handleDeviceDisconnect(device)
      }
    }, delay)

    reconnectTimersRef.current.set(deviceId, timer)
  }, [saveConnectedDevices])

  /**
   * 🔥 自动重连之前连接的设备（页面加载时）
   */
  const autoReconnectDevices = useCallback(async () => {
    if (!bluetoothServiceRef.current) return
    if (typeof navigator === 'undefined' || !navigator.bluetooth) return

    // 检查是否有getDevices API (Chrome 85+)
    if (!navigator.bluetooth.getDevices) {
      console.log('ℹ️ 浏览器不支持 navigator.bluetooth.getDevices()，跳过自动重连')
      return
    }

    const savedDevices = loadSavedDevices()
    if (savedDevices.length === 0) {
      console.log('ℹ️ 没有保存的设备信息')
      return
    }

    setIsReconnecting(true)
    console.log('🔄 开始自动重连...')

    try {
      // 获取浏览器已授权的设备
      const authorizedDevices = await navigator.bluetooth.getDevices()
      console.log(`📱 浏览器已授权 ${authorizedDevices.length} 个设备`)

      let reconnectedCount = 0

      // 尝试重连每个保存的设备
      for (const saved of savedDevices) {
        const authorizedDevice = authorizedDevices.find(d => d.id === saved.id)

        if (authorizedDevice) {
          console.log(`🔗 尝试重连设备: ${saved.name} (${saved.id})`)

          // 创建DeviceInfo对象
          const deviceInfo: DeviceInfo = {
            id: saved.id,
            name: saved.name,
            type: saved.type,
            connected: false,
            device: authorizedDevice,
          }

          // 尝试连接
          const success = await bluetoothServiceRef.current.connectDevice(deviceInfo)
          if (success) {
            reconnectedCount++
            setDevices(prev => {
              const exists = prev.some(d => d.id === deviceInfo.id)
              if (exists) return prev
              return [...prev, deviceInfo]
            })
            console.log(`✅ 设备重连成功: ${saved.name}`)
          } else {
            console.warn(`⚠️ 设备重连失败: ${saved.name}`)
          }
        } else {
          console.log(`ℹ️ 设备未授权或未找到: ${saved.name}`)
        }
      }

      if (reconnectedCount > 0) {
        console.log(`🎉 成功重连 ${reconnectedCount}/${savedDevices.length} 个设备`)
      } else {
        console.log('ℹ️ 没有设备成功重连，可能设备未开机或已断开授权')
      }

    } catch (error) {
      console.error('❌ 自动重连失败:', error)
    } finally {
      setIsReconnecting(false)
    }
  }, [loadSavedDevices])

  // 初始化服务
  useEffect(() => {
    // 检查浏览器支持
    const supported = BluetoothService.isSupported()
    setIsSupported(supported)

    if (!supported) {
      console.warn('⚠️ Web Bluetooth API 不被支持')
      return
    }

    try {
      // 创建BluetoothService实例
      if (!bluetoothServiceRef.current) {
        bluetoothServiceRef.current = new BluetoothService()
        console.log('✅ BluetoothService 已创建')
      }

      // 创建SensorProcessor实例
      if (!sensorProcessorRef.current) {
        sensorProcessorRef.current = new SensorProcessor()
        console.log('✅ SensorProcessor 已创建')
      }

      const bluetoothService = bluetoothServiceRef.current
      const sensorProcessor = sensorProcessorRef.current

      // 设置数据回调: BluetoothService → SensorProcessor
      bluetoothService.onData((data: SensorData) => {
        // 🔥 立即更新ref（不触发重渲染）
        sensorDataRef.current = data
        sensorDataMapRef.current.set(data.deviceId, data)

        // 🔥 节流更新UI state（每100ms最多更新一次）
        const now = Date.now()
        if (now - lastUIUpdateTime.current >= 100) {
          setSensorData(data)
          setSensorDataMap(new Map(sensorDataMapRef.current))
          lastUIUpdateTime.current = now
        }

        // 🔥 优化：同步到下一个渲染帧，保证动作触发和视觉反馈在同一帧
        requestAnimationFrame(() => {
          sensorProcessor.processSensorData(data)
        })
      })

      // 设置设备状态回调
      bluetoothService.onDeviceState((device: DeviceInfo) => {
        setDevices(prev => {
          const index = prev.findIndex(d => d.id === device.id)
          if (index >= 0) {
            const newDevices = [...prev]
            newDevices[index] = device
            return newDevices
          }
          return [...prev, device]
        })
      })

      // 🔥 设置设备断连回调 - 触发自动重连
      bluetoothService.onDeviceDisconnect((device: DeviceInfo) => {
        console.log(`🔌 检测到设备断开: ${device.name}，准备自动重连...`)
        handleDeviceDisconnect(device)
      })

      // 设置动作回调: SensorProcessor → React State
      sensorProcessor.onAction((action: GameAction) => {
        // 🔥 性能优化：优先调用直接回调（零延迟，不经过React调度）
        if (gameActionDirectCallbackRef.current) {
          try {
            gameActionDirectCallbackRef.current(action)
          } catch (error) {
            console.error('❌ 直接回调执行失败:', error)
          }
        }

        // 🔥 立即更新ref（不触发重渲染）
        gameActionRef.current = action
        gameActionMapRef.current.set(action.deviceId, action)

        // 🔥 动作回调：更新UI state（仅用于UI显示，不影响游戏逻辑）
        setGameAction(action)
        setGameActionMap(new Map(gameActionMapRef.current))
      })

      console.log('✅ DeviceContext 初始化完成')

      // 🔥 尝试自动重连之前的设备
      setTimeout(() => {
        autoReconnectDevices()
      }, 500) // 延迟500ms确保服务初始化完成

    } catch (error) {
      console.error('❌ DeviceContext 初始化失败:', error)
    }

    // 清理函数
    return () => {
      // 🔥 清除所有重连定时器
      reconnectTimersRef.current.forEach(timer => clearTimeout(timer))
      reconnectTimersRef.current.clear()
      reconnectAttemptsRef.current.clear()
      
      // 断开所有设备
      if (bluetoothServiceRef.current) {
        const connectedDevices = bluetoothServiceRef.current.getConnectedDevices()
        connectedDevices.forEach(device => {
          bluetoothServiceRef.current?.disconnectDevice(device.id)
        })
      }
    }
  }, [autoReconnectDevices, handleDeviceDisconnect])

  /**
   * 请求设备
   * 注意: 必须由用户手势触发
   */
  const requestDevice = useCallback(async () => {
    if (!bluetoothServiceRef.current) {
      alert('蓝牙服务不可用')
      return
    }

    const device = await bluetoothServiceRef.current.requestDevice()
    if (device) {
      setDevices(prev => {
        // 避免重复添加
        const exists = prev.some(d => d.id === device.id)
        if (exists) {
          return prev
        }
        return [...prev, device]
      })

      // 自动连接 - 直接使用返回的device对象，不依赖状态更新
      const success = await bluetoothServiceRef.current.connectDevice(device)
      if (success) {
        console.log(`✅ 设备 ${device.name} 已自动连接`)

        // 🔥 清除重连计数（新设备连接成功）
        reconnectAttemptsRef.current.delete(device.id)

        // 🔥 保存已连接设备
        const allDevices = bluetoothServiceRef.current.getDevices()
        const connected = allDevices.filter(d => d.connected)
        saveConnectedDevices(connected)
      } else {
        console.error(`❌ 设备 ${device.name} 自动连接失败`)
      }
    }
  }, [saveConnectedDevices])

  /**
   * 连接设备
   */
  const connectDevice = useCallback(async (deviceId: string) => {
    if (!bluetoothServiceRef.current) return

    // 从 BluetoothService 获取设备，而不是依赖 React 状态
    const allDevices = bluetoothServiceRef.current.getDevices()
    const device = allDevices.find(d => d.id === deviceId)

    if (device && !device.connected) {
      const success = await bluetoothServiceRef.current.connectDevice(device)
      if (success) {
        console.log(`✅ 设备 ${device.name} 已连接`)

        // 🔥 清除重连计数（手动连接成功）
        reconnectAttemptsRef.current.delete(deviceId)
        const timer = reconnectTimersRef.current.get(deviceId)
        if (timer) {
          clearTimeout(timer)
          reconnectTimersRef.current.delete(deviceId)
        }

        // 🔥 保存已连接设备
        const updatedDevices = bluetoothServiceRef.current.getDevices()
        const connected = updatedDevices.filter(d => d.connected)
        saveConnectedDevices(connected)
      } else {
        console.error(`❌ 设备 ${device.name} 连接失败`)
      }
    }
  }, [saveConnectedDevices])

  /**
   * 断开设备
   */
  const disconnectDevice = useCallback(async (deviceId: string) => {
    if (!bluetoothServiceRef.current) return
    
    // 🔥 清除该设备的重连定时器和计数（手动断开不需要自动重连）
    const timer = reconnectTimersRef.current.get(deviceId)
    if (timer) {
      clearTimeout(timer)
      reconnectTimersRef.current.delete(deviceId)
    }
    reconnectAttemptsRef.current.delete(deviceId)
    
    await bluetoothServiceRef.current.disconnectDevice(deviceId)

    // 🔥 更新保存的设备列表
    const allDevices = bluetoothServiceRef.current.getDevices()
    const connected = allDevices.filter(d => d.connected)
    saveConnectedDevices(connected)
  }, [saveConnectedDevices])

  /**
   * 设置压力阈值
   */
  const setPressureThresholds = useCallback((thresholds: Partial<PressureThresholds>) => {
    if (!sensorProcessorRef.current) return
    sensorProcessorRef.current.setPressureThresholds(thresholds)
  }, [])

  /**
   * 🔥 新增：设置双阈值配置
   */
  const setDualThresholdConfig = useCallback((config: DualThresholdConfig) => {
    if (!sensorProcessorRef.current) return
    sensorProcessorRef.current.setDualThresholdConfig(config)
  }, [])

  /**
   * 🔥 性能优化：注册直接回调函数（绕过React状态更新）
   * 用于游戏逻辑直接响应动作，实现零延迟
   */
  const registerDirectActionCallback = useCallback((callback: ((action: GameAction) => void) | null) => {
    gameActionDirectCallbackRef.current = callback
    if (callback) {
      console.log('✅ 直接回调已注册（零延迟模式）')
    } else {
      console.log('🔄 直接回调已清除')
    }
  }, [])

  /**
   * 🔥 数据收集：注册原始数据回调
   * 用于数据帧收集和调试
   */
  const registerRawDataCallback = useCallback((callback: ((data: {
    deviceId: string
    deviceName: string
    receiveTime: number
    receiveTimeAbsolute: Date
    data: Uint8Array
    packetInterval?: number
  }) => void) | null) => {
    if (bluetoothServiceRef.current) {
      bluetoothServiceRef.current.onRawData(callback || (() => {}))
      if (callback) {
        console.log('✅ 原始数据回调已注册（数据收集模式）')
      } else {
        console.log('🔄 原始数据回调已清除')
      }
    }
  }, [])

  // 计算已连接设备
  const connectedDevices = devices.filter(d => d.connected)

  return (
    <DeviceContext.Provider
      value={{
        devices,
        connectedDevices,
        isSupported,
        isReconnecting,  // 🔥 新增：自动重连状态
        sensorData,
        sensorDataMap,
        gameAction,
        gameActionMap,
        requestDevice,
        connectDevice,
        disconnectDevice,
        setPressureThresholds,
        setDualThresholdConfig,        // 🔥 新增：双阈值配置
        registerDirectActionCallback,  // 🔥 性能优化：直接回调通道
        registerRawDataCallback,       // 🔥 数据收集：原始数据回调
      }}
    >
      {children}
    </DeviceContext.Provider>
  )
}

/**
 * useDevice Hook
 * 用于在组件中访问设备状态和操作
 */
export const useDevice = () => {
  const context = useContext(DeviceContext)
  if (!context) {
    throw new Error('useDevice must be used within DeviceProvider')
  }
  return context
}
