"use client"

import { useState, useEffect, useRef } from "react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Slider } from "@/components/ui/slider"
import { Switch } from "@/components/ui/switch"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { Label } from "@/components/ui/label"
import { Input } from "@/components/ui/input"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { ArrowLeft, Play, Mic, Settings, Volume2, Zap, Footprints, Keyboard } from "lucide-react"
import { useAudio } from "@/lib/audio"
import { isV2Format, parseSongFile, type V2SongData } from "@/lib/songData"
import { DeviceConnection } from "@/components/device-connection"
import { useDevice } from "@/contexts/DeviceContext"
import { ChordMappingPanel } from "@/components/chord-mapping-panel"
import { AdvancedSettingsPanel, type AdvancedSettingsPanelConfig } from "@/components/advanced-settings-panel"
import { SensorThresholdConfig, type DualThresholdConfig } from "@/components/sensor-threshold-config"
import type { Song, GameSettings } from "@/app/page"
import type { ChordMappingConfig } from "@/types/chord-mapping"
import {
  generateSmartChordMapping,
  loadConfig,
  saveConfig as saveChordConfig,
} from "@/lib/chordMappingUtils"
import {
  loadGameSettings,
  saveGameSettings,
  getDefaultSettings,
} from "@/lib/settingsStorage"

interface SongSetupScreenProps {
  song: Song
  onStartGame: (settings: GameSettings) => void
  onBack: () => void
}

