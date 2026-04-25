"use client"

import { useState, useEffect, useCallback, useRef } from "react"
import { Button } from "@/components/ui/button"
import { ArrowLeft, Settings, Pause, Play } from "lucide-react"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Slider } from "@/components/ui/slider"
import { Switch } from "@/components/ui/switch"
import { useAudio } from "@/lib/audio"
import { loadV2SongTimeline, type V2GameTimeline, type V2GameEvent } from "@/lib/songData"
import type { Song, GameResult, GameSettings } from "@/app/page"
import { useDevice } from "@/contexts/DeviceContext"
import type { GameAction } from "@/types/sensor"
import { LyricsDisplay } from "@/components/lyrics-display"
import { applyChordMappingToTimeline, getChordMappingForMode } from "@/lib/chordMappingUtils"
import { AdvancedSettingsPanel, type AdvancedSettingsPanelConfig } from "@/components/advanced-settings-panel"
import { parseSongFile, type V2SongData } from "@/lib/songData"
import { saveGameSettings } from "@/lib/settingsStorage"
import { saveConfig as saveChordConfig } from "@/lib/chordMappingUtils"

interface GameScreenProps {
  song: Song
  settings: GameSettings
  onGameComplete: (result: GameResult) => void
  onBack: () => void
}

interface HitFeedback {
  id: string
  accuracy: "perfect" | "good" | "miss"
  x: number
  y: number
  timestamp: number
}

type DrumSoundType = "kick" | "snare"
type DrumPrepStage = "idle" | "recording" | "ready"
type DrumBeatStatus = "pending" | "hit" | "miss"

interface DrumLoopEvent {
  timeMs: number
  drum: DrumSoundType
}

const DRUM_PREP_BEATS = 8
const DRUM_PROMPT_PATTERN: DrumSoundType[] = ["kick", "snare", "kick", "snare", "kick", "snare", "kick", "snare"]
const DRUM_LOOP_ADVANCE_MS = 40
const DRUM_PROMPT_SNAP_WINDOW_RATIO = 0.3

