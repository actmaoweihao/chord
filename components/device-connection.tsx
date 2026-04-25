/**
 * DeviceConnection - 智能鞋垫设备连接UI组件
 *
 * 功能:
 * - 设备扫描和连接
 * - 设备列表展示
 * - 连接状态指示
 * - 传感器数据可视化(调试用)
 * - 错误提示
 */

"use client"

import { useState } from "react"
import { useDevice } from "@/contexts/DeviceContext"
import { FootHeatmap } from "@/components/foot-heatmap"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Progress } from "@/components/ui/progress"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import {
  Bluetooth,
  BluetoothConnected,
  BluetoothOff,
  ChevronDown,
  ChevronUp,
  AlertCircle,
  Loader2,
  X
} from "lucide-react"
import { cn } from "@/lib/utils"

export interface DeviceConnectionProps {
  /** 紧凑模式(用于嵌入设置页) */
  compact?: boolean
  /** 显示传感器可视化 */
  showVisualizer?: boolean
  /** 设备连接成功回调 */
  onDeviceConnected?: (deviceId: string) => void
  /** 自定义类名 */
  className?: string
}

export function DeviceConnection({
  compact = false,
  showVisualizer = true,
  onDeviceConnected,
  className
}: DeviceConnectionProps) {
  const {
    devices,
    connectedDevices,
    isSupported,
    sensorData,
    sensorDataMap,
    requestDevice,
    connectDevice,
    disconnectDevice,
  } = useDevice()

  const [isScanning, setIsScanning] = useState(false)
  const [visualizerOpen, setVisualizerOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [, forceUpdate] = useState(0)

  /**
   * 扫描设备
   */
  const handleScanDevice = async () => {
    setError(null)
    setIsScanning(true)

    try {
      await requestDevice()
      // 连接成功后调用回调
      if (onDeviceConnected && connectedDevices.length > 0) {
        onDeviceConnected(connectedDevices[0].id)
      }
    } catch (err) {
      setError((err as Error).message || '扫描设备失败')
      console.error('扫描设备失败:', err)
    } finally {
      setIsScanning(false)
    }
  }

  /**
   * 连接设备
   */
  const handleConnect = async (deviceId: string) => {
    setError(null)
    try {
      await connectDevice(deviceId)
      if (onDeviceConnected) {
        onDeviceConnected(deviceId)
      }
    } catch (err) {
      setError((err as Error).message || '连接失败')
      console.error('连接设备失败:', err)
    }
  }

  /**
   * 断开设备
   */
  const handleDisconnect = async (deviceId: string) => {
    setError(null)
    try {
      await disconnectDevice(deviceId)
    } catch (err) {
      setError((err as Error).message || '断开连接失败')
      console.error('断开设备失败:', err)
    }
  }

  // 浏览器不支持Web Bluetooth API
  if (!isSupported) {
    return (
      <Alert variant="destructive" className={className}>
        <AlertCircle className="h-4 w-4" />
        <AlertDescription>
          <p className="font-semibold mb-2">您的浏览器不支持Web Bluetooth API</p>
          <p className="text-sm">请使用以下浏览器:</p>
          <ul className="text-sm mt-1 ml-4 list-disc">
            <li>Chrome 56+ (桌面版)</li>
            <li>Edge 79+</li>
            <li>Opera 43+</li>
          </ul>
          <p className="text-sm mt-2">确保网站运行在 HTTPS 或 localhost 环境</p>
        </AlertDescription>
      </Alert>
    )
  }

  // 紧凑模式(用于嵌入设置页)
  if (compact) {
    return (
      <div className={cn("space-y-3", className)}>
        {/* 扫描按钮 */}
        <Button
          onClick={handleScanDevice}
          disabled={isScanning}
          className="w-full"
          variant="outline"
        >
          {isScanning ? (
            <>
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              正在扫描设备...
            </>
          ) : (
            <>
              <Bluetooth className="h-4 w-4 mr-2" />
              扫描智能鞋垫
            </>
          )}
        </Button>

        {/* 已连接设备 */}
        {connectedDevices.length > 0 && (
          <div className="space-y-2">
            {connectedDevices.map(device => (
              <div
                key={device.id}
                className="flex items-center justify-between p-3 bg-primary/10 rounded-lg border border-primary/20"
              >
                <div className="flex items-center gap-2">
                  <BluetoothConnected className="h-4 w-4 text-primary" />
                  <div>
                    <p className="font-medium text-sm">{device.name}</p>
                    <Badge variant="outline" className="text-xs">
                      {device.type === 'left' ? '左脚' : '右脚'}
                    </Badge>
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => handleDisconnect(device.id)}
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
            ))}
          </div>
        )}

        {/* 传感器可视化(紧凑模式) - 左右脚同时显示 */}
        {showVisualizer && connectedDevices.length > 0 && (
          <Collapsible open={visualizerOpen} onOpenChange={setVisualizerOpen}>
            <Card className="border-primary/20">
              <CollapsibleTrigger className="w-full">
                <CardHeader className="cursor-pointer hover:bg-muted/50 transition-colors py-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-sm font-medium">
                      <span>实时传感器数据</span>
                      <Badge variant="secondary" className="text-xs">调试</Badge>
                      <Badge variant="outline" className="text-xs">
                        {connectedDevices.length} 个设备
                      </Badge>
                    </div>
                    {visualizerOpen ? (
                      <ChevronUp className="h-4 w-4" />
                    ) : (
                      <ChevronDown className="h-4 w-4" />
                    )}
                  </div>
                </CardHeader>
              </CollapsibleTrigger>

              <CollapsibleContent>
                <CardContent className="space-y-4 pt-0 pb-3">
                  {/* 左右脚热力图 */}
                  {connectedDevices.length > 0 ? (
                    <div className={connectedDevices.length === 2 ? "grid grid-cols-2 gap-3" : "space-y-3"}>
                      {/* 固定顺序：左脚在左边，右脚在右边 */}
                      {connectedDevices
                        .sort((a, b) => {
                          // 左脚排在前面，右脚排在后面
                          if (a.type === 'left' && b.type === 'right') return -1
                          if (a.type === 'right' && b.type === 'left') return 1
                          return 0
                        })
                        .map(device => {
                          const deviceSensorData = sensorDataMap.get(device.id)

                          return (
                            <div key={device.id} className="space-y-3">
                              {/* 脚型热力图 */}
                              <FootHeatmap
                                sensorData={deviceSensorData || null}
                                footType={device.type}
                                compact={true}
                              />

                            </div>
                          )
                        })}
                    </div>
                  ) : (
                    <div className="text-center text-sm text-muted-foreground py-4">
                      请先连接设备
                    </div>
                  )}
                </CardContent>
              </CollapsibleContent>
            </Card>
          </Collapsible>
        )}

        {/* 错误提示 */}
        {error && (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
      </div>
    )
  }

  // 完整模式
  return (
    <div className={cn("space-y-4", className)}>
      {/* 主控制卡片 */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Bluetooth className="h-5 w-5" />
            设备连接
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* 扫描按钮 */}
          <Button
            onClick={handleScanDevice}
            disabled={isScanning}
            className="w-full"
            size="lg"
          >
            {isScanning ? (
              <>
                <Loader2 className="h-5 w-5 mr-2 animate-spin" />
                正在扫描设备...
              </>
            ) : (
              <>
                <Bluetooth className="h-5 w-5 mr-2" />
                扫描智能鞋垫
              </>
            )}
          </Button>

          {/* 连接状态 */}
          <div className="flex items-center justify-between p-3 bg-muted rounded-lg">
            <span className="text-sm font-medium">连接状态</span>
            <Badge variant={connectedDevices.length > 0 ? "default" : "secondary"}>
              {connectedDevices.length > 0
                ? `已连接 ${connectedDevices.length} 个设备`
                : "未连接"}
            </Badge>
          </div>

          {/* 设备列表 */}
          {devices.length > 0 && (
            <div className="space-y-2">
              <p className="text-sm font-medium text-muted-foreground">设备列表</p>
              {devices.map(device => (
                <Card key={device.id} className="p-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      {device.connected ? (
                        <BluetoothConnected className="h-5 w-5 text-primary" />
                      ) : (
                        <BluetoothOff className="h-5 w-5 text-muted-foreground" />
                      )}
                      <div>
                        <p className="font-medium">{device.name}</p>
                        <div className="flex gap-2 mt-1">
                          <Badge variant="outline" className="text-xs">
                            {device.type === 'left' ? '左脚' : '右脚'}
                          </Badge>
                          <Badge
                            variant={device.connected ? "default" : "secondary"}
                            className="text-xs"
                          >
                            {device.connected ? '已连接' : '已配对'}
                          </Badge>
                        </div>
                      </div>
                    </div>

                    <div>
                      {device.connected ? (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleDisconnect(device.id)}
                        >
                          断开
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          onClick={() => handleConnect(device.id)}
                        >
                          连接
                        </Button>
                      )}
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          )}

          {/* 错误提示 */}
          {error && (
            <Alert variant="destructive">
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>

      {/* 传感器可视化(调试面板) */}
      {showVisualizer && connectedDevices.length > 0 && (
        <Collapsible open={visualizerOpen} onOpenChange={setVisualizerOpen}>
          <Card>
            <CollapsibleTrigger className="w-full">
              <CardHeader className="cursor-pointer hover:bg-muted/50 transition-colors">
                <div className="flex items-center justify-between">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <span>传感器数据可视化</span>
                    <Badge variant="secondary" className="text-xs">调试模式</Badge>
                  </CardTitle>
                  {visualizerOpen ? (
                    <ChevronUp className="h-5 w-5" />
                  ) : (
                    <ChevronDown className="h-5 w-5" />
                  )}
                </div>
              </CardHeader>
            </CollapsibleTrigger>

            <CollapsibleContent>
              <CardContent className="space-y-6 pt-0">
                {/* 16路压力传感器 */}
                <div>
                  <h3 className="text-sm font-semibold mb-3 flex items-center gap-2">
                    压力传感器 (16路)
                    {sensorData && (
                      <Badge variant="outline" className="text-xs">
                        {sensorData.metadata.isLeftFoot ? '左脚' : '右脚'}
                      </Badge>
                    )}
                  </h3>
                  <div className="grid grid-cols-4 gap-2">
                    {sensorData?.pressureSensors.map((pressure, index) => {
                      const normalized = Math.min(pressure / 1000, 1) // 假设最大值1000
                      const percentage = normalized * 100

                      return (
                        <div key={index} className="space-y-1">
                          <div className="flex justify-between items-center text-xs">
                            <span className="text-muted-foreground">S{index}</span>
                            <span className="font-mono">{pressure.toFixed(0)}</span>
                          </div>
                          <Progress value={percentage} className="h-2" />
                        </div>
                      )
                    }) || Array.from({ length: 16 }).map((_, i) => (
                      <div key={i} className="space-y-1">
                        <div className="flex justify-between items-center text-xs">
                          <span className="text-muted-foreground">S{i}</span>
                          <span className="font-mono text-muted-foreground">--</span>
                        </div>
                        <Progress value={0} className="h-2" />
                      </div>
                    ))}
                  </div>

                  {/* 传感器布局图 */}
                  <div className="mt-4 p-3 bg-muted/30 rounded-lg">
                    <p className="text-xs text-muted-foreground mb-2">传感器布局:</p>
                    <pre className="text-xs font-mono text-muted-foreground whitespace-pre">
{`前脚掌 (0-7):     中足 (8-9):      脚跟 (10-15):
┌─────────────┐   ┌─────────────┐   ┌─────────────┐
│  0  1  2  3 │   │     8    9  │   │ 10 11 12    │
│  4  5  6  7 │   │             │   │ 13 14 15    │
└─────────────┘   └─────────────┘   └─────────────┘`}
                    </pre>
                  </div>
                </div>

                {/* IMU数据 */}
                <div>
                  <h3 className="text-sm font-semibold mb-3">IMU数据 (加速度 + 陀螺仪)</h3>
                  <div className="grid grid-cols-2 gap-3">
                    {/* 加速度 */}
                    <div className="space-y-2">
                      <p className="text-xs text-muted-foreground font-medium">加速度计</p>
                      {['X', 'Y', 'Z'].map((axis, index) => {
                        const value = sensorData?.imuData
                          ? [sensorData.imuData.accelerometerX, sensorData.imuData.accelerometerY, sensorData.imuData.accelerometerZ][index]
                          : 0
                        return (
                          <div key={axis} className="flex items-center gap-2">
                            <span className="text-xs w-4">{axis}:</span>
                            <div className="flex-1 text-xs font-mono">
                              {value !== undefined ? value.toFixed(2) : '--'}
                            </div>
                          </div>
                        )
                      })}
                    </div>

                    {/* 陀螺仪 */}
                    <div className="space-y-2">
                      <p className="text-xs text-muted-foreground font-medium">陀螺仪</p>
                      {['X', 'Y', 'Z'].map((axis, index) => {
                        const value = sensorData?.imuData
                          ? [sensorData.imuData.gyroscopeX, sensorData.imuData.gyroscopeY, sensorData.imuData.gyroscopeZ][index]
                          : 0
                        return (
                          <div key={axis} className="flex items-center gap-2">
                            <span className="text-xs w-4">{axis}:</span>
                            <div className="flex-1 text-xs font-mono">
                              {value !== undefined ? value.toFixed(2) : '--'}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                </div>

                {/* 数据包信息 */}
                {sensorData && (
                  <div className="text-xs text-muted-foreground space-y-1 p-3 bg-muted/20 rounded">
                    <p>最后更新: {sensorData.timestamp.toLocaleTimeString()}</p>
                    <p>设备ID: {sensorData.deviceId.substring(0, 16)}...</p>
                    <p>信号质量: {(sensorData.qualityScore * 100).toFixed(0)}%</p>
                  </div>
                )}
              </CardContent>
            </CollapsibleContent>
          </Card>
        </Collapsible>
      )}
    </div>
  )
}
