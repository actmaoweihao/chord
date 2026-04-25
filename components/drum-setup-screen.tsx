/**
 * 架子鼓游戏设置界面
 * 用于配置输入模式、动作映射和压力阈值
 */

'use client'

import React, { useState, useEffect } from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { InsoleActionSelector } from '@/components/ui/insole-action-selector'
import { DeviceConnection } from '@/components/device-connection'
import { useDevice } from '@/contexts/DeviceContext'
import type { DualThresholdConfig } from '@/types/sensor'
import {
  DEFAULT_DRUM_SETTINGS,
  DRUM_PRESETS,
  type DrumSettings,
  type DrumInputMode,
  type DrumActionMapping,
} from '@/types/drum-settings'
import {
  validateDrumActionMapping,
  getActionMappingDescription,
  loadDrumActionMapping,
  saveDrumActionMapping,
} from '@/lib/drum/drum-input-mapper'
import { loadGameSettings } from '@/lib/settingsStorage'
import { AlertCircle, Keyboard, ArrowLeft, Play, Bluetooth } from 'lucide-react'
import { cn } from '@/lib/utils'

interface DrumSetupScreenProps {
  onStartGame: (settings: DrumSettings) => void
  onBack: () => void
}

export function DrumSetupScreen({ onStartGame, onBack }: DrumSetupScreenProps) {
  // 设备状态
  const { isSupported, connectedDevices, isReconnecting, setDualThresholdConfig: applyDualThresholdConfig } = useDevice()

  // 设置状态
  const [inputMode, setInputMode] = useState<DrumInputMode>('keyboard')
  const [actionMapping, setActionMapping] = useState<DrumActionMapping>(
    DEFAULT_DRUM_SETTINGS.actionMapping
  )
  // 🔥 使用双阈值配置（与演奏模式保持一致）
  const [dualThresholdConfig, setDualThresholdConfig] = useState<DualThresholdConfig>({
    left: {
      tapLowThreshold: 100,
      tapHighThreshold: 500,
      stompLowThreshold: 100,
      stompHighThreshold: 500,
      stepLowThreshold: 100,
      stepHighThreshold: 500,
    },
    right: {
      tapLowThreshold: 100,
      tapHighThreshold: 500,
      stompLowThreshold: 100,
      stompHighThreshold: 500,
      stepLowThreshold: 100,
      stepHighThreshold: 500,
    },
  })

  // UI状态
  const [validationErrors, setValidationErrors] = useState<string[]>([])

  // 🔥 加载保存的配置（持久化）- 与演奏模式共享双阈值配置
  useEffect(() => {
    try {
      // 加载动作映射（架子鼓专用）
      const savedMapping = loadDrumActionMapping()
      if (savedMapping) {
        setActionMapping(savedMapping)
        console.log('✅ 已加载保存的动作映射')
      }

      // 🔥 从演奏模式加载双阈值配置（共享配置）
      const savedSettings = loadGameSettings()
      if (savedSettings) {
        if (savedSettings.inputMode) setInputMode(savedSettings.inputMode)
        if (savedSettings.dualThresholdConfig) {
          setDualThresholdConfig(savedSettings.dualThresholdConfig)
          console.log('✅ 已加载演奏模式的双阈值配置')
        }
      }

      // 🔥 加载架子鼓专用设置（如果有）
      const drumSettingsStr = localStorage.getItem('drum_game_settings')
      if (drumSettingsStr) {
        const drumSettings = JSON.parse(drumSettingsStr)
        if (drumSettings.inputMode) setInputMode(drumSettings.inputMode)
        console.log('✅ 已加载架子鼓专用设置')
      }
    } catch (error) {
      console.error('❌ 加载保存的设置失败:', error)
    }
  }, [])

  // 验证配置
  useEffect(() => {
    const validation = validateDrumActionMapping(actionMapping)
    setValidationErrors(validation.errors)
  }, [actionMapping])

  // 应用预设配置
  const applyPreset = (presetKey: keyof typeof DRUM_PRESETS) => {
    const preset = DRUM_PRESETS[presetKey]
    setActionMapping(preset.mapping)
  }

  // 开始游戏
  const handleStartGame = () => {
    // 验证配置
    const validation = validateDrumActionMapping(actionMapping)
    if (!validation.isValid) {
      alert(`配置无效:\n${validation.errors.join('\n')}`)
      return
    }

    // 鞋垫模式需要检查设备连接
    if (inputMode === 'insole') {
      if (!isSupported) {
        alert('您的浏览器不支持Web Bluetooth API，请使用Chrome/Edge/Opera浏览器')
        return
      }
      if (connectedDevices.length === 0) {
        alert('请先连接智能鞋垫设备')
        return
      }

      // 🔥 应用双阈值配置（与演奏模式保持一致）
      applyDualThresholdConfig(dualThresholdConfig)
      console.log('🎯 已应用双阈值配置（与演奏模式一致）')
    }

    // 🔥 保存架子鼓专用配置到localStorage
    try {
      saveDrumActionMapping(actionMapping)
      localStorage.setItem('drum_game_settings', JSON.stringify({
        inputMode,
      }))
      console.log('✅ 架子鼓设置已保存')
    } catch (error) {
      console.error('❌ 保存设置失败:', error)
    }

    // 构建设置对象
    const settings: DrumSettings = {
      inputMode,
      actionMapping,
      pressureThresholds: undefined, // 不再使用单阈值
    }

    onStartGame(settings)
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-blue-900 to-slate-900 p-6">
      <div className="max-w-4xl mx-auto space-y-6">
        {/* 标题栏 */}
        <div className="flex items-center justify-between">
          <Button variant="ghost" size="sm" onClick={onBack} className="text-white">
            <ArrowLeft className="w-4 h-4 mr-2" />
            返回
          </Button>
          <h1 className="text-3xl font-bold text-white">游戏设置</h1>
          <div className="w-20" /> {/* 占位保持居中 */}
        </div>

        {/* 输入模式选择 */}
        <Card>
          <CardHeader>
            <CardTitle>选择输入模式</CardTitle>
            <CardDescription>选择使用键盘或智能鞋垫进行游戏</CardDescription>
          </CardHeader>
          <CardContent>
            <RadioGroup value={inputMode} onValueChange={(v) => setInputMode(v as DrumInputMode)}>
              <div className="flex items-center space-x-2 p-4 border rounded-lg cursor-pointer hover:bg-accent/50">
                <RadioGroupItem value="keyboard" id="keyboard" />
                <Label htmlFor="keyboard" className="flex items-center gap-2 cursor-pointer flex-1">
                  <Keyboard className="w-5 h-5" />
                  <div>
                    <div className="font-medium">键盘模式</div>
                    <div className="text-sm text-muted-foreground">使用K和S键演奏（推荐初学者）</div>
                  </div>
                </Label>
              </div>
              <div className="flex items-center space-x-2 p-4 border rounded-lg cursor-pointer hover:bg-accent/50">
                <RadioGroupItem value="insole" id="insole" />
                <Label htmlFor="insole" className="flex items-center gap-2 cursor-pointer flex-1">
                  <Bluetooth className="w-5 h-5" />
                  <div>
                    <div className="font-medium">智能鞋垫模式</div>
                    <div className="text-sm text-muted-foreground">使用脚部动作演奏（需要连接设备）</div>
                  </div>
                </Label>
              </div>
            </RadioGroup>
          </CardContent>
        </Card>

        {/* 鞋垫模式：设备连接与传感器可视化 */}
        {inputMode === 'insole' && (
          <Card>
            <CardHeader>
              <CardTitle>设备连接与传感器</CardTitle>
              <CardDescription>连接智能鞋垫并查看实时压力分布</CardDescription>
            </CardHeader>
            <CardContent>
              {/* 🔥 重连状态提示 */}
              {isReconnecting && (
                <Alert className="mb-4">
                  <AlertCircle className="h-4 w-4" />
                  <AlertTitle>正在恢复连接</AlertTitle>
                  <AlertDescription>
                    正在尝试重新连接之前配对的设备...
                  </AlertDescription>
                </Alert>
              )}

              {/* 🔥 已连接设备提示 */}
              {!isReconnecting && connectedDevices.length > 0 && (
                <Alert className="mb-4 border-green-500 bg-green-50 dark:bg-green-950">
                  <AlertCircle className="h-4 w-4 text-green-600" />
                  <AlertTitle className="text-green-800 dark:text-green-200">设备已连接</AlertTitle>
                  <AlertDescription className="text-green-700 dark:text-green-300">
                    已成功连接 {connectedDevices.length} 个设备
                  </AlertDescription>
                </Alert>
              )}

              <DeviceConnection
                compact={true}
                showVisualizer={true}
              />
            </CardContent>
          </Card>
        )}

        {/* 动作映射配置 */}
        {inputMode === 'insole' && (
          <>
            {/* 预设配置 */}
            <Card>
              <CardHeader>
                <CardTitle>快速预设</CardTitle>
                <CardDescription>选择一个预设配置快速开始</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-3 gap-4">
                  {Object.entries(DRUM_PRESETS).map(([key, preset]) => (
                    <Button
                      key={key}
                      variant="outline"
                      onClick={() => applyPreset(key as keyof typeof DRUM_PRESETS)}
                      className="h-auto flex-col items-start p-4"
                    >
                      <div className="font-medium">{preset.name}</div>
                      <div className="text-xs text-muted-foreground text-left mt-1">
                        {preset.description}
                      </div>
                    </Button>
                  ))}
                </div>
              </CardContent>
            </Card>

            {/* K键动作绑定 */}
            <Card>
              <CardHeader>
                <CardTitle>K键动作绑定</CardTitle>
                <CardDescription>选择哪些鞋垫动作会触发K键（底鼓）</CardDescription>
              </CardHeader>
              <CardContent>
                <InsoleActionSelector
                  selectedActions={actionMapping.kActions}
                  onChange={(actions) =>
                    setActionMapping((prev) => ({ ...prev, kActions: actions }))
                  }
                  label="K键绑定的动作"
                />
              </CardContent>
            </Card>

            {/* S键动作绑定 */}
            <Card>
              <CardHeader>
                <CardTitle>S键动作绑定</CardTitle>
                <CardDescription>选择哪些鞋垫动作会触发S键（军鼓）</CardDescription>
              </CardHeader>
              <CardContent>
                <InsoleActionSelector
                  selectedActions={actionMapping.sActions}
                  onChange={(actions) =>
                    setActionMapping((prev) => ({ ...prev, sActions: actions }))
                  }
                  label="S键绑定的动作"
                />
              </CardContent>
            </Card>

            {/* 压力阈值设置提示 */}
            <Card>
              <CardHeader>
                <CardTitle>压力阈值设置</CardTitle>
                <CardDescription>使用与演奏模式相同的动作判定规则</CardDescription>
              </CardHeader>
              <CardContent>
                <Alert>
                  <AlertCircle className="h-4 w-4" />
                  <AlertTitle>共享演奏模式配置</AlertTitle>
                  <AlertDescription>
                    <p className="mb-2">
                      架子鼓模式使用与<strong>演奏模式</strong>相同的双阈值动作判定规则，确保一致的游戏体验。
                    </p>
                    <p className="text-sm">
                      💡 如需调整压力阈值，请前往<strong>演奏模式 → 演奏设置 → 传感器阈值配置</strong>进行调整。
                      调整后的配置会自动同步到架子鼓模式。
                    </p>
                  </AlertDescription>
                </Alert>
              </CardContent>
            </Card>
          </>
        )}

        {/* 配置预览 */}
        {inputMode === 'insole' && (
          <Card>
            <CardHeader>
              <CardTitle>配置预览</CardTitle>
            </CardHeader>
            <CardContent>
              <pre className="text-sm bg-muted p-4 rounded-lg whitespace-pre-wrap">
                {getActionMappingDescription(actionMapping)}
              </pre>
            </CardContent>
          </Card>
        )}

        {/* 验证错误提示 */}
        {validationErrors.length > 0 && inputMode === 'insole' && (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <AlertTitle>配置错误</AlertTitle>
            <AlertDescription>
              <ul className="list-disc list-inside">
                {validationErrors.map((error, idx) => (
                  <li key={idx}>{error}</li>
                ))}
              </ul>
            </AlertDescription>
          </Alert>
        )}

        {/* 开始游戏按钮 */}
        <Button
          size="lg"
          className="w-full"
          onClick={handleStartGame}
          disabled={inputMode === 'insole' && (validationErrors.length > 0 || connectedDevices.length === 0)}
        >
          <Play className="w-5 h-5 mr-2" />
          开始游戏
        </Button>
      </div>
    </div>
  )
}
