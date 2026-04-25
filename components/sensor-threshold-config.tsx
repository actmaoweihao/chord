"use client"

import { useState, useEffect, useMemo, useRef } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { useDevice } from "@/contexts/DeviceContext"
import { SENSOR_LAYOUT } from "@/config/ble"
import type { SensorData, DualThresholdConfig } from "@/types/sensor"

interface SensorThresholdConfigProps {
  config: DualThresholdConfig
  onChange: (config: DualThresholdConfig) => void
  className?: string
}

// 压力数据分析函数（🔥 使用统一的 SENSOR_LAYOUT 配置）
function analyzePressure(sensorData: SensorData | null) {
  if (!sensorData || sensorData.pressureSensors.length !== SENSOR_LAYOUT.TOTAL_SENSORS) {
    return { footPressure: 0, heelPressure: 0, totalPressure: 0 }
  }

  const pressureSensors = sensorData.pressureSensors
  const isLeftFoot = sensorData.metadata.isLeftFoot as boolean

  // 🔥 根据左右脚选择对应的传感器布局（与 SensorProcessor 保持一致）
  const layout = isLeftFoot ? SENSOR_LAYOUT.LEFT_FOOT : SENSOR_LAYOUT.RIGHT_FOOT

  // 前掌压力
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

  return { footPressure, heelPressure, totalPressure }
}

