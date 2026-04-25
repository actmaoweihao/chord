"use client"

import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Slider } from "@/components/ui/slider"
import { Switch } from "@/components/ui/switch"
import { Input } from "@/components/ui/input"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Mic, Zap } from "lucide-react"
import { ChordMappingPanel } from "@/components/chord-mapping-panel"
import type { V2SongData } from "@/lib/songData"
import type { ChordMappingConfig } from "@/types/chord-mapping"
import { generateSmartChordMapping } from "@/lib/chordMappingUtils"

/**
 * 高级设置面板的配置项
 */
export interface AdvancedSettingsPanelConfig {
  // 基础设置
  key: string
  bpm: number
  lyricsScrollSpeed: number
  chordMode: "auto" | "manual"
  includeDrums: boolean
  includeBass: boolean

  // 输入模式和按键映射
  inputMode: "insole" | "keyboard"
  keyMapping: {
    tapLeft: string
    tapRight: string
    stepLeft: string
    stepRight: string
    stompLeft: string
    stompRight: string
  }

  // 压力阈值（仅智能鞋垫模式）
  footPressureThreshold: number
  heelPressureThreshold: number
  stepPressureThreshold: number

  // 和弦映射
  keyboardChordMapping: ChordMappingConfig
  insoleChordMapping: ChordMappingConfig
}

interface AdvancedSettingsPanelProps {
  config: AdvancedSettingsPanelConfig
  songData: V2SongData | null
  onChange: (config: AdvancedSettingsPanelConfig) => void

  // 可选的UI控制
  showKeyFinder?: boolean  // 是否显示智能识调按钮
  showRhythmPattern?: boolean  // 是否显示节奏型选择
  showEffects?: boolean  // 是否显示效果器选择
  onSmartKeyFinder?: () => void  // 智能识调回调
  isListening?: boolean  // 是否正在识别调式
}

