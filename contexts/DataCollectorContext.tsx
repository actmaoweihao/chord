'use client'

/**
 * DataCollectorContext - 数据收集上下文
 * 提供数据帧收集功能的React集成
 */

import React, { createContext, useContext, useState, useCallback, useEffect, useRef } from 'react'
import { DataCollector } from '@/services/DataCollector'
import type {
  RawDataFrameRecord,
  DataCollectorConfig,
  DataCollectorStats
} from '@/types/sensor'

interface DataCollectorContextType {
  // 状态
  frames: RawDataFrameRecord[]
  latestFrame: RawDataFrameRecord | null
  stats: DataCollectorStats
  isCollecting: boolean

  // 控制方法
  startCollecting: () => void
  stopCollecting: () => void
  clearData: () => void

  // 查询方法
  getFramesByDevice: (deviceId: string) => RawDataFrameRecord[]
  getLatestFrames: (count: number) => RawDataFrameRecord[]

  // 导出方法
  exportJSON: (includeRawData?: boolean) => string
  exportCSV: () => string
  downloadJSON: (filename?: string) => void
  downloadCSV: (filename?: string) => void

  // 配置方法
  updateConfig: (config: Partial<DataCollectorConfig>) => void
  getConfig: () => DataCollectorConfig

  // DataCollector 实例（用于高级操作）
  collector: DataCollector
}

const DataCollectorContext = createContext<DataCollectorContextType | undefined>(undefined)

export const DataCollectorProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // 创建 DataCollector 实例（只创建一次）
  const collectorRef = useRef<DataCollector>(new DataCollector())
  const collector = collectorRef.current

  // 状态
  const [frames, setFrames] = useState<RawDataFrameRecord[]>([])
  const [latestFrame, setLatestFrame] = useState<RawDataFrameRecord | null>(null)
  const [stats, setStats] = useState<DataCollectorStats>(collector.getStats())
  const [isCollecting, setIsCollecting] = useState<boolean>(false)

  // 设置回调
  useEffect(() => {
    // 新帧回调
    collector.onNewFrame((frame) => {
      setLatestFrame(frame)
      // 更新帧列表（只保留最新1000帧用于UI显示）
      setFrames(prev => [...prev, frame].slice(-1000))
    })

    // 统计更新回调
    collector.onStatsUpdate((newStats) => {
      setStats(newStats)
    })

    // 缓冲区满回调
    collector.onBufferFull(() => {
      console.warn('⚠️ 数据缓冲区已满，删除最旧的数据帧')
    })
  }, [collector])

  // 开始收集
  const startCollecting = useCallback(() => {
    collector.startCollecting()
    setIsCollecting(true)
  }, [collector])

  // 停止收集
  const stopCollecting = useCallback(() => {
    collector.stopCollecting()
    setIsCollecting(false)
  }, [collector])

  // 清空数据
  const clearData = useCallback(() => {
    collector.clearFrames()
    setFrames([])
    setLatestFrame(null)
    setStats(collector.getStats())
  }, [collector])

  // 按设备获取帧
  const getFramesByDevice = useCallback((deviceId: string) => {
    return collector.getFramesByDevice(deviceId)
  }, [collector])

  // 获取最新N帧
  const getLatestFrames = useCallback((count: number) => {
    return collector.getLatestFrames(count)
  }, [collector])

  // 导出JSON
  const exportJSON = useCallback((includeRawData?: boolean) => {
    return collector.exportToJSON(includeRawData)
  }, [collector])

  // 导出CSV
  const exportCSV = useCallback(() => {
    return collector.exportToCSV()
  }, [collector])

  // 下载JSON
  const downloadJSON = useCallback((filename?: string) => {
    collector.downloadJSON(filename)
  }, [collector])

  // 下载CSV
  const downloadCSV = useCallback((filename?: string) => {
    collector.downloadCSV(filename)
  }, [collector])

  // 更新配置
  const updateConfig = useCallback((config: Partial<DataCollectorConfig>) => {
    collector.updateConfig(config)
  }, [collector])

  // 获取配置
  const getConfig = useCallback(() => {
    return collector.getConfig()
  }, [collector])

  return (
    <DataCollectorContext.Provider
      value={{
        frames,
        latestFrame,
        stats,
        isCollecting,
        startCollecting,
        stopCollecting,
        clearData,
        getFramesByDevice,
        getLatestFrames,
        exportJSON,
        exportCSV,
        downloadJSON,
        downloadCSV,
        updateConfig,
        getConfig,
        collector,
      }}
    >
      {children}
    </DataCollectorContext.Provider>
  )
}

export const useDataCollector = () => {
  const context = useContext(DataCollectorContext)
  if (!context) {
    throw new Error('useDataCollector must be used within DataCollectorProvider')
  }
  return context
}