function quantizeDrumLoopEvents(
  events: DrumLoopEvent[],
  beatMs: number,
  beats: number
): DrumLoopEvent[] {
  if (events.length === 0) return []

  // 以 1/2 拍为网格量化，既保证贴拍，又允许少量切分节奏表达。
  const gridMs = Math.max(1, beatMs / 2)
  const maxTimeMs = Math.max(0, beatMs * beats - gridMs)
  const seen = new Set<string>()

  const quantized = events
    .map((event) => {
      const snapped = Math.round(event.timeMs / gridMs) * gridMs
      const clamped = Math.max(0, Math.min(maxTimeMs, snapped))
      return {
        ...event,
        timeMs: Math.round(clamped),
      }
    })
    .filter((event) => {
      const key = `${event.drum}-${event.timeMs}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .sort((a, b) => a.timeMs - b.timeMs)

  return quantized
}

function recalculateTriggerTimes(
  timeline: V2GameTimeline,
  newBpm: number,
  originalBpm: number
): V2GameTimeline {
  const bpmRatio = originalBpm / newBpm // 例如：68/100 = 0.68
  
  return {
    ...timeline,
    bpm: newBpm,
    millisecondsPerBeat: 60000 / newBpm,
    events: timeline.events.map(event => ({
      ...event,
      triggerTime: Math.round(event.triggerTime * bpmRatio) // 🔥 按比例缩放时间
    })),
    duration: Math.round(timeline.duration * bpmRatio) // 🔥 同时更新总时长
  }
}
// 🔥 性能优化：调试模式开关（生产环境请设为false）
const DEBUG_MODE = false  // true: 输出详细日志, false: 仅输出关键日志

export function GameScreenV2({ song, settings, onGameComplete, onBack }: GameScreenProps) {
  // ==================== 状态管理 ====================
  const [isPlaying, setIsPlaying] = useState(false) // 🔥 修改：进入时暂停
  const [currentTime, setCurrentTime] = useState(0) // 当前游戏时间(秒)
  const [score, setScore] = useState(0)
  const [combo, setCombo] = useState(0)
  const [maxCombo, setMaxCombo] = useState(0)
  const [hitFeedbacks, setHitFeedbacks] = useState<HitFeedback[]>([])
  const [showSettings, setShowSettings] = useState(false)
  const [localSettings, setLocalSettings] = useState(settings)
  
  // 🔥 倒计时状态
  const [isCountingDown, setIsCountingDown] = useState(false)
  const [countdownNumber, setCountdownNumber] = useState(4)
  const [waitingForFirstInput, setWaitingForFirstInput] = useState(false) // 等待玩家第一次按键
  const [hasGameStarted, setHasGameStarted] = useState(false) // 游戏是否已经开始过（用于区分首次开始和暂停恢复）
  const isDrumEdition = song.id === "qingtian-drum"
  
  // 🎵 背景音乐状态
  const bgMusicRef = useRef<HTMLAudioElement | null>(null)
  const kickSampleRef = useRef<HTMLAudioElement | null>(null)
  const snareSampleRef = useRef<HTMLAudioElement | null>(null)
  const kickBufferRef = useRef<AudioBuffer | null>(null)
  const snareBufferRef = useRef<AudioBuffer | null>(null)
  const drumBufferLoadingRef = useRef(false)
  const [bgMusicVolume, setBgMusicVolume] = useState(settings.bgMusicVolume ?? 0.5)
  const [drumVolume, setDrumVolume] = useState(settings.drumVolume ?? 1.0)
  const [chordVolume, setChordVolume] = useState(settings.chordVolume ?? 1.0)
  const [chordSustain, setChordSustain] = useState(settings.chordSustain ?? 1.0)
  const [, forceUpdate] = useState({}) // 用于强制更新进度条显示
  
  // 🎵 根据歌曲设置不同的音乐偏移
  const MUSIC_OFFSET = (() => {
    if (song.id === 'pingfanzhilu') {
      return 5 + 44/60  // 00:00:05:44 (60fps) = 5.733秒
    } else if (song.id === 'qingtian' || song.id === 'qingtian-drum') {
      return 7 + 21/60  // 00:00:07:21 (60fps) = 7.35秒
    }
    return 0 // 默认无偏移
  })()
  
  // 🔥 节奏提示圆点状态（0-3 循环）
  const [beatDotIndex, setBeatDotIndex] = useState(0)
  const beatDotIndexRef = useRef(0) // 使用ref避免state更新延迟
  const beatDotElementsRef = useRef<(HTMLDivElement | null)[]>([]) // 直接操作DOM

  // V2 数据
  const [timeline, setTimeline] = useState<V2GameTimeline | null>(null)
  const [currentEventIndex, setCurrentEventIndex] = useState(0)
  const [completedEvents, setCompletedEvents] = useState<Set<string>>(new Set())
  const [songData, setSongData] = useState<V2SongData | null>(null)
  const [drumPrepStage, setDrumPrepStage] = useState<DrumPrepStage>("idle")
  const [drumPrepCurrentBeat, setDrumPrepCurrentBeat] = useState(0)
  const [drumBeatStatuses, setDrumBeatStatuses] = useState<DrumBeatStatus[]>(
    () => Array.from({ length: DRUM_PREP_BEATS }, () => "pending")
  )
  const [recordedDrumLoop, setRecordedDrumLoop] = useState<DrumLoopEvent[]>([])

  // 音频和设备
  const {
    initializeAudio,
    playChord,
    isAudioReady,
    setChordOutputGain,
    startChordHold,
    stopChordHold,
    stopAllChordHolds,
    audioManager
  } = useAudio()
  const [audioInitialized, setAudioInitialized] = useState(false)
  const { gameAction, connectedDevices, setPressureThresholds, registerDirectActionCallback } = useDevice()

  // 脚部反馈：追踪最近的键盘信号
  const [lastKeyboardSignal, setLastKeyboardSignal] = useState<number | undefined>()

  // 🔥 防抖：记录最近处理的设备动作ID，避免重复触发
  const lastProcessedActionId = useRef<string | null>(null)
  
  // 🔥 输入节流：记录每个信号的最后处理时间
  const lastSignalTimeRef = useRef<Map<number, number>>(new Map())

  // 🔥 性能优化：使用ref存储gameAction回调和handleActionSignal，避免useEffect频繁触发
  const gameActionHandlerRef = useRef<((action: GameAction) => void) | null>(null)
  const handleActionSignalRef = useRef<((signal: number, source: 'keyboard' | 'device', options?: { skipSound?: boolean }) => boolean) | null>(null)
  
  // 🔥 存储键盘监听器函数的引用，确保能正确清理
  const keyboardHandlerRef = useRef<((e: KeyboardEvent) => void) | null>(null)
  const keyboardKeyupHandlerRef = useRef<((e: KeyboardEvent) => void) | null>(null)
  const drumPrepStartRef = useRef<number>(0)
  const drumLoopAnchorMusicTimeRef = useRef<number | null>(null)
  const drumPrepTimeoutsRef = useRef<number[]>([])

  // 🔥 性能优化：使用ref存储频繁变化的值，避免useCallback频繁重建
  const currentTimeRef = useRef<number>(currentTime)
  const comboRef = useRef<number>(combo)
  const scoreRef = useRef<number>(score)
  const maxComboRef = useRef<number>(maxCombo)
  const renderCountRef = useRef<number>(0)

  useEffect(() => {
    currentTimeRef.current = currentTime
    comboRef.current = combo
    scoreRef.current = score
    maxComboRef.current = maxCombo
    renderCountRef.current++

    // 每5秒输出一次性能统计（仅调试模式）
    if (DEBUG_MODE && Math.floor(currentTime) % 5 === 0 && Math.floor(currentTime) !== Math.floor(currentTime - 0.1)) {
      console.log(`⚡ 性能统计: 过去5秒渲染次数 ≈ ${renderCountRef.current / 5} 次/秒`)
      renderCountRef.current = 0
    }
  }, [currentTime, combo, score, maxCombo])

  // 动作信号映射
  const actionIconMapping = {
    1: { icon: '↖', label: '点左脚', color: 'from-red-500 to-red-600' },
    2: { icon: '↗', label: '点右脚', color: 'from-blue-500 to-blue-600' },
    3: { icon: '↙', label: '跺左脚', color: 'from-indigo-500 to-indigo-600' },
    4: { icon: '↘', label: '跺右脚', color: 'from-teal-500 to-teal-600' },
    5: { icon: '⬅', label: '踏左脚', color: 'from-purple-500 to-purple-600' },
    6: { icon: '➡', label: '踏右脚', color: 'from-green-500 to-green-600' },
  }

  // ==================== 初始化背景音乐 ====================
  useEffect(() => {
    // 🎵 为支持的歌曲加载背景音乐
    const musicFiles: Record<string, string> = {
      'pingfanzhilu': '/平凡之路简化.MP3',
      'qingtian': '/晴天简化.MP3',
      'qingtian-drum': '/晴天简化.MP3'
    }
    
    const musicFile = musicFiles[song.id]
    if (musicFile) {
      const audio = new Audio(musicFile)
      audio.volume = bgMusicVolume
      audio.loop = false
      bgMusicRef.current = audio
      console.log('🎵 背景音乐已加载:', audio.src)
      
      // 清理函数
      return () => {
        if (bgMusicRef.current) {
          bgMusicRef.current.pause()
          bgMusicRef.current = null
        }
      }
    }
  }, [song.id])

  // ==================== 初始化鼓采样（Kick / Snare）====================
  useEffect(() => {
    const kick = new Audio("/audio/KickBass.wav")
    const snare = new Audio("/audio/Snare.wav")
    kick.preload = "auto"
    snare.preload = "auto"
    kickSampleRef.current = kick
    snareSampleRef.current = snare
  }, [])

  // 🎵 监听音量变化
  useEffect(() => {
    if (bgMusicRef.current) {
      bgMusicRef.current.volume = bgMusicVolume
    }
  }, [bgMusicVolume])

  // 🎹 和弦音量（0-500%）同步到音频引擎
  useEffect(() => {
    setChordOutputGain(chordVolume)
  }, [chordVolume, setChordOutputGain])

  // ==================== 加载歌曲数据 ====================
  useEffect(() => {
    const loadSong = async () => {
      try {
        console.log(`🎵 开始加载歌曲: ${song.id}`)
        console.log('🔍 正在加载歌曲数据, song.id:', song.id) 
        // 查找歌曲文件名
        const songFileMap: Record<string, string> = {
          'qingtian': '晴天.json',
          'qingtian-drum': '晴天.json',
          'pingfanzhilu': '平凡之路.json',
        }

        const fileName = songFileMap[song.id]
        if (!fileName) {
          console.error(`❌ 未找到歌曲文件: ${song.id}`)
          return
        }

        // 加载原始歌曲数据（用于高级设置面板的和弦映射）
        // 🔥 添加缓存破坏参数，确保总是加载最新数据
        const response = await fetch(`/data/${fileName}?t=${Date.now()}`)
        if (response.ok) {
          const jsonData = await response.json()
          const parsedData = parseSongFile(jsonData)
          setSongData(parsedData)
        }

        const loadedTimeline = await loadV2SongTimeline(fileName)
        
        if (loadedTimeline) {
          // 🔥 关键修复：始终使用歌曲原始BPM，不使用全局settings.bpm
          // 因为settings.bpm是全局保存的，会跨歌曲污染（比如平凡之路84会影响晴天68）
          const targetBpm = loadedTimeline.bpm
          console.log(`📊 使用歌曲原始BPM: ${targetBpm}`)
          
          const recalculatedTimeline = recalculateTriggerTimes(
            loadedTimeline,
            targetBpm,
            loadedTimeline.bpm  // 原始BPM（从JSON读取）
          )
          
          // 🔥 同步更新 localSettings.bpm 为歌曲原始BPM，避免设置面板显示错误的BPM
          setLocalSettings(prev => ({
            ...prev,
            bpm: targetBpm
          }))
                  
          // 🔥 根据 inputMode 选择正确的和弦映射
          const activeChordMapping = settings.inputMode === 'keyboard'
            ? (settings.keyboardChordMapping || settings.chordMapping || {})
            : (settings.insoleChordMapping || settings.chordMapping || {})

          console.log(`🎮 当前输入模式: ${settings.inputMode}`)
          console.log(`🎹 使用的和弦映射:`, activeChordMapping)

          // 应用和弦映射（如果存在）
          if (Object.keys(activeChordMapping).length > 0) {
            console.log(`🔧 应用 ${settings.inputMode === 'keyboard' ? '键盘' : '鞋垫'}模式的自定义和弦映射...`)
            const customizedTimeline = applyChordMappingToTimeline(recalculatedTimeline, activeChordMapping)
            setTimeline(customizedTimeline)
            console.log(`✅ 歌曲加载成功（已应用${settings.inputMode === 'keyboard' ? '键盘' : '鞋垫'}模式映射）: ${song.title}`)
          } else {
            console.log(`✅ 歌曲加载成功（使用默认映射）: ${song.title}`)
            setTimeline(recalculatedTimeline) 
          }
          console.log(`   总时长: ${(loadedTimeline.duration / 1000).toFixed(1)}秒`)
          console.log(`   总事件数: ${loadedTimeline.totalEvents}`)
        } else {
          console.error(`❌ 加载歌曲失败: ${fileName}`)
        }
      } catch (error) {
        console.error('❌ 加载歌曲时出错:', error)
      }
    }

    loadSong()
  }, [song.id])

  // ==================== 初始化音频 ====================
  useEffect(() => {
    // 🔥 只在组件首次挂载时初始化，避免重复执行
    let mounted = true
    
    const initAudio = async () => {
      if (!mounted) return
      console.log('🎵 开始初始化音频...')
      const success = await initializeAudio()
      if (mounted) {
        setAudioInitialized(success)
      }
    }

    // 立即尝试初始化音频
    initAudio()

    const handleFirstInteraction = () => {
      initAudio()
    }

    // 如果初始化失败，监听用户交互后重试
    document.addEventListener('click', handleFirstInteraction, { once: true })
    document.addEventListener('keydown', handleFirstInteraction, { once: true })

    return () => {
      mounted = false
      document.removeEventListener('click', handleFirstInteraction)
      document.removeEventListener('keydown', handleFirstInteraction)
    }
  }, []) // 🔥 空依赖数组，只在组件挂载时执行一次

  // ==================== 节奏提示圆点循环（未开始播放时）====================
  useEffect(() => {
    if (isPlaying || !timeline) return

    const beatInterval = timeline.millisecondsPerBeat // BPM对应的毫秒数
    let startTime = performance.now()
    let expectedNextBeat = startTime + beatInterval
    let animationFrameId: number

    // 🔥 直接操作DOM，完全绕过React state更新，不受渲染影响
    const updateBeatDot = () => {
      const now = performance.now()
      
      if (now >= expectedNextBeat) {
        // 更新ref中的索引
        const oldIndex = beatDotIndexRef.current
        const newIndex = (oldIndex + 1) % 4
        beatDotIndexRef.current = newIndex
        
        // 🔥 直接操作DOM更新样式（零延迟）
        const elements = beatDotElementsRef.current
        if (elements[oldIndex]) {
          elements[oldIndex]!.className = 'w-4 h-4 rounded-full transition-all duration-150 bg-gray-600'
        }
        if (elements[newIndex]) {
          elements[newIndex]!.className = 'w-4 h-4 rounded-full transition-all duration-150 bg-gradient-to-r from-yellow-400 to-orange-400 scale-125 shadow-lg shadow-yellow-400/50'
        }
        
        // 计算下一个节拍点的时间（累积误差修正）
        expectedNextBeat += beatInterval
        
        // 如果已经严重落后，重置时间基准
        if (now - expectedNextBeat > beatInterval) {
          expectedNextBeat = now + beatInterval
        }
      }
      
      animationFrameId = requestAnimationFrame(updateBeatDot)
    }

    animationFrameId = requestAnimationFrame(updateBeatDot)

    return () => {
      cancelAnimationFrame(animationFrameId)
      // 清理：重置所有圆点样式
      beatDotElementsRef.current.forEach(el => {
        if (el) el.className = 'w-4 h-4 rounded-full transition-all duration-150 bg-gray-600'
      })
      beatDotIndexRef.current = 0
    }
  }, [isPlaying, timeline])

  // ==================== 点击开始后：背景音乐独立播放，监听时间触发倒计时 ====================
  useEffect(() => {
    if (!waitingForFirstInput || !timeline) return

    console.log('⏳ 开始游戏准备...')

    // 鼓版：录制完成后不再等待背景音乐推进，直接进入倒计时，保证用户录入loop连续感
    if (isDrumEdition) {
      const timerId = window.setTimeout(() => {
        setWaitingForFirstInput(false)
        setIsCountingDown(true)
      }, 300)
      return () => {
        window.clearTimeout(timerId)
      }
    }
    
    // 🎵 背景音乐从0s开始独立播放
    if (bgMusicRef.current) {
      bgMusicRef.current.currentTime = 0
      bgMusicRef.current.play().catch(err => {
        console.error('❌ 背景音乐播放失败:', err)
      })
      console.log('🎵 背景音乐从 0.0s 开始播放')
    }
    
    const beatInterval = timeline.millisecondsPerBeat
    const countdownDuration = (4 * beatInterval) / 1000 // 4拍倒计时总时长（秒）
    
    // 🔥 计算倒计时开始的时间点（第一个和弦前的4拍）
    const countdownStartTime = MUSIC_OFFSET - countdownDuration
    
    console.log(`🎵 第一个和弦时间: ${MUSIC_OFFSET.toFixed(3)}s`)
    console.log(`⏱️  倒计时时长: ${countdownDuration.toFixed(3)}s (${beatInterval.toFixed(0)}ms × 4拍)`)
    console.log(`🎬 倒计时开始时间: ${countdownStartTime.toFixed(3)}s`)
    
    // 🔥 监听背景音乐时间，到达倒计时开始时间时触发
    let animationFrameId: number
    let countdownStarted = false

    const checkMusicTime = () => {
      if (bgMusicRef.current && !countdownStarted) {
        const currentMusicTime = bgMusicRef.current.currentTime

        // 检查是否到达倒计时开始时间
        if (currentMusicTime >= countdownStartTime) {
          countdownStarted = true
          setWaitingForFirstInput(false)
          setIsCountingDown(true)
          console.log(`⏰ 背景音乐到达 ${currentMusicTime.toFixed(3)}s，开始倒计时！`)
          return // 停止检查
        }
      }

      animationFrameId = requestAnimationFrame(checkMusicTime)
    }

    animationFrameId = requestAnimationFrame(checkMusicTime)

    return () => {
      cancelAnimationFrame(animationFrameId)
    }
  }, [waitingForFirstInput, timeline, MUSIC_OFFSET, isDrumEdition])

  // ==================== 倒计时逻辑 ====================
  useEffect(() => {
    if (!isCountingDown || !timeline) return

    console.log('⏰ 倒计时开始！')

    const beatInterval = timeline.millisecondsPerBeat
    const countdownDuration = (4 * beatInterval) / 1000

    // 鼓版：在倒计时开始时再启动背景音乐，并从“倒计时起点”进入，减少相位错位
    if (isDrumEdition && bgMusicRef.current && bgMusicRef.current.paused) {
      const countdownStartMusicTime = Math.max(0, MUSIC_OFFSET - countdownDuration)
      bgMusicRef.current.currentTime = countdownStartMusicTime
      bgMusicRef.current.play().catch(err => {
        console.error('❌ 背景音乐播放失败:', err)
      })
      console.log(`🎵 鼓版倒计时启动背景音乐: ${countdownStartMusicTime.toFixed(3)}s`)
    }
    
    // 🔥 使用 requestAnimationFrame 实现高精度倒计时
    let startTime = performance.now()
    let expectedNextBeat = startTime + beatInterval
    let currentCount = 4
    let animationFrameId: number

    const updateCountdown = () => {
      const now = performance.now()
      
      if (now >= expectedNextBeat) {
        currentCount--
        
        if (currentCount > 0) {
          setCountdownNumber(currentCount)
          expectedNextBeat += beatInterval
        } else {
          // 🔥 倒计时完成，开始游戏判定
          setIsCountingDown(false)
          setIsPlaying(true)
          setHasGameStarted(true) // 标记游戏已开始
          drumLoopAnchorMusicTimeRef.current = MUSIC_OFFSET
          
          // 🔥 关键修复：强制同步背景音乐到精确的 MUSIC_OFFSET 位置
          if (bgMusicRef.current) {
            const actualMusicTime = bgMusicRef.current.currentTime
            console.log(`🎵 倒计时结束时，背景音乐实际位置: ${actualMusicTime.toFixed(3)}s`)
            console.log(`🎵 期望位置: ${MUSIC_OFFSET.toFixed(3)}s`)
            console.log(`🎵 偏差: ${(actualMusicTime - MUSIC_OFFSET).toFixed(3)}s`)
            
            // 强制同步到精确位置
            bgMusicRef.current.currentTime = MUSIC_OFFSET
            console.log(`✅ 已强制同步背景音乐到 ${MUSIC_OFFSET.toFixed(3)}s`)
          }
          
          // 计算第一个事件的时间作为游戏起始点
          const firstEvent = timeline.events[0]
          const gameStartTimeMs = firstEvent ? firstEvent.triggerTime : 0
          setCurrentTime(gameStartTimeMs / 1000) // 转换为秒
          
          console.log(`🎮 游戏开始！游戏时间设置为: ${(gameStartTimeMs / 1000).toFixed(2)}s`)
          
          setCountdownNumber(4) // 重置倒计时
          return // 停止动画循环
        }
      }
      
      animationFrameId = requestAnimationFrame(updateCountdown)
    }

    animationFrameId = requestAnimationFrame(updateCountdown)

    return () => {
      cancelAnimationFrame(animationFrameId)
    }
  }, [isCountingDown, timeline, isDrumEdition, MUSIC_OFFSET])

  // ==================== 游戏循环（与背景音乐同步）====================
  useEffect(() => {
    if (!isPlaying || !timeline) return

    console.log('🎮 游戏循环启动，当前时间:', currentTime.toFixed(2))

    // 🎵 如果背景音乐暂停了（通常是暂停后恢复），恢复播放
    // 注意：倒计时结束时，背景音乐应该已经在播放了，不需要再次play
    if (bgMusicRef.current && bgMusicRef.current.paused) {
      const musicTime = bgMusicRef.current.currentTime
      console.log(`▶️ 恢复背景音乐播放，当前位置: ${musicTime.toFixed(2)}s`)
      bgMusicRef.current.play().catch(err => {
        console.error('❌ 背景音乐恢复播放失败:', err)
      })
    }

    // 🔥 新逻辑：游戏时间完全跟随背景音乐
    const gameStartTime = performance.now()
    const initialGameTime = currentTime
    
    const interval = setInterval(() => {
      let newTime: number
      
      if (bgMusicRef.current && !bgMusicRef.current.paused) {
        // 🎵 有背景音乐：游戏时间 = 背景音乐时间 - 偏移量
        const musicTime = bgMusicRef.current.currentTime
        newTime = musicTime - MUSIC_OFFSET
        
        if (DEBUG_MODE) {
          console.log(`🎵 音乐: ${musicTime.toFixed(2)}s → 游戏: ${newTime.toFixed(2)}s`)
        }
      } else {
        // ⏱️ 无背景音乐：使用performance.now()独立推进
        const elapsedMs = performance.now() - gameStartTime
        newTime = initialGameTime + (elapsedMs / 1000)
      }
      
      setCurrentTime(newTime)
      currentTimeRef.current = newTime
      
      const lastEvent = timeline.events[timeline.events.length - 1]
      const gameEndTime = lastEvent ? lastEvent.triggerTime + (timeline.millisecondsPerBeat * 8) : timeline.duration
      
      // 检查是否游戏结束
      if (newTime * 1000 >= gameEndTime) {
        // 🎵 停止背景音乐
        if (bgMusicRef.current) {
          bgMusicRef.current.pause()
        }
        
        // 🔥 使用ref获取最新值，避免闭包问题
        const accuracy = timeline.totalEvents > 0
          ? Math.round((completedEventsRef.current.size / timeline.totalEvents) * 100)
          : 0

        const grade =
          accuracy >= 95 ? "SSS" :
          accuracy >= 90 ? "SS" :
          accuracy >= 85 ? "S" :
          accuracy >= 75 ? "A" :
          accuracy >= 65 ? "B" : "C"

        onGameComplete({
          score: scoreRef.current,
          accuracy,
          combo: maxComboRef.current,
          grade,
        })
        
        clearInterval(interval)
      }
    }, 50) // 每50ms更新一次（20fps）

    return () => {
      console.log('🎮 游戏循环清理')
      clearInterval(interval)
      // 暂停时暂停背景音乐
      if (bgMusicRef.current && !bgMusicRef.current.paused) {
        const musicTime = bgMusicRef.current.currentTime
        console.log(`⏸️ 暂停背景音乐，当前位置: ${musicTime.toFixed(2)}s`)
        bgMusicRef.current.pause()
      }
    }
  }, [isPlaying, timeline, onGameComplete])
  // 🔥 关键：只依赖 isPlaying 和 timeline，其他值用 ref 访问，避免无限循环！
  // 注意：不要把 hasGameStarted 放在依赖中，会导致游戏开始时重新执行循环！

  useEffect(() => {
    if (!audioInitialized || drumBufferLoadingRef.current) return

    const context = audioManager.getAudioContext()
    if (!context) return

    let cancelled = false
    drumBufferLoadingRef.current = true

    const loadBuffers = async () => {
      try {
        const [kickResponse, snareResponse] = await Promise.all([
          fetch("/audio/KickBass.wav"),
          fetch("/audio/Snare.wav"),
        ])
        if (!kickResponse.ok || !snareResponse.ok) {
          throw new Error("drum sample fetch failed")
        }

        const [kickArrayBuffer, snareArrayBuffer] = await Promise.all([
          kickResponse.arrayBuffer(),
          snareResponse.arrayBuffer(),
        ])

        const [kickBuffer, snareBuffer] = await Promise.all([
          context.decodeAudioData(kickArrayBuffer.slice(0)),
          context.decodeAudioData(snareArrayBuffer.slice(0)),
        ])

        if (!cancelled) {
          kickBufferRef.current = kickBuffer
          snareBufferRef.current = snareBuffer
        }
      } catch (error) {
        console.warn("⚠️ 鼓采样Buffer加载失败，回退HTMLAudio播放:", error)
      } finally {
        if (!cancelled) {
          drumBufferLoadingRef.current = false
        }
      }
    }

    void loadBuffers()

    return () => {
      cancelled = true
    }
  }, [audioInitialized, audioManager])

  const playDrumSample = useCallback(
    (drum: DrumSoundType, volume = 1, scheduledContextTime?: number) => {
      const context = audioManager.getAudioContext()
      const buffer = drum === "kick" ? kickBufferRef.current : snareBufferRef.current
      const safeVolume = Math.min(3.0, Math.max(0.02, 0.9 * volume * drumVolume))

      if (context && buffer) {
        const source = context.createBufferSource()
        const gainNode = context.createGain()
        gainNode.gain.value = safeVolume
        source.buffer = buffer
        source.connect(gainNode)
        gainNode.connect(context.destination)

        const startAt = scheduledContextTime && scheduledContextTime > context.currentTime
          ? scheduledContextTime
          : context.currentTime
        source.start(startAt)
        return
      }

      const template = drum === "kick" ? kickSampleRef.current : snareSampleRef.current
      if (!template) return
      const sample = template.cloneNode(true) as HTMLAudioElement
      sample.volume = Math.min(1, Math.max(0.02, safeVolume))
      void sample.play().catch(() => {})
    },
    [audioManager, drumVolume]
  )

  const primeAudioOnUserGesture = useCallback(async () => {
    try {
      // 1) 先确保 WebAudio 可用（和弦/鼓采样依赖）
      const initSuccess = audioInitialized ? true : await initializeAudio()
      if (initSuccess && !audioInitialized) {
        setAudioInitialized(true)
      }
      const context = audioManager.getAudioContext()
      if (context && context.state === "suspended") {
        await context.resume()
      }

      // 2) 预热背景音乐播放权限，避免后续异步 play 被浏览器拦截
      const bg = bgMusicRef.current
      if (bg) {
        const originalVolume = bg.volume
        if (bg.volume <= 0.001) bg.volume = 0.5
        bg.currentTime = Math.max(0, bg.currentTime || 0)
        await bg.play()
        bg.pause()
        bg.currentTime = 0
        bg.volume = originalVolume <= 0.001 ? 0.5 : originalVolume
      }
    } catch (error) {
      console.warn("⚠️ 音频预热失败（将继续尝试常规播放）:", error)
    }
  }, [audioInitialized, audioManager, initializeAudio])

  const startDrumPreparation = useCallback(() => {
    if (!timeline) return
    setRecordedDrumLoop([])
    setDrumPrepCurrentBeat(0)
    setDrumBeatStatuses(Array.from({ length: DRUM_PREP_BEATS }, () => "pending"))
    setDrumPrepStage("recording")
    setWaitingForFirstInput(false)
    drumLoopAnchorMusicTimeRef.current = null
    drumPrepTimeoutsRef.current.forEach((id) => window.clearTimeout(id))
    drumPrepTimeoutsRef.current = []
    drumPrepStartRef.current = performance.now()
    console.log("🥁 开始8拍录鼓（K=Kick, S=Snare）")
  }, [timeline])

  // ==================== 鼓提示调度（按BPM拍点触发）====================
  useEffect(() => {
    if (!isDrumEdition || drumPrepStage !== "recording" || !timeline) return

    const beatMs = timeline.millisecondsPerBeat
    const context = audioManager.getAudioContext()
    const baseContextTime = context ? context.currentTime + 0.02 : null
    const timeoutIds: number[] = []

    for (let beatIndex = 0; beatIndex < DRUM_PREP_BEATS; beatIndex += 1) {
      const promptDrum = DRUM_PROMPT_PATTERN[beatIndex]

      if (baseContextTime !== null) {
        playDrumSample(promptDrum, 0.35, baseContextTime + (beatIndex * beatMs) / 1000)
      }

      const timeoutId = window.setTimeout(() => {
        setDrumPrepCurrentBeat(beatIndex)
        if (baseContextTime === null) {
          playDrumSample(promptDrum, 0.35)
        }
      }, Math.round(beatIndex * beatMs))

      timeoutIds.push(timeoutId)
    }

    drumPrepTimeoutsRef.current = timeoutIds

    return () => {
      timeoutIds.forEach((id) => window.clearTimeout(id))
      drumPrepTimeoutsRef.current = []
    }
  }, [isDrumEdition, drumPrepStage, timeline, playDrumSample, audioManager])

  // ==================== 鼓预热录制计时（8拍）====================
  useEffect(() => {
    if (!isDrumEdition || drumPrepStage !== "recording" || !timeline) return

    const beatMs = timeline.millisecondsPerBeat
    const totalMs = beatMs * DRUM_PREP_BEATS
    let animationFrameId = 0

    const update = () => {
      const elapsedMs = performance.now() - drumPrepStartRef.current

      if (elapsedMs >= totalMs) {
        setDrumBeatStatuses((prev) => prev.map((status) => (status === "pending" ? "miss" : status)))
        setRecordedDrumLoop((prev) => quantizeDrumLoopEvents(prev, beatMs, DRUM_PREP_BEATS))
        setDrumPrepStage("ready")
        setWaitingForFirstInput(true)
        console.log("✅ 8拍录鼓完成，进入正式播放流程")
        return
      }

      animationFrameId = requestAnimationFrame(update)
    }

    animationFrameId = requestAnimationFrame(update)

    return () => {
      cancelAnimationFrame(animationFrameId)
    }
  }, [isDrumEdition, drumPrepStage, timeline])

  // ==================== 鼓预热录制输入（K / S）====================
  useEffect(() => {
    if (!isDrumEdition || drumPrepStage !== "recording" || !timeline) return

    const beatMs = timeline.millisecondsPerBeat
    const totalMs = beatMs * DRUM_PREP_BEATS

    const handleDrumPrepKeydown = (event: KeyboardEvent) => {
      const key = event.key.toUpperCase()
      if (key !== "K" && key !== "S") return
      if (event.repeat) return

      event.preventDefault()

      const drum: DrumSoundType = key === "K" ? "kick" : "snare"
      playDrumSample(drum)

      const elapsedMs = Math.max(0, Math.min(totalMs - 1, performance.now() - drumPrepStartRef.current))
      const rawBeat = elapsedMs / beatMs
      const floorBeat = Math.floor(rawBeat)
      const nearestBeat = Math.round(rawBeat)
      const floorIndex = Math.max(0, Math.min(DRUM_PREP_BEATS - 1, floorBeat))
      const nearestIndex = Math.max(0, Math.min(DRUM_PREP_BEATS - 1, nearestBeat))
      const snappedBeat =
        Math.abs(rawBeat - nearestBeat) <= DRUM_PROMPT_SNAP_WINDOW_RATIO ? nearestIndex : floorIndex
      const beatIndex = snappedBeat
      const expected = DRUM_PROMPT_PATTERN[beatIndex]

      setRecordedDrumLoop((prev) => {
        const next = [...prev, { timeMs: Math.round(elapsedMs), drum }]
        next.sort((a, b) => a.timeMs - b.timeMs)
        return next
      })

      setDrumBeatStatuses((prev) => {
        if (prev[beatIndex] === "hit") return prev
        const next = [...prev]
        next[beatIndex] = expected === drum ? "hit" : "miss"
        return next
      })
    }

    window.addEventListener("keydown", handleDrumPrepKeydown)
    return () => {
      window.removeEventListener("keydown", handleDrumPrepKeydown)
    }
  }, [isDrumEdition, drumPrepStage, timeline, playDrumSample])

  // ==================== 录制鼓 Loop 回放（录完即持续，贯穿准备/倒计时/演奏）====================
  useEffect(() => {
    const shouldPlayDrumLoop = isPlaying || waitingForFirstInput || isCountingDown
    if (!isDrumEdition || !shouldPlayDrumLoop || !timeline || recordedDrumLoop.length === 0) return

    const loopDurationMs = timeline.millisecondsPerBeat * DRUM_PREP_BEATS
    const lookAheadMs = 140
    const tickIntervalMs = 25
    const scheduledEventKeys = new Set<string>()
    let animationFrameId = 0

    const tick = () => {
      const bgMusic = bgMusicRef.current
      if (!bgMusic || bgMusic.paused) {
        animationFrameId = requestAnimationFrame(tick)
        return
      }

      if (drumLoopAnchorMusicTimeRef.current === null) {
        drumLoopAnchorMusicTimeRef.current = bgMusic.currentTime
      }

      const elapsedMs = Math.max(0, (bgMusic.currentTime - drumLoopAnchorMusicTimeRef.current) * 1000)
      const scheduleEndMs = elapsedMs + lookAheadMs
      const currentCycle = Math.floor(elapsedMs / loopDurationMs)
      const endCycle = Math.floor(scheduleEndMs / loopDurationMs)
      const context = audioManager.getAudioContext()
      const contextNow = context?.currentTime ?? 0

      for (let cycle = currentCycle; cycle <= endCycle; cycle += 1) {
        for (let eventIndex = 0; eventIndex < recordedDrumLoop.length; eventIndex += 1) {
          const event = recordedDrumLoop[eventIndex]
          const absoluteEventMs = cycle * loopDurationMs + Math.max(0, event.timeMs - DRUM_LOOP_ADVANCE_MS)
          if (absoluteEventMs < elapsedMs || absoluteEventMs > scheduleEndMs) continue

          const eventKey = `${cycle}-${eventIndex}`
          if (scheduledEventKeys.has(eventKey)) continue

          scheduledEventKeys.add(eventKey)
          const deltaSec = Math.max(0, (absoluteEventMs - elapsedMs) / 1000)
          const scheduledContextTime = context ? contextNow + deltaSec : undefined
          playDrumSample(event.drum, 0.95, scheduledContextTime)
        }
      }

      // 清理过期key，避免长时间游戏集合无上限增长
      const pruneBeforeCycle = currentCycle - 2
      for (const key of scheduledEventKeys) {
        const cycle = Number(key.split("-")[0])
        if (Number.isFinite(cycle) && cycle < pruneBeforeCycle) {
          scheduledEventKeys.delete(key)
        }
      }

      animationFrameId = requestAnimationFrame(tick)
    }

    const intervalId = window.setInterval(() => {
      animationFrameId = requestAnimationFrame(tick)
    }, tickIntervalMs)

    return () => {
      window.clearInterval(intervalId)
      cancelAnimationFrame(animationFrameId)
    }
  }, [isDrumEdition, isPlaying, waitingForFirstInput, isCountingDown, timeline, recordedDrumLoop, playDrumSample, audioManager])

  // 🔥 性能优化：使用ref存储completedEvents，避免频繁重建getCurrentEvent
  const completedEventsRef = useRef<Set<string>>(completedEvents)

  useEffect(() => {
    completedEventsRef.current = completedEvents
  }, [completedEvents])

  // ==================== 获取当前应该演奏的事件 ====================
  // 🔥 优化：移除currentTime和completedEvents依赖，改为在调用时动态获取
  const getCurrentEvent = useCallback((): V2GameEvent | null => {
    if (!timeline) return null

    const currentTimeMs = currentTimeRef.current * 1000  // 🔥 使用ref
    const lookAheadWindow = 5000  // 向前看5秒（允许提前演奏）
    const lookBehindWindow = 2000 // 向后容错2秒（允许延迟演奏）

    // 🔥 查找最近的未完成事件（优化：选择时间差最小的）
    let nearestEvent: V2GameEvent | null = null
    let minDistance = Infinity

    timeline.events.forEach((e) => {
      // 🔥 跳过已完成的事件和未映射的事件（skipJudgment为true）- 使用ref
      if (completedEventsRef.current.has(e.timeKey)) return
      if ((e as any).skipJudgment) return  // 跳过未映射的事件

      const timeDiff = e.triggerTime - currentTimeMs

      // 允许提前演奏（在事件前5秒内）或延迟演奏（事件后2秒内）
      if (timeDiff >= -lookBehindWindow && timeDiff <= lookAheadWindow) {
        const distance = Math.abs(timeDiff)
        if (distance < minDistance) {
          minDistance = distance
          nearestEvent = e
        }
      }
    })

    return nearestEvent
  }, [timeline]) // 🔥 只依赖timeline

  const resolveChordForSignal = useCallback((signal: number): string => {
    const event = getCurrentEvent()
    if (event?.chord) return event.chord
    return ['C', 'G', 'Am', 'F', 'Em', 'D'][signal - 1] || 'C'
  }, [getCurrentEvent])

  // ==================== 处理命中反馈 ====================
  const addHitFeedback = (accuracy: "perfect" | "good" | "miss") => {
    const feedback: HitFeedback = {
      id: `feedback-${Date.now()}-${Math.random()}`,
      accuracy,
      x: 50,
      y: 40,
      timestamp: Date.now()
    }
    // 🔥 限制最多同时显示5个feedback，避免内存堆积和渲染压力
    setHitFeedbacks(prev => {
      const updated = [...prev, feedback]
      return updated.length > 5 ? updated.slice(-5) : updated
    })
  }

  // 清理过期的反馈动画 - 🔥 降低清理频率，减少渲染
  useEffect(() => {
    const interval = setInterval(() => {
      setHitFeedbacks(prev => {
        const now = Date.now()
        const filtered = prev.filter(f => now - f.timestamp < 2000)
        // 只有真的有变化时才更新state，避免无效渲染
        return filtered.length !== prev.length ? filtered : prev
      })
    }, 500) // 从100ms改为500ms，减少5倍的渲染频率
    return () => clearInterval(interval)
  }, [])

  // ==================== 处理动作信号输入 ====================
  const handleActionSignal = useCallback((
    signal: number,
    source: 'keyboard' | 'device' = 'keyboard',
    options?: { skipSound?: boolean }
  ): boolean => {
    if (DEBUG_MODE) console.log(`🎮 handleActionSignal 被调用: signal=${signal}, source=${source}, audioInitialized=${audioInitialized}`)

    if (!timeline) {
      console.warn('⚠️ timeline 未加载，无法处理动作')
      return false
    }

    // 🔥 输入节流：同一个信号在50ms内只处理一次，避免疯狂按键时的性能问题
    const now = performance.now()
    const lastTime = lastSignalTimeRef.current.get(signal) || 0
    const timeSinceLastInput = now - lastTime
    
    if (timeSinceLastInput < 50) {
      // 太快了，忽略这次输入
      if (DEBUG_MODE) console.log(`⚠️ 输入太快，节流中 (间隔${timeSinceLastInput.toFixed(0)}ms)`)
      return false
    }
    
    // 记录本次输入时间
    lastSignalTimeRef.current.set(signal, now)

    // 🔥 【新增】过滤未配置的信号：只识别用户配置过的动作类型
    // 从 timeline 的和弦映射中收集所有活跃的信号值
    const activeSignals = new Set<number>()
    if (timeline.chordToSignalMap) {
      Object.values(timeline.chordToSignalMap).forEach(sig => {
        if (sig > 0) activeSignals.add(sig)
      })
    }

    // 如果输入的信号不在活跃信号集合中，直接忽略
    if (activeSignals.size > 0 && !activeSignals.has(signal)) {
      if (DEBUG_MODE) console.log(`⚠️ 信号${signal}未配置，忽略此输入`)
      return false // 不播放声音，不计分，不影响连击
    }

    const bpm = timeline.bpm || 120
    const beatDuration = 60 / bpm
    const chordDuration = Math.max(0.08, Math.min(6, beatDuration * 1.5 * chordSustain))

    // 🔥 第一步：立即播放声音（不管判定如何）
    const currentEvent = getCurrentEvent()
    const chordToPlay = resolveChordForSignal(signal)

    if (DEBUG_MODE) console.log(`🎵 准备播放和弦: ${chordToPlay}`)

    if (audioInitialized && !options?.skipSound) {
      // 🔥 使用ref获取最新combo值
      const volume = currentEvent ? Math.min(0.6, 0.3 + comboRef.current * 0.01) : 0.4
      if (DEBUG_MODE) console.log(`🎵 正在播放和弦: ${chordToPlay}, 音量: ${volume.toFixed(2)}, 时长: ${chordDuration.toFixed(2)}s`)
      playChord(chordToPlay, volume, chordDuration)
    } else if (!audioInitialized && !options?.skipSound) {
      console.error('❌ 音频未初始化！无法播放和弦')
    }

    // 🔥 第二步：进行判定（如果有匹配的事件）
    if (!currentEvent) {
      if (DEBUG_MODE) console.log(`🎹 无事件匹配，仅播放声音 (signal=${signal}, source=${source})`)
      return true // 不计分，不影响连击，也不触发任何state更新
    }

    const expectedSignal = currentEvent.actionSignal
    if (DEBUG_MODE) console.log(`🎮 输入检测: signal=${signal}, source=${source}, 期望=${expectedSignal}, 和弦=${currentEvent.chord}`)

    if (signal === expectedSignal) {
      // 正确命中 - 🔥 使用ref获取最新值
      const currentTimeMs = currentTimeRef.current * 1000
      const timeDiff = Math.abs(currentEvent.triggerTime - currentTimeMs)

      let accuracy: "perfect" | "good" | "miss"
      let points = 0

      if (timeDiff <= 400) {
        accuracy = "perfect"
        points = 100
      } else if (timeDiff <= 600) {
        accuracy = "good"
        points = 70
      } else {
        accuracy = "miss"
        points = 0
      }

      if (DEBUG_MODE) console.log(`✅ ${accuracy.toUpperCase()}! 时间差:${timeDiff}ms`)

      // 🔥 批量更新：合并多个setState到一个调度周期
      // 更新分数和连击
      setScore(prev => prev + points)
      setCombo(prev => {
        const newCombo = prev + 1
        setMaxCombo(max => Math.max(max, newCombo))
        return newCombo
      })

      // 标记为已完成
      setCompletedEvents(prev => new Set(prev).add(currentEvent.timeKey))

      addHitFeedback(accuracy)
    } else {
      // 🔥 按错了 - 但只有在有combo的情况下才更新，减少不必要的渲染
      if (DEBUG_MODE) console.log(`❌ MISS! 期望:${expectedSignal}, 实际:${signal}`)
      
      // 只有combo>0时才需要重置（避免重复渲染）
      if (comboRef.current > 0) {
        setCombo(0)
        addHitFeedback("miss")
      }
      // 如果combo已经是0，不触发任何state更新，避免无意义的重渲染
    }
    return true
  }, [timeline, audioInitialized, playChord, getCurrentEvent, resolveChordForSignal, chordSustain]) // 🔥 移除currentTime和combo依赖

  // 🔥 将 handleActionSignal 存储到 ref 中，供键盘/设备监听器使用
  useEffect(() => {
    handleActionSignalRef.current = handleActionSignal
  }, [handleActionSignal])

  // ==================== 键盘输入（仅键盘模式启用）====================
  useEffect(() => {
    // 🔥 先清理旧的监听器（如果存在）
    if (keyboardHandlerRef.current) {
      window.removeEventListener("keydown", keyboardHandlerRef.current)
      keyboardHandlerRef.current = null
    }
    if (keyboardKeyupHandlerRef.current) {
      window.removeEventListener("keyup", keyboardKeyupHandlerRef.current)
      keyboardKeyupHandlerRef.current = null
    }
    
    // 检查inputMode
    if (localSettings.inputMode !== 'keyboard') {
      if (DEBUG_MODE) console.log('⌨️ 键盘输入已禁用（当前模式：智能鞋垫）')
      stopAllChordHolds(0.08)
      return
    }

    if (DEBUG_MODE) console.log('⌨️ 键盘监听器正在注册...')

    // 🔥 使用自定义按键映射（使用localSettings）
    const mapping = localSettings.keyMapping || {
      tapLeft: 'Q',
      tapRight: 'W',
      stepLeft: 'E',
      stepRight: 'R',
      stompLeft: 'T',
      stompRight: 'Y',
    }

    const keyToSignalMap: Record<string, number> = {
      [mapping.tapLeft]: 1,    // 点左脚
      [mapping.tapRight]: 2,   // 点右脚
      [mapping.stepLeft]: 3,   // 踏左脚
      [mapping.stepRight]: 4,  // 踏右脚
      [mapping.stompLeft]: 5,  // 跺左脚
      [mapping.stompRight]: 6, // 跺右脚
    }

    const pressedKeys = new Set<string>()
    const holdIdMap = new Map<string, string>()

    const clearHoldForKey = (key: string) => {
      const holdId = holdIdMap.get(key)
      if (holdId) {
        stopChordHold(holdId, 0.08)
        holdIdMap.delete(key)
      }
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (isDrumEdition && drumPrepStage === "recording") return
      const key = e.key.toUpperCase()
      const signal = keyToSignalMap[key]
      if (!signal) return
      if (e.repeat || pressedKeys.has(key)) return

      pressedKeys.add(key)
      if (DEBUG_MODE) console.log(`⌨️ 键盘输入: ${e.key} → 信号${signal}`)
      setLastKeyboardSignal(signal)

      // 判定触发一次，但跳过一次性播放，避免后续延音二次起音
      const accepted = handleActionSignalRef.current
        ? handleActionSignalRef.current(signal, 'keyboard', { skipSound: true })
        : false

      if (accepted && audioInitialized) {
        const holdId = `kb-hold-${key}`
        const holdChord = resolveChordForSignal(signal)
        const holdVolume = Math.min(0.6, 0.3 + comboRef.current * 0.01)
        startChordHold(holdId, holdChord, holdVolume)
        holdIdMap.set(key, holdId)

        if (DEBUG_MODE) console.log(`🎼 按下即延音: key=${key}, chord=${holdChord}`)
      }
    }

    const handleKeyUp = (e: KeyboardEvent) => {
      const key = e.key.toUpperCase()
      if (!pressedKeys.has(key)) return
      pressedKeys.delete(key)
      clearHoldForKey(key)
    }

    // 保存到 ref 并注册
    keyboardHandlerRef.current = handleKeyDown
    keyboardKeyupHandlerRef.current = handleKeyUp
    window.addEventListener("keydown", handleKeyDown)
    window.addEventListener("keyup", handleKeyUp)
    if (DEBUG_MODE) console.log('✅ 键盘监听器已注册')
    
    return () => {
      // 清理所有按住状态和延音
      Array.from(holdIdMap.keys()).forEach((key) => clearHoldForKey(key))
      pressedKeys.clear()

      if (keyboardHandlerRef.current) {
        window.removeEventListener("keydown", keyboardHandlerRef.current)
        keyboardHandlerRef.current = null
      }
      if (keyboardKeyupHandlerRef.current) {
        window.removeEventListener("keyup", keyboardKeyupHandlerRef.current)
        keyboardKeyupHandlerRef.current = null
      }
      stopAllChordHolds(0.08)
    }
  }, [localSettings.inputMode, localSettings.keyMapping, timeline, audioInitialized, resolveChordForSignal, isDrumEdition, drumPrepStage]) 
  // 🔥 添加 timeline 依赖，确保 timeline 加载后重新注册监听器

  // ==================== 设备输入（仅智能鞋垫模式启用）====================
  // 🔥 性能优化：使用直接回调（零延迟模式，像架子鼓一样）
  useEffect(() => {
    if (typeof window === 'undefined') return
    if (localSettings.inputMode !== 'insole') {
      if (DEBUG_MODE) console.log('👟 鞋垫模式未启用，跳过直接回调注册')
      return
    }

    if (DEBUG_MODE) console.log('🚀 注册鞋垫直接回调（零延迟模式 - 和弦游戏）')

    // 🔥 注册直接回调函数（绕过React状态更新）
    registerDirectActionCallback((action) => {
      // 防止重复处理
      if (action.id === lastProcessedActionId.current) return
      lastProcessedActionId.current = action.id

      if (action.data.signal === 0) return

      // 🔥 使用 ref 中的最新 handleActionSignal，避免闭包问题
      if (handleActionSignalRef.current) {
        handleActionSignalRef.current(action.data.signal, 'device')
      }
    })

    return () => {
      if (DEBUG_MODE) console.log('🔄 注销鞋垫直接回调（和弦游戏）')
      registerDirectActionCallback(null)
    }
  }, [localSettings.inputMode])
  // 🔥 只依赖inputMode，其他函数引用保持稳定

  // ==================== 计算当前应该高亮的信号 ====================
  const expectedSignal = getCurrentEvent()?.actionSignal || null

  // 注：歌词显示逻辑已移至 LyricsDisplay 组件

  // 🎵 根据背景音乐计算进度（如果有背景音乐的话）
  const lastEvent = timeline?.events[timeline.events.length - 1]
  const gameEndTime = lastEvent ? lastEvent.triggerTime + ((timeline?.millisecondsPerBeat || 500) * 8) : (timeline?.duration || 1)
  
  // 如果有背景音乐，使用音乐进度；否则使用游戏时间
  const progress = (() => {
    if (bgMusicRef.current && bgMusicRef.current.duration > 0) {
      // 背景音乐进度
      const musicCurrentTime = bgMusicRef.current.currentTime
      const musicDuration = bgMusicRef.current.duration
      return (musicCurrentTime / musicDuration) * 100
    } else {
      // 游戏时间进度（无背景音乐时的默认逻辑）
      return timeline ? (currentTime * 1000 / gameEndTime) * 100 : 0
    }
  })()

  const drumCurrentPrompt = DRUM_PROMPT_PATTERN[drumPrepCurrentBeat]
  const drumCurrentPromptKey = drumCurrentPrompt === "kick" ? "K" : "S"
  const drumCurrentPromptLabel = drumCurrentPrompt === "kick" ? "Kick" : "Snare"

  return (
    <div className="h-screen flex flex-col bg-gradient-to-br from-slate-900 via-blue-900 to-slate-900 text-white overflow-hidden relative">
      {/* Background Effects */}
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,_var(--tw-gradient-stops))] from-blue-600/20 via-transparent to-transparent"></div>

      {/* Header */}
      <div className="relative z-10 bg-black/40 backdrop-blur-md border-b border-white/10">
        <div className="container mx-auto px-4 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <Button variant="ghost" size="sm" onClick={onBack} className="text-white hover:bg-white/20">
                <ArrowLeft className="h-5 w-5" />
              </Button>
              <div className="text-lg font-semibold">{song.title}</div>
            </div>

            <div className="flex items-center gap-4">
              <div className="flex items-center gap-3 text-sm">
                <div className="bg-blue-500/20 px-3 py-1 rounded-full border border-blue-500/30">
                  {timeline?.bpm || song.bpm} BPM
                </div>
              </div>
              {/* 🔥 暂停/播放按钮（只在游戏开始后显示）*/}
              {hasGameStarted && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    const newIsPlaying = !isPlaying
                    console.log(`🎮 用户点击${newIsPlaying ? '恢复' : '暂停'}按钮`)
                    console.log(`  当前游戏时间: ${currentTime.toFixed(2)}s`)
                    if (bgMusicRef.current) {
                      console.log(`  背景音乐位置: ${bgMusicRef.current.currentTime.toFixed(2)}s`)
                    }
                    // 只改变状态，让游戏循环统一处理背景音乐
                    setIsPlaying(newIsPlaying)
                  }}
                  className="text-white hover:bg-white/20"
                >
                  {isPlaying ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}
                </Button>
              )}
              {/* 🔥 高级设置按钮 */}
              <Dialog open={showSettings} onOpenChange={setShowSettings}>
                <DialogTrigger asChild>
                  <Button variant="ghost" size="sm" className="text-white hover:bg-white/20">
                    <Settings className="h-5 w-5" />
                  </Button>
                </DialogTrigger>
                <DialogContent className="sm:max-w-[800px] bg-gray-900 text-white border-gray-700 max-h-[85vh] overflow-y-auto">
                  <DialogHeader>
                    <DialogTitle>游戏设置</DialogTitle>
                  </DialogHeader>

                  {/* 🎵 背景音乐音量控制（仅《平凡之路》显示）*/}
                  {song.id === 'pingfanzhilu' && (
                    <div className="space-y-4 pb-6 border-b border-gray-700">
                      <div className="flex items-center justify-between">
                        <label className="text-sm font-medium">背景音乐音量</label>
                        <span className="text-sm text-gray-400">{Math.round(bgMusicVolume * 100)}%</span>
                      </div>
                      <Slider
                        value={[bgMusicVolume * 100]}
                        min={0}
                        max={100}
                        step={1}
                        onValueChange={(value) => {
                          const newVolume = value[0] / 100
                          setBgMusicVolume(newVolume)
                          setLocalSettings({
                            ...localSettings,
                            bgMusicVolume: newVolume
                          })
                        }}
                        className="w-full"
                      />
                      <p className="text-xs text-gray-500">
                        调节《平凡之路》原曲的播放音量，设置会自动保存
                      </p>
                    </div>
                  )}

                  {/* 🎹 和弦音量控制（采样音色） */}
                  <div className="space-y-4 py-6 border-b border-gray-700">
                    <div className="flex items-center justify-between">
                      <label className="text-sm font-medium">和弦音量</label>
                      <span className="text-sm text-gray-400">{Math.round(chordVolume * 100)}%</span>
                    </div>
                    <Slider
                      value={[chordVolume * 100]}
                      min={0}
                      max={500}
                      step={5}
                      onValueChange={(value) => {
                        const newVolume = value[0] / 100
                        setChordVolume(newVolume)
                        setLocalSettings({
                          ...localSettings,
                          chordVolume: newVolume
                        })
                      }}
                      className="w-full"
                    />
                    <p className="text-xs text-gray-500">
                      调节和弦采样音量倍率，最高可放大到 500%
                    </p>
                  </div>

                  {/* 🥁 鼓音量控制（Kick/Snare，主要用于鼓版） */}
                  <div className="space-y-4 py-6 border-b border-gray-700">
                    <div className="flex items-center justify-between">
                      <label className="text-sm font-medium">鼓音量</label>
                      <span className="text-sm text-gray-400">{Math.round(drumVolume * 100)}%</span>
                    </div>
                    <Slider
                      value={[drumVolume * 100]}
                      min={0}
                      max={300}
                      step={5}
                      onValueChange={(value) => {
                        const newVolume = value[0] / 100
                        setDrumVolume(newVolume)
                        setLocalSettings({
                          ...localSettings,
                          drumVolume: newVolume
                        })
                      }}
                      className="w-full"
                    />
                    <p className="text-xs text-gray-500">
                      调节 Kick/Snare 的音量倍率，最高可放大到 300%
                    </p>
                  </div>

                  {/* 🎼 和弦延音控制 */}
                  <div className="space-y-4 py-6 border-b border-gray-700">
                    <div className="flex items-center justify-between">
                      <label className="text-sm font-medium">和弦延音</label>
                      <span className="text-sm text-gray-400">{Math.round(chordSustain * 100)}%</span>
                    </div>
                    <Slider
                      value={[chordSustain * 100]}
                      min={30}
                      max={300}
                      step={5}
                      onValueChange={(value) => {
                        const newSustain = value[0] / 100
                        setChordSustain(newSustain)
                        setLocalSettings({
                          ...localSettings,
                          chordSustain: newSustain
                        })
                      }}
                      className="w-full"
                    />
                    <p className="text-xs text-gray-500">
                      调节和弦触发后的延音时长倍率（30% ~ 300%）
                    </p>
                  </div>

                  {/* 使用新的 AdvancedSettingsPanel 组件 */}
                  <AdvancedSettingsPanel
                    config={{
                      key: localSettings.key,
                      bpm: localSettings.bpm,
                      lyricsScrollSpeed: localSettings.lyricsScrollSpeed,
                      chordMode: localSettings.chordMode,
                      includeDrums: localSettings.includeDrums,
                      includeBass: localSettings.includeBass,
                      inputMode: localSettings.inputMode,
                      keyMapping: localSettings.keyMapping || {
                        tapLeft: 'Q',
                        tapRight: 'W',
                        stepLeft: 'E',
                        stepRight: 'R',
                        stompLeft: 'T',
                        stompRight: 'Y',
                      },
                      footPressureThreshold: localSettings.pressureThresholds?.footPressureThreshold || 500,
                      heelPressureThreshold: localSettings.pressureThresholds?.heelPressureThreshold || 500,
                      stepPressureThreshold: localSettings.pressureThresholds?.stepPressureThreshold || 500,
                      keyboardChordMapping: localSettings.keyboardChordMapping || {},
                      insoleChordMapping: localSettings.insoleChordMapping || {},
                    }}
                    songData={songData}
                    onChange={(newConfig) => {
                      setLocalSettings({
                        ...localSettings,
                        key: newConfig.key,
                        bpm: newConfig.bpm,
                        lyricsScrollSpeed: newConfig.lyricsScrollSpeed,
                        chordMode: newConfig.chordMode,
                        includeDrums: newConfig.includeDrums,
                        includeBass: newConfig.includeBass,
                        inputMode: newConfig.inputMode,
                        keyMapping: newConfig.keyMapping,
                        pressureThresholds: {
                          footPressureThreshold: newConfig.footPressureThreshold,
                          heelPressureThreshold: newConfig.heelPressureThreshold,
                          stepPressureThreshold: newConfig.stepPressureThreshold,
                        },
                        keyboardChordMapping: newConfig.keyboardChordMapping,
                        insoleChordMapping: newConfig.insoleChordMapping,
                      })
                    }}
                    showKeyFinder={false}
                    showRhythmPattern={false}
                    showEffects={false}
                  />

                  <div className="flex justify-end space-x-2 mt-6">
                    <Button variant="outline" onClick={() => setShowSettings(false)}>
                      取消
                    </Button>
                    <Button onClick={async () => {
                      console.log('🔧 开始应用设置...')
                      console.log('📊 当前设置:', {
                        'timeline.bpm': timeline?.bpm,
                        'localSettings.bpm': localSettings.bpm,
                        'settings.bpm': settings.bpm
                      })

                      // 1. 保存和弦映射到 localStorage（按歌曲）
                      saveChordConfig(song.id, {
                        keyMapping: localSettings.keyMapping || {
                          tapLeft: 'Q',
                          tapRight: 'W',
                          stepLeft: 'E',
                          stepRight: 'R',
                          stompLeft: 'T',
                          stompRight: 'Y',
                        },
                        chordMapping: localSettings.keyboardChordMapping || {},
                        keyboardChordMapping: localSettings.keyboardChordMapping || {},
                        insoleChordMapping: localSettings.insoleChordMapping || {},
                      })
                      console.log('✅ 和弦映射已保存到 localStorage')

                      // 2. 保存通用游戏设置到 localStorage（全局）
                      // 🔥 注意：不保存BPM，因为每首歌的BPM应该独立，不应该跨歌曲污染
                      saveGameSettings({
                        inputMode: localSettings.inputMode,
                        // bpm: localSettings.bpm,  // 🔥 移除：不保存BPM到全局设置
                        footPressureThreshold: localSettings.pressureThresholds?.footPressureThreshold || 500,
                        heelPressureThreshold: localSettings.pressureThresholds?.heelPressureThreshold || 500,
                        stepPressureThreshold: localSettings.pressureThresholds?.stepPressureThreshold || 500,
                        includeDrums: localSettings.includeDrums,
                        includeBass: localSettings.includeBass,
                        bgMusicVolume: localSettings.bgMusicVolume ?? bgMusicVolume,  // 🎵 保存背景音乐音量
                        drumVolume: localSettings.drumVolume ?? drumVolume,            // 🥁 保存鼓音量倍率
                        chordVolume: localSettings.chordVolume ?? chordVolume,         // 🎹 保存和弦音量倍率
                        chordSustain: localSettings.chordSustain ?? chordSustain,      // 🎼 保存和弦延音倍率
                        lyricsScrollSpeed: localSettings.lyricsScrollSpeed,
                        chordMode: localSettings.chordMode,
                        keyMapping: localSettings.keyMapping || {
                          tapLeft: 'Q',
                          tapRight: 'W',
                          stepLeft: 'E',
                          stepRight: 'R',
                          stompLeft: 'T',
                          stompRight: 'Y',
                        },
                      })
                      console.log('✅ 游戏设置已保存到 localStorage')

                      // 3. 更新压力阈值到 DeviceContext
                      if (localSettings.inputMode === 'insole') {
                        setPressureThresholds({
                          footPressureThreshold: localSettings.pressureThresholds?.footPressureThreshold || 500,
                          heelPressureThreshold: localSettings.pressureThresholds?.heelPressureThreshold || 500,
                          stepPressureThreshold: localSettings.pressureThresholds?.stepPressureThreshold || 500,
                        })
                        console.log('✅ 压力阈值已更新')
                      }

                      // 4. 检查是否需要重新加载 timeline（和弦映射改变）
                      // 🔥 移除BPM检查：不允许用户修改BPM，始终使用歌曲原始BPM
                      const bpmChanged = false  // localSettings.bpm !== timeline?.bpm
                      const chordMappingChanged =
                        JSON.stringify(localSettings.keyboardChordMapping) !== JSON.stringify(settings.keyboardChordMapping) ||
                        JSON.stringify(localSettings.insoleChordMapping) !== JSON.stringify(settings.insoleChordMapping)

                      console.log('🔍 检查是否需要重新加载timeline:', {
                        bpmChanged,
                        chordMappingChanged,
                        'localSettings.bpm': localSettings.bpm,
                        'timeline?.bpm': timeline?.bpm
                      })

                      if (bpmChanged || chordMappingChanged) {
                        console.log('🔄 需要重新加载timeline...')

                        const songFileMap: Record<string, string> = {
                          'qingtian': '晴天.json',
                          'qingtian-drum': '晴天.json',
                          'pingfanzhilu': '平凡之路.json',
                        }
                        const fileName = songFileMap[song.id]

                        if (fileName) {
                          const loadedTimeline = await loadV2SongTimeline(fileName)

                          if (loadedTimeline) {
                            const recalculatedTimeline = recalculateTriggerTimes(
                              loadedTimeline,
                              localSettings.bpm,
                              loadedTimeline.bpm  // 原始BPM
                            )

                            // 应用和弦映射
                            const activeChordMapping = localSettings.inputMode === 'keyboard'
                              ? (localSettings.keyboardChordMapping || {})
                              : (localSettings.insoleChordMapping || {})

                            if (Object.keys(activeChordMapping).length > 0) {
                              const customizedTimeline = applyChordMappingToTimeline(recalculatedTimeline, activeChordMapping)
                              setTimeline(customizedTimeline)
                              console.log('✅ Timeline 已重新加载并应用和弦映射')
                              console.log('📊 新timeline信息:', {
                                bpm: customizedTimeline.bpm,
                                millisecondsPerBeat: customizedTimeline.millisecondsPerBeat,
                                duration: customizedTimeline.duration,
                                totalEvents: customizedTimeline.totalEvents
                              })
                            } else {
                              setTimeline(recalculatedTimeline)
                              console.log('✅ Timeline 已重新加载（使用默认映射）')
                              console.log('📊 新timeline信息:', {
                                bpm: recalculatedTimeline.bpm,
                                millisecondsPerBeat: recalculatedTimeline.millisecondsPerBeat,
                                duration: recalculatedTimeline.duration,
                                totalEvents: recalculatedTimeline.totalEvents
                              })
                            }
                          }
                        }
                      } else {
                        console.log('⏭️ 无需重新加载timeline（BPM和和弦映射均未改变）')
                      }

                      setShowSettings(false)
                      console.log('✅ 所有设置已应用')
                    }}>
                      应用设置
                    </Button>
                  </div>
                </DialogContent>
              </Dialog>
            </div>
          </div>
        </div>
      </div>

      {/* Status Bar */}
      <div className="relative z-10 bg-black/20 backdrop-blur-sm border-b border-white/5">
        <div className="container mx-auto px-4 py-3">
          <div className="flex items-center justify-between gap-6">
            {/* 左侧：分数和连击 */}
            <div className="flex items-center gap-6 flex-shrink-0">
              <div className="text-center">
                <div className="text-2xl font-bold text-yellow-400">{score.toLocaleString()}</div>
                <div className="text-xs text-gray-400">分数</div>
              </div>
              {combo > 0 && (
                <div className="text-center">
                  <div className={`text-2xl font-bold ${combo > 10 ? 'text-orange-400 animate-pulse' : 'text-blue-400'}`}>
                    {combo}
                  </div>
                  <div className="text-xs text-gray-400">连击</div>
                </div>
              )}
            </div>

            {/* 中间：进度条 */}
            <div className="flex-1 min-w-0 px-4">
              <div className="w-full h-1 bg-white/10 rounded-full overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-blue-500 to-purple-500 transition-all duration-100"
                  style={{ width: `${progress}%` }}
                />
              </div>
              <div className="flex justify-between text-xs text-gray-400 mt-1">
                <span>
                  {bgMusicRef.current && bgMusicRef.current.duration > 0
                    ? `${Math.floor(bgMusicRef.current.currentTime / 60)}:${(Math.floor(bgMusicRef.current.currentTime) % 60).toString().padStart(2, '0')}`
                    : `${Math.floor(currentTime / 60)}:${(Math.floor(currentTime) % 60).toString().padStart(2, '0')}`
                  }
                </span>
                <span>
                  {bgMusicRef.current && bgMusicRef.current.duration > 0
                    ? `${Math.floor(bgMusicRef.current.duration / 60)}:${(Math.floor(bgMusicRef.current.duration) % 60).toString().padStart(2, '0')}`
                    : `${timeline ? Math.floor(timeline.duration / 60000) : 0}:${timeline ? (Math.floor(timeline.duration / 1000) % 60).toString().padStart(2, '0') : '00'}`
                  }
                </span>
              </div>
            </div>

            {/* 右侧：音频状态指示器 */}
            <div className="flex items-center gap-3 flex-shrink-0">
              {audioInitialized && (
                <div className="w-2 h-2 bg-green-400 rounded-full animate-pulse"></div>
              )}
            </div>
          </div>
        </div>
      </div>


      {/* Lyrics Display */}
      <div className="relative z-10 flex-1 overflow-hidden">
        <LyricsDisplay
          timeline={timeline}
          currentTime={currentTime}
          scrollSpeed={localSettings.lyricsScrollSpeed}
          inputMode={localSettings.inputMode}
          keyMapping={localSettings.keyMapping}
          chordMapping={localSettings.inputMode === 'keyboard' 
          ? (localSettings.keyboardChordMapping || {})
          : (localSettings.insoleChordMapping || {})}
        />

        {/* 🔥 进度条下方的开始按钮和倒计时（不遮挡歌词）*/}
        {/* 🔥 只在游戏未开始时显示覆盖层，暂停时不显示（用右上角按钮控制）*/}
        {!isPlaying && !hasGameStarted && !(isDrumEdition && drumPrepStage === "recording") && (
          <div className="absolute top-0 left-0 right-0 flex flex-col items-center justify-center z-50 pt-8 gap-6">
            {isCountingDown ? (
              // 倒计时数字
              <div className="text-9xl font-bold text-white animate-pulse">
                <div className="relative">
                  <div className="absolute inset-0 blur-2xl bg-gradient-to-r from-blue-500 to-purple-500 opacity-50"></div>
                  <div className="relative text-transparent bg-clip-text bg-gradient-to-r from-blue-400 to-purple-400 drop-shadow-2xl">
                    {countdownNumber}
                  </div>
                </div>
              </div>
            ) : waitingForFirstInput ? (
              // 等待第一次按键提示
              <div className="text-4xl font-bold text-white animate-pulse">
                <div className="relative">
                  <div className="absolute inset-0 blur-xl bg-gradient-to-r from-green-500 to-blue-500 opacity-50"></div>
                  <div className="relative text-transparent bg-clip-text bg-gradient-to-r from-green-400 to-blue-400 drop-shadow-2xl">
                    准备开始...
                  </div>
                </div>
                <div className="text-base text-gray-300 text-center mt-4">
                  {isDrumEdition ? "鼓loop录制完成，背景音乐与倒计时即将开始" : "背景音乐已开始播放，倒计时即将开始"}
                </div>
              </div>
            ) : (
              // 开始播放按钮 + 节奏提示
              <>
                <Button
                  onClick={async () => {
                    await primeAudioOnUserGesture()
                    if (isDrumEdition) {
                      startDrumPreparation()
                    } else {
                      setWaitingForFirstInput(true)
                    }
                  }}
                  className="px-8 py-6 text-2xl font-bold rounded-full bg-gradient-to-r from-blue-500 to-purple-500 hover:from-blue-600 hover:to-purple-600 transition-all duration-300 shadow-2xl hover:shadow-blue-500/50 hover:scale-110"
                >
                  <Play className="h-8 w-8 mr-2" />
                  {isDrumEdition ? "开始录鼓（8拍）" : "开始播放"}
                </Button>

                {/* 🔥 节奏提示圆点和文字 */}
                <div className="flex flex-col items-center gap-3">
                  {/* 四个圆点 */}
                  <div className="flex items-center gap-4">
                    {[0, 1, 2, 3].map((index) => (
                      <div
                        key={index}
                        ref={el => { beatDotElementsRef.current[index] = el }}
                        className={`
                          w-4 h-4 rounded-full transition-all duration-150
                          ${index === 0 ? 'bg-gradient-to-r from-yellow-400 to-orange-400 scale-125 shadow-lg shadow-yellow-400/50' : 'bg-gray-600'}
                        `}
                      />
                    ))}
                  </div>
                  
                  {/* 文字提示 */}
                  <div className="text-sm text-gray-400">
                    本首歌 BPM: <span className="text-blue-400 font-semibold">{timeline?.bpm || song.bpm}</span>，光点随节奏闪动
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {!isPlaying && !hasGameStarted && isDrumEdition && drumPrepStage === "recording" && (
          <div className="absolute top-0 left-0 right-0 flex flex-col items-center z-50 pt-8 gap-5">
            <div className="px-6 py-4 rounded-2xl bg-black/55 border border-cyan-400/40 backdrop-blur-md text-center">
              <div className="text-sm text-cyan-300 tracking-wide">8拍录鼓中（会循环贯穿全曲）</div>
              <div className="mt-2 text-2xl font-bold text-white">
                当前提示：
                <span className="ml-2 text-yellow-300">{drumCurrentPromptLabel}</span>
                <span className="ml-2 text-cyan-300">按 {drumCurrentPromptKey}</span>
              </div>
              <div className="mt-2 text-xs text-gray-300">K = Kick，S = Snare</div>
            </div>

            <div className="flex items-center gap-2">
              {DRUM_PROMPT_PATTERN.map((prompt, index) => {
                const status = drumBeatStatuses[index]
                const isCurrent = index === drumPrepCurrentBeat
                const promptKey = prompt === "kick" ? "K" : "S"
                const baseClass =
                  status === "hit"
                    ? "bg-emerald-500/35 border-emerald-300 text-emerald-100"
                    : status === "miss"
                      ? "bg-rose-500/30 border-rose-300 text-rose-100"
                      : "bg-slate-700/45 border-slate-300/30 text-slate-100"

                return (
                  <div
                    key={`drum-beat-${index}`}
                    className={`w-10 h-10 rounded-md border text-sm font-semibold flex items-center justify-center transition-all ${baseClass} ${isCurrent ? "scale-110 shadow-lg shadow-cyan-400/30" : ""}`}
                  >
                    {promptKey}
                  </div>
                )
              })}
            </div>
          </div>
        )}
      </div>

      {/* Hit Feedback */}
      <div className="absolute inset-0 pointer-events-none z-30">
        {hitFeedbacks.map((feedback) => {
          const age = Date.now() - feedback.timestamp
          const opacity = Math.max(0, 1 - age / 1500)

          const config = {
            perfect: { text: "PERFECT", color: "text-yellow-200", bgColor: "bg-gradient-to-r from-yellow-400 to-orange-400" },
            good: { text: "GOOD", color: "text-green-200", bgColor: "bg-gradient-to-r from-green-400 to-emerald-400" },
            miss: { text: "MISS", color: "text-red-200", bgColor: "bg-gradient-to-r from-red-400 to-rose-400" }
          }[feedback.accuracy]

          return (
            <div
              key={feedback.id}
              className="absolute z-30 pointer-events-none"
              style={{
                left: `${feedback.x}%`,
                top: `${feedback.y}%`,
                opacity,
                transform: `translate(-50%, -50%) translateY(${-age/25}px)`
              }}
            >
              <div className={`px-4 py-2 rounded-full font-bold text-lg ${config.bgColor} ${config.color}`}>
                {config.text}
              </div>
            </div>
          )
        })}
      </div>

      {/* Foot Feedback - 脚部输入反馈 */}
    </div>
  )
}
