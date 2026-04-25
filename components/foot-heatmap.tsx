/**
 * FootHeatmap - 脚型压力热力图组件
 *
 * 功能:
 * - 可视化16路压力传感器数据
 * - 按脚型布局显示
 * - 热力图颜色映射(蓝→黄→红)
 * - 支持左右脚
 */

"use client"

import { useMemo } from "react"
import type { SensorData } from "@/types/sensor"
import { SENSOR_LAYOUT } from "@/config/ble"

export interface FootHeatmapProps {
  /** 传感器数据 */
  sensorData: SensorData | null
  /** 脚的类型 */
  footType: 'left' | 'right'
  /** 紧凑模式 */
  compact?: boolean
  /** 自定义类名 */
  className?: string
}

/**
 * 根据压力值生成热力图颜色
 * < 200 = 灰色（无效压力）
 * 200-800 = 深蓝到亮蓝（轻压）
 * 800-2000 = 亮蓝到黄色（中压）
 * 2000+ = 黄色到红色（重压）
 */
function getPressureColor(pressure: number, maxPressure: number = 4095): string {
  // 压力小于200：灰色（无效压力）
  if (pressure < 200) {
    return '#e5e7eb' // 浅灰色
  }

  // 压力 >= 200：根据力度分级显示
  if (pressure < 800) {
    // 200-800: 深蓝 → 亮蓝
    const t = (pressure - 200) / 600 // 归一化到 0-1
    const r = Math.round(30 + (59 - 30) * t)      // 30 → 59
    const g = Math.round(58 + (130 - 58) * t)     // 58 → 130
    const b = Math.round(138 + (246 - 138) * t)   // 138 → 246
    return `rgb(${r}, ${g}, ${b})`
  } else if (pressure < 2000) {
    // 800-2000: 亮蓝 → 黄色
    const t = (pressure - 800) / 1200 // 归一化到 0-1
    const r = Math.round(59 + (234 - 59) * t)     // 59 → 234
    const g = Math.round(130 + (179 - 130) * t)   // 130 → 179
    const b = Math.round(246 + (8 - 246) * t)     // 246 → 8
    return `rgb(${r}, ${g}, ${b})`
  } else {
    // 2000+: 黄色 → 红色
    const t = Math.min((pressure - 2000) / 2000, 1) // 归一化，最大到4000
    const r = Math.round(234 + (220 - 234) * t)   // 234 → 220
    const g = Math.round(179 + (38 - 179) * t)    // 179 → 38
    const b = Math.round(8 + (38 - 8) * t)        // 8 → 38
    return `rgb(${r}, ${g}, ${b})`
  }
}

/**
 * 压力值分级显示
 */
function getPressureLevel(pressure: number): string {
  if (pressure < 200) return '无'
  if (pressure < 800) return '轻'
  if (pressure < 2000) return '中'
  if (pressure < 3500) return '重'
  return '极重'
}

