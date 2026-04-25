"use client"

import { useState, useEffect } from "react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { AlertCircle, RotateCcw, Sparkles, Keyboard, Footprints } from "lucide-react"
import type { ChordMappingConfig } from "@/types/chord-mapping"
import type { V2SongData } from "@/lib/songData"
import {
  analyzeChordStats,
  validateChordMapping,
  getChordDifficulty,
} from "@/lib/chordMappingUtils"

interface ChordMappingPanelProps {
  songData: V2SongData
  currentKeyboardMapping: ChordMappingConfig  // 🔥 键盘模式和弦映射 (chord → signal)
  currentInsoleMapping: ChordMappingConfig    // 🔥 鞋垫模式和弦映射 (chord → signal)
  onKeyboardMappingChange: (mapping: ChordMappingConfig) => void
  onInsoleMappingChange: (mapping: ChordMappingConfig) => void
  onReset: (mode: 'keyboard' | 'insole') => void
  keyMapping?: {
    tapLeft: string
    tapRight: string
    stepLeft: string
    stepRight: string
    stompLeft: string
    stompRight: string
  }
}

// 动作信号映射（与game-screen-v2保持一致）
const actionIconMapping = {
  1: { icon: '↖', label: '点左脚', key: 'tapLeft', color: 'from-red-500 to-red-600' },
  2: { icon: '↗', label: '点右脚', key: 'tapRight', color: 'from-blue-500 to-blue-600' },
  3: { icon: '⬅', label: '踏左脚', key: 'stepLeft', color: 'from-purple-500 to-purple-600' },
  4: { icon: '➡', label: '踏右脚', key: 'stepRight', color: 'from-green-500 to-green-600' },
  5: { icon: '↙', label: '跺左脚', key: 'stompLeft', color: 'from-indigo-500 to-indigo-600' },
  6: { icon: '↘', label: '跺右脚', key: 'stompRight', color: 'from-teal-500 to-teal-600' },
}