export function AdvancedSettingsPanel({
  config,
  songData,
  onChange,
  showKeyFinder = true,
  showRhythmPattern = true,
  showEffects = true,
  onSmartKeyFinder,
  isListening = false,
}: AdvancedSettingsPanelProps) {
  const keys = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]

  const handleKeyChange = (direction: "up" | "down") => {
    const currentIndex = keys.indexOf(config.key)
    if (direction === "up") {
      onChange({ ...config, key: keys[(currentIndex + 1) % keys.length] })
    } else {
      onChange({ ...config, key: keys[(currentIndex - 1 + keys.length) % keys.length] })
    }
  }

  const updateConfig = (updates: Partial<AdvancedSettingsPanelConfig>) => {
    onChange({ ...config, ...updates })
  }

  return (
    <Tabs defaultValue="general" className="w-full">
      <TabsList className="grid w-full grid-cols-2 bg-gray-800">
        <TabsTrigger value="general">常规设置</TabsTrigger>
        <TabsTrigger value="chords">和弦映射</TabsTrigger>
      </TabsList>

      {/* 常规设置标签页 */}
      <TabsContent value="general" className="space-y-6 py-4">
        {/* 变调 (Key) */}
        <div>
          <label className="text-sm font-medium mb-3 block">变调 (Key)</label>
          <div className="flex items-center gap-4">
            <Button variant="outline" size="sm" onClick={() => handleKeyChange("down")}>
              -
            </Button>
            <div className="flex-1 text-center">
              <Badge variant="secondary" className="text-lg px-4 py-2">
                {config.key}
              </Badge>
            </div>
            <Button variant="outline" size="sm" onClick={() => handleKeyChange("up")}>
              +
            </Button>
          </div>
        </div>

        {/* 智能识调 */}
        {showKeyFinder && onSmartKeyFinder && (
          <div>
            <Button
              variant="outline"
              className="w-full bg-transparent"
              onClick={onSmartKeyFinder}
              disabled={isListening}
            >
              <Mic className={`h-4 w-4 mr-2 ${isListening ? "animate-pulse" : ""}`} />
              {isListening ? "正在识别调式..." : "智能识调 (对着手机哼唱)"}
            </Button>
          </div>
        )}

        {/* BPM控制 */}
        <div>
          <label className="text-sm font-medium mb-3 block">速度 (BPM): {config.bpm}</label>
          <div className="text-xs text-gray-500 mb-2">⚠️ BPM已锁定为歌曲原始值，无法修改</div>
          <Slider
            value={[config.bpm]}
            onValueChange={(value) => {/* updateConfig({ bpm: value[0] }) */}}
            min={30}
            max={240}
            disabled={true}
            step={1}
            className="w-full"
          />
        </div>

        {/* 歌词滚动速度 */}
        <div>
          <label className="text-sm font-medium mb-3 block">
            歌词滚动速度: {config.lyricsScrollSpeed.toFixed(1)}x
          </label>
          <Slider
            value={[config.lyricsScrollSpeed]}
            onValueChange={(value) => updateConfig({ lyricsScrollSpeed: value[0] })}
            min={0.5}
            max={3.0}
            step={0.1}
            className="w-full"
          />
        </div>

        {/* 演奏模式 */}
        <div>
          <label className="text-sm font-medium mb-3 block">演奏模式</label>
          <div className="grid grid-cols-2 gap-2">
            <div className="text-center">
              <Button
                variant={config.chordMode === "auto" ? "default" : "outline"}
                size="sm"
                onClick={() => updateConfig({ chordMode: "auto" })}
                className={`w-full ${config.chordMode === "auto" ? "bg-primary text-primary-foreground" : ""}`}
              >
                自动模式
              </Button>
              <div className="text-xs opacity-70 mt-1">按BPM进行</div>
            </div>
            <div className="text-center">
              <Button
                variant={config.chordMode === "manual" ? "default" : "outline"}
                size="sm"
                onClick={() => updateConfig({ chordMode: "manual" })}
                className={`w-full ${config.chordMode === "manual" ? "bg-primary text-primary-foreground" : ""}`}
              >
                手动模式
              </Button>
              <div className="text-xs opacity-70 mt-1">按对和弦才前进</div>
            </div>
          </div>
        </div>

        {/* 乐队配置 */}
        <div>
          <label className="text-sm font-medium mb-3 block">乐队配置</label>
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-sm">节拍器</span>
              <Switch
                checked={config.includeDrums}
                onCheckedChange={(checked) => updateConfig({ includeDrums: checked })}
              />
            </div>
            <div className="flex items-center justify-between">
              <span className="text-sm">贝斯线</span>
              <Switch
                checked={config.includeBass}
                onCheckedChange={(checked) => updateConfig({ includeBass: checked })}
              />
            </div>
          </div>
        </div>

        {/* 右手节奏型 */}
        {showRhythmPattern && (
          <div>
            <label className="text-sm font-medium mb-3 block">右手节奏型</label>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="outline" size="sm">标准</Button>
              <Button variant="outline" size="sm">扫弦</Button>
              <Button variant="outline" size="sm">指弹</Button>
              <Button variant="outline" size="sm">布鲁斯</Button>
            </div>
          </div>
        )}

        {/* 效果器 */}
        {showEffects && (
          <div>
            <label className="text-sm font-medium mb-3 block">效果器</label>
            <div className="flex gap-2">
              <Button variant="outline" size="sm">
                <Zap className="h-3 w-3 mr-1" />
                Delay
              </Button>
              <Button variant="outline" size="sm">
                <Zap className="h-3 w-3 mr-1" />
                Reverb
              </Button>
            </div>
          </div>
        )}

        {/* V2: 压力阈值调整（仅智能鞋垫模式） */}
        {config.inputMode === 'insole' && (
          <>
            <div className="border-t pt-4">
              <label className="text-sm font-medium mb-3 block">压力阈值设置</label>
              <p className="text-xs text-muted-foreground mb-4">调整动作识别的灵敏度</p>

              {/* 点脚阈值 */}
              <div className="mb-4">
                <div className="flex items-center justify-between mb-2">
                  <label className="text-sm">点脚阈值 (脚掌压力)</label>
                  <Input
                    type="number"
                    value={config.footPressureThreshold}
                    onChange={(e) => {
                      const val = Number(e.target.value)
                      if (val >= 500 && val <= 20000) {
                        updateConfig({ footPressureThreshold: val })
                      }
                    }}
                    min={500}
                    max={20000}
                    className="w-24 h-8 text-xs"
                  />
                </div>
                <Slider
                  value={[config.footPressureThreshold]}
                  onValueChange={(value) => updateConfig({ footPressureThreshold: value[0] })}
                  min={500}
                  max={20000}
                  step={100}
                  className="w-full"
                />
                <p className="text-xs text-muted-foreground mt-1">默认: 500 (数值越小越灵敏, 范围: 500-20000)</p>
              </div>

              {/* 跺脚阈值 */}
              <div className="mb-4">
                <div className="flex items-center justify-between mb-2">
                  <label className="text-sm">跺脚阈值 (脚跟压力)</label>
                  <Input
                    type="number"
                    value={config.heelPressureThreshold}
                    onChange={(e) => {
                      const val = Number(e.target.value)
                      if (val >= 500 && val <= 20000) {
                        updateConfig({ heelPressureThreshold: val })
                      }
                    }}
                    min={500}
                    max={20000}
                    className="w-24 h-8 text-xs"
                  />
                </div>
                <Slider
                  value={[config.heelPressureThreshold]}
                  onValueChange={(value) => updateConfig({ heelPressureThreshold: value[0] })}
                  min={500}
                  max={20000}
                  step={100}
                  className="w-full"
                />
                <p className="text-xs text-muted-foreground mt-1">默认: 500 (数值越小越灵敏, 范围: 500-20000)</p>
              </div>

              {/* 踏脚阈值 */}
              <div className="mb-4">
                <div className="flex items-center justify-between mb-2">
                  <label className="text-sm">踏脚阈值 (全掌压力)</label>
                  <Input
                    type="number"
                    value={config.stepPressureThreshold}
                    onChange={(e) => {
                      const val = Number(e.target.value)
                      if (val >= 500 && val <= 20000) {
                        updateConfig({ stepPressureThreshold: val })
                      }
                    }}
                    min={500}
                    max={20000}
                    className="w-24 h-8 text-xs"
                  />
                </div>
                <Slider
                  value={[config.stepPressureThreshold]}
                  onValueChange={(value) => updateConfig({ stepPressureThreshold: value[0] })}
                  min={500}
                  max={20000}
                  step={100}
                  className="w-full"
                />
                <p className="text-xs text-muted-foreground mt-1">默认: 500 (数值越小越灵敏, 范围: 500-20000)</p>
              </div>
            </div>

            {/* 按键映射设置 */}
            <div className="border-t pt-4">
              <label className="text-sm font-medium mb-3 block">按键映射设置</label>
              <p className="text-xs text-muted-foreground mb-4">
                自定义键盘按键对应的脚部动作（用于调试或备用输入）
              </p>

              <div className="grid grid-cols-2 gap-4">
                {/* 左脚动作 */}
                <div className="space-y-3">
                  <div className="text-xs font-semibold text-blue-400">左脚</div>

                  {/* 点左脚 */}
                  <div className="flex items-center justify-between">
                    <span className="text-sm flex items-center gap-2">
                      <span>↖</span>
                      <span>点左脚</span>
                    </span>
                    <Input
                      type="text"
                      value={config.keyMapping.tapLeft}
                      onChange={(e) => {
                        const val = e.target.value.toUpperCase().slice(0, 1)
                        updateConfig({
                          keyMapping: { ...config.keyMapping, tapLeft: val }
                        })
                      }}
                      className="w-12 h-8 text-center text-xs"
                      maxLength={1}
                    />
                  </div>

                  {/* 踏左脚 */}
                  <div className="flex items-center justify-between">
                    <span className="text-sm flex items-center gap-2">
                      <span>⬅</span>
                      <span>踏左脚</span>
                    </span>
                    <Input
                      type="text"
                      value={config.keyMapping.stepLeft}
                      onChange={(e) => {
                        const val = e.target.value.toUpperCase().slice(0, 1)
                        updateConfig({
                          keyMapping: { ...config.keyMapping, stepLeft: val }
                        })
                      }}
                      className="w-12 h-8 text-center text-xs"
                      maxLength={1}
                    />
                  </div>

                  {/* 跺左脚 */}
                  <div className="flex items-center justify-between">
                    <span className="text-sm flex items-center gap-2">
                      <span>↙</span>
                      <span>跺左脚</span>
                    </span>
                    <Input
                      type="text"
                      value={config.keyMapping.stompLeft}
                      onChange={(e) => {
                        const val = e.target.value.toUpperCase().slice(0, 1)
                        updateConfig({
                          keyMapping: { ...config.keyMapping, stompLeft: val }
                        })
                      }}
                      className="w-12 h-8 text-center text-xs"
                      maxLength={1}
                    />
                  </div>
                </div>

                {/* 右脚动作 */}
                <div className="space-y-3">
                  <div className="text-xs font-semibold text-purple-400">右脚</div>

                  {/* 点右脚 */}
                  <div className="flex items-center justify-between">
                    <span className="text-sm flex items-center gap-2">
                      <span>↗</span>
                      <span>点右脚</span>
                    </span>
                    <Input
                      type="text"
                      value={config.keyMapping.tapRight}
                      onChange={(e) => {
                        const val = e.target.value.toUpperCase().slice(0, 1)
                        updateConfig({
                          keyMapping: { ...config.keyMapping, tapRight: val }
                        })
                      }}
                      className="w-12 h-8 text-center text-xs"
                      maxLength={1}
                    />
                  </div>

                  {/* 踏右脚 */}
                  <div className="flex items-center justify-between">
                    <span className="text-sm flex items-center gap-2">
                      <span>➡</span>
                      <span>踏右脚</span>
                    </span>
                    <Input
                      type="text"
                      value={config.keyMapping.stepRight}
                      onChange={(e) => {
                        const val = e.target.value.toUpperCase().slice(0, 1)
                        updateConfig({
                          keyMapping: { ...config.keyMapping, stepRight: val }
                        })
                      }}
                      className="w-12 h-8 text-center text-xs"
                      maxLength={1}
                    />
                  </div>

                  {/* 跺右脚 */}
                  <div className="flex items-center justify-between">
                    <span className="text-sm flex items-center gap-2">
                      <span>↘</span>
                      <span>跺右脚</span>
                    </span>
                    <Input
                      type="text"
                      value={config.keyMapping.stompRight}
                      onChange={(e) => {
                        const val = e.target.value.toUpperCase().slice(0, 1)
                        updateConfig({
                          keyMapping: { ...config.keyMapping, stompRight: val }
                        })
                      }}
                      className="w-12 h-8 text-center text-xs"
                      maxLength={1}
                    />
                  </div>
                </div>
              </div>

              {/* 重置按钮 */}
              <div className="mt-4">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => updateConfig({
                    keyMapping: {
                      tapLeft: 'Q',
                      tapRight: 'W',
                      stepLeft: 'E',
                      stepRight: 'R',
                      stompLeft: 'T',
                      stompRight: 'Y',
                    }
                  })}
                  className="w-full"
                >
                  重置为默认 (QWERTY)
                </Button>
              </div>
            </div>
          </>
        )}
      </TabsContent>

      {/* 和弦映射标签页 */}
      <TabsContent value="chords" className="space-y-6 py-4">
        {songData ? (
          <ChordMappingPanel
            songData={songData}
            currentKeyboardMapping={config.keyboardChordMapping}
            currentInsoleMapping={config.insoleChordMapping}
            keyMapping={config.keyMapping}
            onKeyboardMappingChange={(newMapping) => {
              updateConfig({ keyboardChordMapping: newMapping })
              console.log('✅ 键盘模式和弦映射已更新:', newMapping)
            }}
            onInsoleMappingChange={(newMapping) => {
              updateConfig({ insoleChordMapping: newMapping })
              console.log('✅ 鞋垫模式和弦映射已更新:', newMapping)
            }}
            onReset={(mode) => {
              const smartMapping = generateSmartChordMapping(songData)
              if (mode === 'keyboard') {
                updateConfig({ keyboardChordMapping: smartMapping })
                console.log('🔄 重置键盘模式为智能推荐映射:', smartMapping)
              } else {
                updateConfig({ insoleChordMapping: smartMapping })
                console.log('🔄 重置鞋垫模式为智能推荐映射:', smartMapping)
              }
            }}
          />
        ) : (
          <div className="text-center py-12">
            <p className="text-gray-400">正在加载歌曲数据...</p>
          </div>
        )}
      </TabsContent>
    </Tabs>
  )
}