export function SongSetupScreen({ song, onStartGame, onBack }: SongSetupScreenProps) {
  const [key, setKey] = useState(song.key)
  const [bpm, setBpm] = useState(song.bpm)
  const [originalTempo, setOriginalTempo] = useState(song.bpm)
  const [showAdvanced, setShowAdvanced] = useState(false)
  const [includeDrums, setIncludeDrums] = useState(true)
  const [includeBass, setIncludeBass] = useState(true)
  const [isListening, setIsListening] = useState(false)
  const [audioInitialized, setAudioInitialized] = useState(false)
  const [loading, setLoading] = useState(true)
  const [lyricsScrollSpeed, setLyricsScrollSpeed] = useState(1.0) // 默认1.0倍速
  const [chordMode, setChordMode] = useState<"auto" | "manual">("auto") // 默认自动模式
  const [chordVolume, setChordVolume] = useState(1.0) // 和弦音量倍率 (0-5)
  const [drumVolume, setDrumVolume] = useState(1.0) // 鼓音量倍率 (0-3)
  const [chordSustain, setChordSustain] = useState(1.0) // 和弦延音倍率 (0.3-3)

  // V2新增: 输入模式和压力阈值
  const [inputMode, setInputMode] = useState<"insole" | "keyboard">("insole")
  const [footPressureThreshold, setFootPressureThreshold] = useState(500)
  const [heelPressureThreshold, setHeelPressureThreshold] = useState(500)
  const [stepPressureThreshold, setStepPressureThreshold] = useState(500)

  // 🔥 新增：双阈值配置（左右脚独立）
  const [dualThresholdConfig, setDualThresholdConfig] = useState<DualThresholdConfig>({
    left: {
      tapLowThreshold: 100,
      tapHighThreshold: 800,
      stompLowThreshold: 100,
      stompHighThreshold: 800,
      stepLowThreshold: 200,
      stepHighThreshold: 1500,
    },
    right: {
      tapLowThreshold: 100,
      tapHighThreshold: 800,
      stompLowThreshold: 100,
      stompHighThreshold: 800,
      stepLowThreshold: 200,
      stepHighThreshold: 1500,
    },
  })

  // 按键映射状态
  const [keyMapping, setKeyMapping] = useState({
    tapLeft: 'Q',
    tapRight: 'W',
    stepLeft: 'E',
    stepRight: 'R',
    stompLeft: 'T',
    stompRight: 'Y',
  })

  // V2新增：和弦映射状态（🔥 支持键盘和鞋垫模式分别配置）
  const [keyboardChordMapping, setKeyboardChordMapping] = useState<ChordMappingConfig>({})
  const [insoleChordMapping, setInsoleChordMapping] = useState<ChordMappingConfig>({})
  const [songData, setSongData] = useState<V2SongData | null>(null)

  const { initializeAudio, playChord, isAudioReady, setChordOutputGain } = useAudio()
  const { connectedDevices, isSupported, setPressureThresholds, setDualThresholdConfig: applyDualThresholdConfig, sensorData } = useDevice()

  // 🔥 防抖计时器
  const saveTimerRef = useRef<NodeJS.Timeout | null>(null)

  // 🔥 防抖保存函数（延迟500ms保存，避免频繁写入）
  const debouncedSave = (newConfig: DualThresholdConfig) => {
    // 清除之前的计时器
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current)
    }

    // 设置新的计时器
    saveTimerRef.current = setTimeout(() => {
      saveGameSettings({
        inputMode,
        bpm,
        dualThresholdConfig: newConfig,
        footPressureThreshold,
        heelPressureThreshold,
        stepPressureThreshold,
        includeDrums,
        includeBass,
        drumVolume,
        chordVolume,
        chordSustain,
        lyricsScrollSpeed,
        chordMode,
        keyMapping,
      })
      console.log('✅ 阈值配置已自动保存')
    }, 500)  // 500ms 防抖延迟
  }

  // 🔥 加载保存的设置
  useEffect(() => {
    const savedSettings = loadGameSettings()
    if (savedSettings) {
      console.log('🔄 正在恢复保存的设置...')
      setInputMode(savedSettings.inputMode)
      if (savedSettings.bpm) {
        setBpm(savedSettings.bpm)  // 🔥 添加
      }
      // 🔥 加载双阈值配置
      if (savedSettings.dualThresholdConfig) {
        setDualThresholdConfig(savedSettings.dualThresholdConfig)
        applyDualThresholdConfig(savedSettings.dualThresholdConfig)
      }
      // 旧版单阈值
      setFootPressureThreshold(savedSettings.footPressureThreshold)
      setHeelPressureThreshold(savedSettings.heelPressureThreshold)
      setStepPressureThreshold(savedSettings.stepPressureThreshold)
      setIncludeDrums(savedSettings.includeDrums)
      setIncludeBass(savedSettings.includeBass)
      setDrumVolume(savedSettings.drumVolume ?? 1.0)
      setChordVolume(savedSettings.chordVolume ?? 1.0)
      setChordSustain(savedSettings.chordSustain ?? 1.0)
      setLyricsScrollSpeed(savedSettings.lyricsScrollSpeed)
      setChordMode(savedSettings.chordMode)
      setKeyMapping(savedSettings.keyMapping)
      console.log('✅ 设置已恢复')
    }

    // 🔥 清理函数：组件卸载时清除防抖计时器
    return () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current)
      }
    }
  }, [])

  // 加载歌曲详情获取真实的BPM
  useEffect(() => {
    const loadSongData = async () => {
      try {
        // 查找歌曲文件名
        const songFileMap: Record<string, string> = {
          'qingtian': '晴天.json',
          'qingtian-drum': '晴天.json',
          'pingfanzhilu': '平凡之路.json',
        }

        const fileName = songFileMap[song.id]
        if (!fileName) {
          console.warn(`未找到歌曲文件: ${song.id}`)
          setLoading(false)
          return
        }

        // 🔥 添加缓存破坏参数，确保总是加载最新数据
        const response = await fetch(`/data/${fileName}?t=${Date.now()}`)
        if (!response.ok) {
          throw new Error(`HTTP error! status: ${response.status}`)
        }
        const jsonData = await response.json()

        if (isV2Format(jsonData)) {
          const parsedSongData = parseSongFile(jsonData)
          setSongData(parsedSongData)
          setKey('C') // V2格式默认使用C调
          const savedSettings = loadGameSettings()
          if (!savedSettings || !savedSettings.bpm) {
            setBpm(parsedSongData.bpm)
            setOriginalTempo(parsedSongData.bpm)
          }
          setOriginalTempo(parsedSongData.bpm)
          console.log(`设置页加载: ${parsedSongData.songName}, BPM: ${parsedSongData.bpm}`)

          // 🔥 加载保存的配置或生成智能推荐
          const savedConfig = loadConfig(song.id)
          if (savedConfig) {
            console.log('✅ 加载已保存的配置:', savedConfig)
            setKeyMapping(savedConfig.keyMapping)
            // 🔥 分别加载键盘和鞋垫模式的和弦映射
            setKeyboardChordMapping(savedConfig.keyboardChordMapping || savedConfig.chordMapping || {})
            setInsoleChordMapping(savedConfig.insoleChordMapping || savedConfig.chordMapping || {})
          } else {
            // 生成智能推荐（键盘和鞋垫模式使用相同的初始映射）
            console.log('🎯 生成智能推荐的和弦映射')
            const smartMapping = generateSmartChordMapping(parsedSongData)
            setKeyboardChordMapping(smartMapping)
            setInsoleChordMapping(smartMapping)
          }
        }
      } catch (error) {
        console.error('加载歌曲详情失败:', error)
      } finally {
        setLoading(false)
      }
    }
    loadSongData()
  }, [song.id])

  // 初始化音频
  useEffect(() => {
    const initAudio = async () => {
      const success = await initializeAudio()
      setAudioInitialized(success)
    }

    const handleFirstInteraction = () => {
      if (!audioInitialized) {
        initAudio()
      }
    }

    document.addEventListener('click', handleFirstInteraction, { once: true })
    return () => {
      document.removeEventListener('click', handleFirstInteraction)
    }
  }, [initializeAudio, audioInitialized])

  useEffect(() => {
    setChordOutputGain(chordVolume)
  }, [chordVolume, setChordOutputGain])

  // V2新增: 同步压力阈值到DeviceContext
  useEffect(() => {
    setPressureThresholds({
      footPressureThreshold,
      heelPressureThreshold,
      stepPressureThreshold,
    })
  }, [footPressureThreshold, heelPressureThreshold, stepPressureThreshold, setPressureThresholds])

  // V2新增: 自动切换到键盘模式(如果智能鞋垫不可用)
  useEffect(() => {
    if (inputMode === 'insole' && connectedDevices.length === 0 && !isSupported) {
      setInputMode('keyboard')
    }
  }, [inputMode, connectedDevices.length, isSupported])

  const keys = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]

  const handleKeyChange = (direction: "up" | "down") => {
    const currentIndex = keys.indexOf(key)
    if (direction === "up") {
      setKey(keys[(currentIndex + 1) % keys.length])
    } else {
      setKey(keys[(currentIndex - 1 + keys.length) % keys.length])
    }
  }

  const handleSmartKeyFinder = () => {
    setIsListening(true)
    setTimeout(() => {
      setIsListening(false)
      const suggestedKey = keys[Math.floor(Math.random() * keys.length)]
      setKey(suggestedKey)
    }, 3000)
  }

  const handlePreview = () => {
    if (!audioInitialized || !song.chords.length) return

    song.chords.forEach((chord, index) => {
      setTimeout(() => {
        playChord(chord, 0.4, 1.2)
      }, index * 800)
    })
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-background via-card to-background">
      {/* Header */}
      <div className="sticky top-0 z-10 bg-background/80 backdrop-blur-md border-b">
        <div className="container mx-auto px-4 py-4">
          <div className="flex items-center gap-4">
            <Button variant="ghost" size="sm" onClick={onBack}>
              <ArrowLeft className="h-4 w-4 mr-2" />
              返回
            </Button>
            <h1 className="text-2xl font-bold">演奏设置</h1>
          </div>
        </div>
      </div>

      <div className="container mx-auto px-4 py-6 max-w-2xl">
        {loading && (
          <div className="text-center py-12">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary mx-auto mb-4"></div>
            <p className="text-muted-foreground">正在加载歌曲信息...</p>
          </div>
        )}

        {!loading && (
          <>

            {/* V2新增: 输入模式选择 */}
            <Card className="mb-6 bg-card/50 backdrop-blur-sm border-border">
              <CardHeader>
                <CardTitle className="text-base">输入模式</CardTitle>
              </CardHeader>
              
              <CardContent>
                <RadioGroup value={inputMode} onValueChange={(value) => setInputMode(value as "insole" | "keyboard")}>
                  <div className="grid grid-cols-2 gap-3">
                    {/* 智能鞋垫选项 */}
                    <div className="relative">
                      <RadioGroupItem
                        value="insole"
                        id="insole"
                        className="peer sr-only"
                        disabled={!isSupported}
                      />
                      <Label
                        htmlFor="insole"
                        className={`flex flex-col items-center justify-center rounded-lg border-2 p-4 cursor-pointer transition-all
                          ${!isSupported ? 'opacity-50 cursor-not-allowed' : 'hover:bg-accent'}
                          peer-data-[state=checked]:border-primary peer-data-[state=checked]:bg-primary/5`}
                      >
                        <Footprints className="h-8 w-8 mb-2" />
                        <span className="font-semibold">智能鞋垫</span>
                        <span className="text-xs text-muted-foreground mt-1">推荐</span>
                        {connectedDevices.length > 0 && (
                          <Badge variant="default" className="mt-2">
                            已连接 {connectedDevices.length} 个设备
                          </Badge>
                        )}
                      </Label>
                    </div>

                    {/* 键盘选项 */}
                    <div className="relative">
                      <RadioGroupItem
                        value="keyboard"
                        id="keyboard"
                        className="peer sr-only"
                      />
                      <Label
                        htmlFor="keyboard"
                        className="flex flex-col items-center justify-center rounded-lg border-2 p-4 cursor-pointer transition-all hover:bg-accent
                          peer-data-[state=checked]:border-primary peer-data-[state=checked]:bg-primary/5"
                      >
                        <Keyboard className="h-8 w-8 mb-2" />
                        <span className="font-semibold">键盘</span>
                        <span className="text-xs text-muted-foreground mt-1">备用</span>
                      </Label>
                    </div>
                  </div>
                </RadioGroup>

                {/* 浏览器不支持提示 */}
                {!isSupported && (
                  <p className="text-sm text-yellow-500 mt-3">
                    您的浏览器不支持Web Bluetooth API，请使用Chrome浏览器
                  </p>
                )}
              </CardContent>
            </Card>

            {/* V2新增: 设备连接模块 (仅在智能鞋垫模式显示) */}
            {inputMode === 'insole' && (
              <>
                <Card className="mb-6 bg-card/50 backdrop-blur-sm border-border">
                  <CardHeader>
                    <CardTitle className="text-base">设备连接与传感器监控</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <DeviceConnection compact showVisualizer={true} />
                  </CardContent>
                </Card>

                {/* 🔥 新增：传感器阈值配置 */}
                <SensorThresholdConfig
                  config={dualThresholdConfig}
                  onChange={(newConfig) => {
                    setDualThresholdConfig(newConfig)
                    applyDualThresholdConfig(newConfig)
                    // 🔥 防抖保存（用户停止调整500ms后自动保存）
                    debouncedSave(newConfig)
                  }}
                  className="mb-6 bg-card/50 backdrop-blur-sm border-border"
                />
              </>
            )}

            {/* Action Buttons */}
            <Card className="mb-6 bg-gradient-to-r from-primary/10 to-accent/10 border-primary/20">
              <CardContent className="p-4 space-y-4">
                {/* Two Action Buttons */}

                {/* Main Start Button */}
                <Button
                  size="lg"
                  className="w-full h-16 text-lg bg-primary hover:bg-primary/90"
                  onClick={() => {
                    // 🔥 保存和弦映射到LocalStorage（按歌曲）
                    saveChordConfig(song.id, {
                      keyMapping,
                      
                      chordMapping: keyboardChordMapping,  // 向后兼容，保存键盘模式作为通用映射
                      keyboardChordMapping,
                      insoleChordMapping,
                      
                    })

                    // 🔥 保存通用游戏设置到LocalStorage（全局）
                    saveGameSettings({
                      inputMode,
                      bpm,  // 🔥 添加这行
                      dualThresholdConfig,  // 🔥 新增：双阈值配置
                      footPressureThreshold,
                      heelPressureThreshold,
                      stepPressureThreshold,
                      includeDrums,
                      includeBass,
                      drumVolume,
                      chordVolume,
                      chordSustain,
                      lyricsScrollSpeed,
                      chordMode,
                      keyMapping,
                    })

                    onStartGame({
                      key,
                      bpm,
                      includeDrums,
                      includeBass,
                      drumVolume,
                      chordVolume,
                      chordSustain,
                      lyricsScrollSpeed,
                      chordMode,
                      inputMode,
                      pressureThresholds: {
                        footPressureThreshold,
                        heelPressureThreshold,
                        stepPressureThreshold,
                      },
                      keyMapping,
                      chordMapping: keyboardChordMapping,  // 向后兼容
                      keyboardChordMapping,  // 🔥 键盘模式和弦映射
                      insoleChordMapping,    // 🔥 鞋垫模式和弦映射
                    })
                  }}
                  disabled={inputMode === 'insole' && connectedDevices.length === 0}
                >
                  <Play className="h-6 w-6 mr-3" />
                  开始演奏
                </Button>
                {inputMode === 'insole' && connectedDevices.length === 0 ? (
                  <p className="text-sm text-yellow-500 text-center">请先连接智能鞋垫设备，或切换为键盘模式</p>
                ) : (
                  <p className="text-sm text-muted-foreground text-center">
                    {inputMode === 'keyboard' ? '键盘按键: Q/W/E/R/T/Y 对应 6个动作信号' : '智能鞋垫模式: 点脚/踏脚/跺脚对应不同和弦'}
                  </p>
                )}
                                <div className="grid grid-cols-2 gap-3">
                  <Dialog open={showAdvanced} onOpenChange={setShowAdvanced}>
                    <DialogTrigger asChild>
                      <Button
                        variant="outline"
                        className="h-12 border-accent/30 hover:bg-accent/10 bg-transparent"
                      >
                        <Settings className="h-4 w-4 mr-2" />
                        高级设置
                      </Button>
                    </DialogTrigger>
                    <DialogContent className="sm:max-w-[800px] bg-gray-900 text-white border-gray-700 max-h-[85vh] overflow-y-auto">
                      <DialogHeader>
                        <DialogTitle>高级设置</DialogTitle>
                      </DialogHeader>

                      {/* 使用新的 AdvancedSettingsPanel 组件 */}
                      <AdvancedSettingsPanel
                        config={{
                          key,
                          bpm,
                          lyricsScrollSpeed,
                          chordMode,
                          includeDrums,
                          includeBass,
                          inputMode,
                          keyMapping,
                          footPressureThreshold,
                          heelPressureThreshold,
                          stepPressureThreshold,
                          keyboardChordMapping,
                          insoleChordMapping,
                        }}
                        songData={songData}
                        onChange={(newConfig) => {
                          setKey(newConfig.key)
                          setBpm(newConfig.bpm)
                          setLyricsScrollSpeed(newConfig.lyricsScrollSpeed)
                          setChordMode(newConfig.chordMode)
                          setIncludeDrums(newConfig.includeDrums)
                          setIncludeBass(newConfig.includeBass)
                          setInputMode(newConfig.inputMode)
                          setKeyMapping(newConfig.keyMapping)
                          setFootPressureThreshold(newConfig.footPressureThreshold)
                          setHeelPressureThreshold(newConfig.heelPressureThreshold)
                          setStepPressureThreshold(newConfig.stepPressureThreshold)
                          setKeyboardChordMapping(newConfig.keyboardChordMapping)
                          setInsoleChordMapping(newConfig.insoleChordMapping)
                        }}
                        showKeyFinder={true}
                        showRhythmPattern={true}
                        showEffects={true}
                        onSmartKeyFinder={handleSmartKeyFinder}
                        isListening={isListening}
                      />

                      <div className="flex justify-end space-x-2 mt-6">
                        <Button variant="outline" onClick={() => setShowAdvanced(false)}>
                          取消
                        </Button>
                        <Button onClick={() => {
                          // 🔥 立即保存和弦映射配置
                          saveChordConfig(song.id, {
                            keyMapping,
                            chordMapping: keyboardChordMapping,  // 向后兼容
                            keyboardChordMapping,
                            insoleChordMapping,
                          })
                          console.log('✅ 和弦映射已保存到 localStorage')
                          
                          // 保存通用游戏设置
                          saveGameSettings({
                            inputMode,
                            bpm,
                            dualThresholdConfig,  // 🔥 新增：双阈值配置
                            footPressureThreshold,
                            heelPressureThreshold,
                            stepPressureThreshold,
                            includeDrums,
                            includeBass,
                            drumVolume,
                            chordVolume,
                            chordSustain,
                            lyricsScrollSpeed,
                            chordMode,
                            keyMapping,
                          })
                          console.log('✅ 游戏设置已保存到 localStorage')
                          
                          setShowAdvanced(false)
                        }}>
                          应用设置
                        </Button>
                      </div>
                    </DialogContent>
                  </Dialog>
                </div>

              </CardContent>
            </Card>

   

          </>
        )}
      </div>
    </div>
  )
}