export function ChordMappingPanel({
  songData,
  currentKeyboardMapping,
  currentInsoleMapping,
  onKeyboardMappingChange,
  onInsoleMappingChange,
  onReset,
  keyMapping = {
    tapLeft: 'Q',
    tapRight: 'W',
    stepLeft: 'E',
    stepRight: 'R',
    stompLeft: 'T',
    stompRight: 'Y',
  },
}: ChordMappingPanelProps) {
  // 🔥 分别管理两种模式的映射
  const [keyboardMapping, setKeyboardMapping] = useState<ChordMappingConfig>(currentKeyboardMapping)
  const [insoleMapping, setInsoleMapping] = useState<ChordMappingConfig>(currentInsoleMapping)
  const [activeMode, setActiveMode] = useState<'keyboard' | 'insole'>('insole')

  // 🔥 分别验证两种模式的映射
  const [keyboardValidation, setKeyboardValidation] = useState(validateChordMapping(currentKeyboardMapping, songData))
  const [insoleValidation, setInsoleValidation] = useState(validateChordMapping(currentInsoleMapping, songData))

  // 分析歌曲和弦统计
  const chordStats = analyzeChordStats(songData)

  // 🔥 根据当前模式获取对应的映射和验证结果
  const currentMapping = activeMode === 'keyboard' ? keyboardMapping : insoleMapping
  const currentValidation = activeMode === 'keyboard' ? keyboardValidation : insoleValidation

  // 当mapping改变时重新验证
  useEffect(() => {
    setKeyboardValidation(validateChordMapping(keyboardMapping, songData))
  }, [keyboardMapping, songData])

  useEffect(() => {
    setInsoleValidation(validateChordMapping(insoleMapping, songData))
  }, [insoleMapping, songData])

  // 同步外部传入的mapping变化
  useEffect(() => {
    setKeyboardMapping(currentKeyboardMapping)
  }, [currentKeyboardMapping])

  useEffect(() => {
    setInsoleMapping(currentInsoleMapping)
  }, [currentInsoleMapping])

  // 🔥 处理和弦映射变化（根据当前模式）
  const handleChordMappingChange = (chord: string, signal: number) => {
    if (activeMode === 'keyboard') {
      const newMapping = { ...keyboardMapping, [chord]: signal }
      setKeyboardMapping(newMapping)
      onKeyboardMappingChange(newMapping)  // 🔥 添加这行：立即同步
    } else {
      const newMapping = { ...insoleMapping, [chord]: signal }
      setInsoleMapping(newMapping)
      onInsoleMappingChange(newMapping)  // 🔥 添加这行：立即同步
    }
  }

  // 🔥 应用配置（根据当前模式）
  const handleApply = () => {
    if (activeMode === 'keyboard' && keyboardValidation.valid) {
      onKeyboardMappingChange(keyboardMapping)
    } else if (activeMode === 'insole' && insoleValidation.valid) {
      onInsoleMappingChange(insoleMapping)
    }
  }

  // 🔥 处理重置（根据当前模式）
  const handleReset = () => {
    onReset(activeMode)
  }

  // 获取和弦难度的颜色
  const getDifficultyColor = (difficulty: 'easy' | 'medium' | 'hard') => {
    switch (difficulty) {
      case 'easy': return 'bg-green-500/20 text-green-300 border-green-500/30'
      case 'medium': return 'bg-yellow-500/20 text-yellow-300 border-yellow-500/30'
      case 'hard': return 'bg-red-500/20 text-red-300 border-red-500/30'
    }
  }

  // 获取和弦难度的文本
  const getDifficultyText = (difficulty: 'easy' | 'medium' | 'hard') => {
    switch (difficulty) {
      case 'easy': return '简单'
      case 'medium': return '中等'
      case 'hard': return '困难'
    }
  }

  return (
    <div className="space-y-6">
      {/* 标题和操作按钮 */}
      <div className="flex justify-between items-center">
        <div>
          <h3 className="text-lg font-semibold text-white">和弦映射配置</h3>
          <p className="text-sm text-gray-400 mt-1">
            🔥 为每个和弦选择对应的动作（键盘和鞋垫模式可分别配置）
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={handleReset}
            className="bg-transparent border-white/20 hover:bg-white/10"
          >
            <RotateCcw className="h-4 w-4 mr-2" />
            智能推荐
          </Button>
          <Button
            size="sm"
            onClick={handleApply}
            disabled={!currentValidation.valid}
            className="bg-primary hover:bg-primary/90"
          >
            <Sparkles className="h-4 w-4 mr-2" />
            应用配置
          </Button>
        </div>
      </div>

      {/* 🔥 模式切换 Tabs */}
      <Tabs value={activeMode} onValueChange={(v) => setActiveMode(v as 'keyboard' | 'insole')} className="w-full">
        <TabsList className="grid w-full grid-cols-2 bg-gray-800">
          <TabsTrigger value="keyboard" className="flex items-center gap-2">
            <Keyboard className="h-4 w-4" />
            键盘模式
          </TabsTrigger>
          <TabsTrigger value="insole" className="flex items-center gap-2">
            <Footprints className="h-4 w-4" />
            鞋垫模式
          </TabsTrigger>
        </TabsList>

        <TabsContent value={activeMode} className="mt-4">
          {/* 验证提示 */}
          {!currentValidation.valid && (
            <Alert variant="destructive" className="bg-red-500/10 border-red-500/30 mb-4">
              <AlertCircle className="h-4 w-4" />
              <AlertTitle>配置错误</AlertTitle>
              <AlertDescription>
                <ul className="list-disc pl-4 mt-2 space-y-1">
                  {currentValidation.errors.map((err, i) => (
                    <li key={i} className="text-sm">{err}</li>
                  ))}
                </ul>
              </AlertDescription>
            </Alert>
          )}

          {currentValidation.valid && currentValidation.warnings.length > 0 && (
            <Alert className="bg-yellow-500/10 border-yellow-500/30 mb-4">
              <AlertCircle className="h-4 w-4 text-yellow-500" />
              <AlertTitle className="text-yellow-300">配置警告</AlertTitle>
              <AlertDescription className="text-yellow-200">
                <ul className="list-disc pl-4 mt-2 space-y-1">
                  {currentValidation.warnings.map((warn, i) => (
                    <li key={i} className="text-sm">{warn}</li>
                  ))}
                </ul>
              </AlertDescription>
            </Alert>
          )}

          {/* 🔥 以和弦为主体的配置界面 */}
          <div className="space-y-3">
            <h4 className="text-sm font-medium text-gray-300 mb-4">
              歌曲和弦配置（共 {chordStats.length} 个和弦）
            </h4>

            {chordStats.map((stat) => {
              const selectedSignal = currentMapping[stat.chord] || 0
              const actionInfo = selectedSignal > 0 ? actionIconMapping[selectedSignal as keyof typeof actionIconMapping] : null
              const difficulty = getChordDifficulty(stat.chord)

              return (
                <div
                  key={stat.chord}
                  className="p-4 rounded-lg border border-white/10 bg-white/5 hover:bg-white/10 transition-colors"
                >
                  <div className="flex items-center justify-between mb-3">
                    {/* 和弦信息 */}
                    <div className="flex items-center gap-3">
                      <div className="text-2xl font-bold text-white">
                        {stat.chord}
                      </div>
                      <Badge
                        variant="outline"
                        className={`text-xs ${getDifficultyColor(difficulty)}`}
                      >
                        {getDifficultyText(difficulty)}
                      </Badge>
                      <Badge variant="secondary" className="text-xs">
                        {stat.frequency}次 ({stat.percentage}%)
                      </Badge>
                    </div>

                    {/* 当前映射的动作预览 */}
                    {actionInfo && (
                      <div className="flex items-center gap-2">
                        {activeMode === 'keyboard' && (
                          <div className="w-8 h-8 rounded bg-gray-700 border-2 border-gray-500 flex items-center justify-center text-sm font-bold text-white">
                            {keyMapping[actionInfo.key as keyof typeof keyMapping]}
                          </div>
                        )}
                        <div
                          className={`w-8 h-8 rounded bg-gradient-to-br ${actionInfo.color} flex items-center justify-center text-xl font-black text-white`}
                        >
                          {actionInfo.icon}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* 动作选择下拉框 */}
                  <div className="flex items-center gap-2">
                    <span className="text-sm text-gray-400 whitespace-nowrap">
                      {activeMode === 'keyboard' ? '按键:' : '动作:'}
                    </span>
                    <Select
                      value={String(selectedSignal)}
                      onValueChange={(value) => handleChordMappingChange(stat.chord, Number(value))}
                    >
                      <SelectTrigger className="w-full bg-black/30 border-white/20">
                        <SelectValue placeholder="选择动作或按键" />
                      </SelectTrigger>
                      <SelectContent className="bg-gray-900 border-white/20">
                        {/* 🔥 不映射选项 */}
                        <SelectItem value="0" className="hover:bg-white/10">
                          <span className="text-gray-400 italic">不映射</span>
                        </SelectItem>

                        {/* 动作选项 */}
                        {[1, 2, 3, 4, 5, 6].map(signal => {
                          const action = actionIconMapping[signal as keyof typeof actionIconMapping]
                          const keyName = keyMapping[action.key as keyof typeof keyMapping]

                          return (
                            <SelectItem
                              key={signal}
                              value={String(signal)}
                              className="hover:bg-white/10"
                            >
                              <div className="flex items-center gap-3">
                                {activeMode === 'keyboard' && (
                                  <div className="w-6 h-6 rounded bg-gray-700 border border-gray-500 flex items-center justify-center text-xs font-bold text-white">
                                    {keyName}
                                  </div>
                                )}
                                <div
                                  className={`w-6 h-6 rounded bg-gradient-to-br ${action.color} flex items-center justify-center text-sm font-black text-white`}
                                >
                                  {action.icon}
                                </div>
                                <span className="text-white">{action.label}</span>
                              </div>
                            </SelectItem>
                          )
                        })}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              )
            })}
          </div>

          {/* 底部提示 */}
          <div className="p-4 rounded-lg bg-blue-500/10 border border-blue-500/30 mt-6">
            <div className="flex items-start gap-3">
              <Sparkles className="h-5 w-5 text-blue-400 mt-0.5 flex-shrink-0" />
              <div className="text-sm text-blue-200">
                <strong>提示：</strong>
                点击"智能推荐"可以根据和弦出现频率自动分配最优映射。
                高频和弦会被分配到简单的动作（点脚），低频和弦分配到复杂动作（跺脚）。
              </div>
            </div>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  )
}