// 单脚传感器显示组件
function FootSensorDisplay({ 
  sensorData, 
  footType,
  thresholds,
  onTrigger
}: { 
  sensorData: SensorData | null
  footType: 'left' | 'right'
  thresholds: {
    tapLowThreshold: number
    tapHighThreshold: number
    stompLowThreshold: number
    stompHighThreshold: number
    stepLowThreshold: number
    stepHighThreshold: number
  }
  onTrigger: (type: 'tap' | 'stomp' | 'step') => void
}) {
  const [tapFlash, setTapFlash] = useState(false)
  const [stompFlash, setStompFlash] = useState(false)
  const [stepFlash, setStepFlash] = useState(false)
  // ✅ 使用 useRef 避免无限循环（ref 变化不会触发重新渲染）
  const wasBelow = useRef({ tap: false, stomp: false, step: false })

  const pressure = useMemo(() => analyzePressure(sensorData), [sensorData])

  // 双阈值检测逻辑
  useEffect(() => {
    if (!sensorData) return

    const { footPressure, heelPressure, totalPressure } = pressure

    // 点脚检测（前掌）
    if (footPressure < thresholds.tapLowThreshold) {
      wasBelow.current.tap = true
    } else if (wasBelow.current.tap && footPressure > thresholds.tapHighThreshold) {
      setTapFlash(true)
      onTrigger('tap')
      wasBelow.current.tap = false
      setTimeout(() => setTapFlash(false), 300)
    }

    // 跺脚检测（脚跟）
    if (heelPressure < thresholds.stompLowThreshold) {
      wasBelow.current.stomp = true
    } else if (wasBelow.current.stomp && heelPressure > thresholds.stompHighThreshold) {
      setStompFlash(true)
      onTrigger('stomp')
      wasBelow.current.stomp = false
      setTimeout(() => setStompFlash(false), 300)
    }

    // 踏脚检测（全掌）
    if (totalPressure < thresholds.stepLowThreshold) {
      wasBelow.current.step = true
    } else if (wasBelow.current.step && totalPressure > thresholds.stepHighThreshold) {
      setStepFlash(true)
      onTrigger('step')
      wasBelow.current.step = false
      setTimeout(() => setStepFlash(false), 300)
    }
  }, [pressure, thresholds, onTrigger, sensorData])  // ✅ 移除 wasBelow 依赖

  return (
    <div className="space-y-2">
      {/* 标题 */}
      <div className="flex items-center justify-between mb-2">
        <Badge variant={sensorData ? "default" : "secondary"} className="text-xs">
          {footType === 'left' ? '👟 左脚' : '👟 右脚'}
        </Badge>
        {!sensorData && (
          <span className="text-xs text-muted-foreground">未连接</span>
        )}
      </div>

      {/* 压力数据展示 - 使用固定高度避免抖动 */}
      <div className="grid grid-cols-3 gap-2">
        {/* 前掌压力 */}
        <div className={`relative p-2 rounded border transition-all duration-300 min-h-[68px] ${
          tapFlash ? 'bg-green-500/30 border-green-500 scale-105' : 'bg-muted/20 border-border'
        }`}>
          <div className="text-[10px] text-muted-foreground mb-0.5">前掌</div>
          <div className="text-base font-bold font-mono">
            {pressure.footPressure.toFixed(0)}
          </div>
          {/* 🔥 使用绝对定位避免布局抖动 */}
          {tapFlash && (
            <div className="absolute bottom-1 left-2 text-[10px] text-green-400 font-semibold">
              ✓ 点脚
            </div>
          )}
        </div>

        {/* 脚跟压力 */}
        <div className={`relative p-2 rounded border transition-all duration-300 min-h-[68px] ${
          stompFlash ? 'bg-orange-500/30 border-orange-500 scale-105' : 'bg-muted/20 border-border'
        }`}>
          <div className="text-[10px] text-muted-foreground mb-0.5">脚跟</div>
          <div className="text-base font-bold font-mono">
            {pressure.heelPressure.toFixed(0)}
          </div>
          {/* 🔥 使用绝对定位避免布局抖动 */}
          {stompFlash && (
            <div className="absolute bottom-1 left-2 text-[10px] text-orange-400 font-semibold">
              ✓ 跺脚
            </div>
          )}
        </div>

        {/* 全掌压力 */}
        <div className={`relative p-2 rounded border transition-all duration-300 min-h-[68px] ${
          stepFlash ? 'bg-blue-500/30 border-blue-500 scale-105' : 'bg-muted/20 border-border'
        }`}>
          <div className="text-[10px] text-muted-foreground mb-0.5">全掌</div>
          <div className="text-base font-bold font-mono">
            {pressure.totalPressure.toFixed(0)}
          </div>
          {/* 🔥 使用绝对定位避免布局抖动 */}
          {stepFlash && (
            <div className="absolute bottom-1 left-2 text-[10px] text-blue-400 font-semibold">
              ✓ 踏脚
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

export function SensorThresholdConfig({ config, onChange, className = '' }: SensorThresholdConfigProps) {
  const { connectedDevices, sensorDataMap } = useDevice()

  // 获取左右脚的传感器数据
  const leftFootData = useMemo(() => {
    const leftDevice = connectedDevices.find(device => {
      const data = sensorDataMap.get(device.id)
      return data?.metadata.isLeftFoot === true
    })
    return leftDevice ? sensorDataMap.get(leftDevice.id) || null : null
  }, [connectedDevices, sensorDataMap])

  const rightFootData = useMemo(() => {
    const rightDevice = connectedDevices.find(device => {
      const data = sensorDataMap.get(device.id)
      return data?.metadata.isLeftFoot === false
    })
    return rightDevice ? sensorDataMap.get(rightDevice.id) || null : null
  }, [connectedDevices, sensorDataMap])

  const handleTrigger = (foot: 'left' | 'right', type: 'tap' | 'stomp' | 'step') => {
    console.log(`🎯 ${foot === 'left' ? '左脚' : '右脚'} ${type === 'tap' ? '点脚' : type === 'stomp' ? '跺脚' : '踏脚'} 触发`)
  }

  return (
    <Card className={className}>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">传感器阈值配置</CardTitle>
        <p className="text-xs text-muted-foreground mt-1">
          动作判定规则：先低于"低阈值"，再高于"高阈值"时触发
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* 实时传感器数据显示 */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pb-3 border-b">
          <FootSensorDisplay 
            sensorData={leftFootData} 
            footType="left"
            thresholds={config.left}
            onTrigger={(type) => handleTrigger('left', type)}
          />
          <FootSensorDisplay 
            sensorData={rightFootData} 
            footType="right"
            thresholds={config.right}
            onTrigger={(type) => handleTrigger('right', type)}
          />
        </div>

        {/* 阈值配置区域 - 左右脚并排 */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* 左脚配置 */}
          <div className="space-y-3">
            <h4 className="text-sm font-semibold flex items-center gap-2">
              <Badge variant="outline" className="text-xs">左脚</Badge>
            </h4>
            
            {/* 点脚阈值 */}
            <div className="space-y-1.5">
              <Label className="text-xs flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-green-500"></span>
                点脚（前掌）
              </Label>
              <div className="grid grid-cols-2 gap-2">
                <Input
                  type="number"
                  placeholder="低"
                  value={config.left.tapLowThreshold}
                  onChange={(e) => onChange({ 
                    ...config, 
                    left: { ...config.left, tapLowThreshold: Number(e.target.value) }
                  })}
                  className="h-8 text-xs"
                />
                <Input
                  type="number"
                  placeholder="高"
                  value={config.left.tapHighThreshold}
                  onChange={(e) => onChange({ 
                    ...config, 
                    left: { ...config.left, tapHighThreshold: Number(e.target.value) }
                  })}
                  className="h-8 text-xs"
                />
              </div>
            </div>

            {/* 跺脚阈值 */}
            <div className="space-y-1.5">
              <Label className="text-xs flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-orange-500"></span>
                跺脚（脚跟）
              </Label>
              <div className="grid grid-cols-2 gap-2">
                <Input
                  type="number"
                  placeholder="低"
                  value={config.left.stompLowThreshold}
                  onChange={(e) => onChange({ 
                    ...config, 
                    left: { ...config.left, stompLowThreshold: Number(e.target.value) }
                  })}
                  className="h-8 text-xs"
                />
                <Input
                  type="number"
                  placeholder="高"
                  value={config.left.stompHighThreshold}
                  onChange={(e) => onChange({ 
                    ...config, 
                    left: { ...config.left, stompHighThreshold: Number(e.target.value) }
                  })}
                  className="h-8 text-xs"
                />
              </div>
            </div>

            {/* 踏脚阈值 */}
            <div className="space-y-1.5">
              <Label className="text-xs flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-blue-500"></span>
                踏脚（全掌）
              </Label>
              <div className="grid grid-cols-2 gap-2">
                <Input
                  type="number"
                  placeholder="低"
                  value={config.left.stepLowThreshold}
                  onChange={(e) => onChange({ 
                    ...config, 
                    left: { ...config.left, stepLowThreshold: Number(e.target.value) }
                  })}
                  className="h-8 text-xs"
                />
                <Input
                  type="number"
                  placeholder="高"
                  value={config.left.stepHighThreshold}
                  onChange={(e) => onChange({ 
                    ...config, 
                    left: { ...config.left, stepHighThreshold: Number(e.target.value) }
                  })}
                  className="h-8 text-xs"
                />
              </div>
            </div>
          </div>

          {/* 右脚配置 */}
          <div className="space-y-3">
            <h4 className="text-sm font-semibold flex items-center gap-2">
              <Badge variant="outline" className="text-xs">右脚</Badge>
            </h4>
            
            {/* 点脚阈值 */}
            <div className="space-y-1.5">
              <Label className="text-xs flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-green-500"></span>
                点脚（前掌）
              </Label>
              <div className="grid grid-cols-2 gap-2">
                <Input
                  type="number"
                  placeholder="低"
                  value={config.right.tapLowThreshold}
                  onChange={(e) => onChange({ 
                    ...config, 
                    right: { ...config.right, tapLowThreshold: Number(e.target.value) }
                  })}
                  className="h-8 text-xs"
                />
                <Input
                  type="number"
                  placeholder="高"
                  value={config.right.tapHighThreshold}
                  onChange={(e) => onChange({ 
                    ...config, 
                    right: { ...config.right, tapHighThreshold: Number(e.target.value) }
                  })}
                  className="h-8 text-xs"
                />
              </div>
            </div>

            {/* 跺脚阈值 */}
            <div className="space-y-1.5">
              <Label className="text-xs flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-orange-500"></span>
                跺脚（脚跟）
              </Label>
              <div className="grid grid-cols-2 gap-2">
                <Input
                  type="number"
                  placeholder="低"
                  value={config.right.stompLowThreshold}
                  onChange={(e) => onChange({ 
                    ...config, 
                    right: { ...config.right, stompLowThreshold: Number(e.target.value) }
                  })}
                  className="h-8 text-xs"
                />
                <Input
                  type="number"
                  placeholder="高"
                  value={config.right.stompHighThreshold}
                  onChange={(e) => onChange({ 
                    ...config, 
                    right: { ...config.right, stompHighThreshold: Number(e.target.value) }
                  })}
                  className="h-8 text-xs"
                />
              </div>
            </div>

            {/* 踏脚阈值 */}
            <div className="space-y-1.5">
              <Label className="text-xs flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-blue-500"></span>
                踏脚（全掌）
              </Label>
              <div className="grid grid-cols-2 gap-2">
                <Input
                  type="number"
                  placeholder="低"
                  value={config.right.stepLowThreshold}
                  onChange={(e) => onChange({ 
                    ...config, 
                    right: { ...config.right, stepLowThreshold: Number(e.target.value) }
                  })}
                  className="h-8 text-xs"
                />
                <Input
                  type="number"
                  placeholder="高"
                  value={config.right.stepHighThreshold}
                  onChange={(e) => onChange({ 
                    ...config, 
                    right: { ...config.right, stepHighThreshold: Number(e.target.value) }
                  })}
                  className="h-8 text-xs"
                />
              </div>
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  )
}