export function FootHeatmap({
  sensorData,
  footType,
  compact = false,
  className = ''
}: FootHeatmapProps) {
  const pressureSensors = useMemo(() => {
    return sensorData?.pressureSensors || Array(16).fill(0)
  }, [sensorData])

  // 计算压力统计 - 使用 config/ble.ts 的 SENSOR_LAYOUT 确保一致性
  const pressureStats = useMemo(() => {
    // 根据脚型选择正确的传感器布局
    const layout = footType === 'left' ? SENSOR_LAYOUT.LEFT_FOOT : SENSOR_LAYOUT.RIGHT_FOOT
    
    // 前脚掌压力 - 使用布局定义的传感器索引
    const footPressure = layout.FOOT_SENSORS.reduce((sum, idx) => sum + pressureSensors[idx], 0)
    
    // 中足压力
    const midPressure = layout.MIDDLE_SENSORS.reduce((sum, idx) => sum + pressureSensors[idx], 0)
    
    // 脚跟压力
    const heelPressure = layout.HEEL_SENSORS.reduce((sum, idx) => sum + pressureSensors[idx], 0)
    
    // 总压力
    const totalPressure = footPressure + midPressure + heelPressure
    
    // 最大单点压力
    const maxPressure = Math.max(...pressureSensors)

    return { footPressure, midPressure, heelPressure, totalPressure, maxPressure }
  }, [pressureSensors, footType])

  const cellSize = compact ? 'w-8 h-8 text-[10px]' : 'w-12 h-12 text-xs'

  return (
    <div className={`space-y-3 ${className}`}>
      {/* 脚型标识 */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="text-lg font-bold">
            {footType === 'left' ? '👣 左脚' : '🦶 右脚'}
          </div>
          {sensorData && (
            <div className="text-xs text-muted-foreground">
              {sensorData.timestamp.toLocaleTimeString()}
            </div>
          )}
        </div>
        <div className="text-xs font-mono text-muted-foreground">
          总压: {pressureStats.totalPressure.toFixed(0)}
        </div>
      </div>

      {/* 脚型热力图 */}
      <div className="relative bg-muted/30 rounded-lg p-4">
        {/* 前脚掌区域 (0-7) */}
        <div className="space-y-1 mb-2">
          <div className="text-[10px] text-muted-foreground mb-1 text-center">前脚掌</div>
          <div className="flex justify-center gap-1">
            {pressureSensors.slice(0, 4).map((pressure, i) => (
              <div
                key={i}
                className={`${cellSize} rounded flex flex-col items-center justify-center font-mono transition-all duration-200 shadow-sm`}
                style={{
                  backgroundColor: getPressureColor(pressure),
                  color: pressure > 2000 ? '#fff' : '#000'
                }}
                title={`传感器 ${i}\n压力: ${pressure.toFixed(0)}\n等级: ${getPressureLevel(pressure)}`}
              >
                <div className={compact ? "text-[8px]" : "text-[9px]"}>S{i}</div>
                <div className={compact ? "text-[10px] font-bold" : "text-xs font-bold"}>{pressure.toFixed(0)}</div>
              </div>
            ))}
          </div>
          <div className="flex justify-center gap-1">
            {pressureSensors.slice(4, 8).map((pressure, i) => (
              <div
                key={i + 4}
                className={`${cellSize} rounded flex flex-col items-center justify-center font-mono transition-all duration-200 shadow-sm`}
                style={{
                  backgroundColor: getPressureColor(pressure),
                  color: pressure > 2000 ? '#fff' : '#000'
                }}
                title={`传感器 ${i + 4}\n压力: ${pressure.toFixed(0)}\n等级: ${getPressureLevel(pressure)}`}
              >
                <div className={compact ? "text-[8px]" : "text-[9px]"}>S{i + 4}</div>
                <div className={compact ? "text-[10px] font-bold" : "text-xs font-bold"}>{pressure.toFixed(0)}</div>
              </div>
            ))}
          </div>
        </div>

        {/* 中足区域 (8-9) */}
        <div className="space-y-1 mb-2">
          <div className="text-[10px] text-muted-foreground mb-1 text-center">中足</div>
          <div className="flex justify-center gap-1">
            <div className={`${cellSize} invisible`}></div> {/* 占位 */}
            {pressureSensors.slice(8, 10).map((pressure, i) => (
              <div
                key={i + 8}
                className={`${cellSize} rounded flex flex-col items-center justify-center font-mono transition-all duration-200 shadow-sm`}
                style={{
                  backgroundColor: getPressureColor(pressure),
                  color: pressure > 2000 ? '#fff' : '#000'
                }}
                title={`传感器 ${i + 8}\n压力: ${pressure.toFixed(0)}\n等级: ${getPressureLevel(pressure)}`}
              >
                <div className={compact ? "text-[8px]" : "text-[9px]"}>S{i + 8}</div>
                <div className={compact ? "text-[10px] font-bold" : "text-xs font-bold"}>{pressure.toFixed(0)}</div>
              </div>
            ))}
            <div className={`${cellSize} invisible`}></div> {/* 占位 */}
          </div>
        </div>

        {/* 脚跟区域 (10-15) */}
        <div className="space-y-1">
          <div className="text-[10px] text-muted-foreground mb-1 text-center">脚跟</div>
          <div className="flex justify-center gap-1">
            {pressureSensors.slice(10, 13).map((pressure, i) => (
              <div
                key={i + 10}
                className={`${cellSize} rounded flex flex-col items-center justify-center font-mono transition-all duration-200 shadow-sm`}
                style={{
                  backgroundColor: getPressureColor(pressure),
                  color: pressure > 2000 ? '#fff' : '#000'
                }}
                title={`传感器 ${i + 10}\n压力: ${pressure.toFixed(0)}\n等级: ${getPressureLevel(pressure)}`}
              >
                <div className={compact ? "text-[8px]" : "text-[9px]"}>S{i + 10}</div>
                <div className={compact ? "text-[10px] font-bold" : "text-xs font-bold"}>{pressure.toFixed(0)}</div>
              </div>
            ))}
            <div className={`${cellSize} invisible`}></div> {/* 占位 */}
          </div>
          <div className="flex justify-center gap-1">
            {pressureSensors.slice(13, 16).map((pressure, i) => (
              <div
                key={i + 13}
                className={`${cellSize} rounded flex flex-col items-center justify-center font-mono transition-all duration-200 shadow-sm`}
                style={{
                  backgroundColor: getPressureColor(pressure),
                  color: pressure > 2000 ? '#fff' : '#000'
                }}
                title={`传感器 ${i + 13}\n压力: ${pressure.toFixed(0)}\n等级: ${getPressureLevel(pressure)}`}
              >
                <div className={compact ? "text-[8px]" : "text-[9px]"}>S{i + 13}</div>
                <div className={compact ? "text-[10px] font-bold" : "text-xs font-bold"}>{pressure.toFixed(0)}</div>
              </div>
            ))}
            <div className={`${cellSize} invisible`}></div> {/* 占位 */}
          </div>
        </div>
      </div>

      {/* 压力统计 */}
      <div className="grid grid-cols-3 gap-2 text-xs">
        <div className="bg-blue-50 rounded p-2">
          <div className="text-muted-foreground">前掌</div>
          <div className="font-mono font-bold">{pressureStats.footPressure.toFixed(0)}</div>
        </div>
        <div className="bg-yellow-50 rounded p-2">
          <div className="text-muted-foreground">中足</div>
          <div className="font-mono font-bold">{pressureStats.midPressure.toFixed(0)}</div>
        </div>
        <div className="bg-red-50 rounded p-2">
          <div className="text-muted-foreground">脚跟</div>
          <div className="font-mono font-bold">{pressureStats.heelPressure.toFixed(0)}</div>
        </div>
      </div>

      {/* 颜色图例 */}
      {!compact && (
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs">
            <span className="text-muted-foreground">压力:</span>
            <div className="flex items-center gap-1 flex-1">
              <div className="h-4 flex-1 rounded" style={{ background: 'linear-gradient(to right, #e5e7eb 0%, #e5e7eb 5%, #1e3a8a 5%, #3b82f6 20%, #eab308 50%, #dc2626 100%)' }}></div>
            </div>
          </div>
          <div className="flex justify-between text-[9px] font-mono text-muted-foreground px-1">
            <span>&lt;200<br/>灰色</span>
            <span>200<br/>深蓝</span>
            <span>800<br/>亮蓝</span>
            <span>2000<br/>黄色</span>
            <span>4000<br/>红色</span>
          </div>
        </div>
      )}
    </div>
  )
}
