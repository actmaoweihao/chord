"use client"

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { GameScreenV2 } from "@/components/game-screen-v2"
import { ResultScreen } from "@/components/result-screen"
import { SongSetupScreen } from "@/components/song-setup-screen"
import { PerformanceDjMode } from "@/components/performance-dj-mode"
import { DeviceProvider, useDevice } from "@/contexts/DeviceContext"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { AlertCircle } from "lucide-react"
import { useEscapeShortcut } from "@/hooks/use-escape-shortcut"
import { useSpaceShortcut } from "@/hooks/use-space-shortcut"
import { loadSongList } from "@/lib/songData"
import { getDefaultSettings, loadGameSettings } from "@/lib/settingsStorage"
import type { ChordMappingConfig } from "@/types/chord-mapping"
import styles from "./page.module.css"

const CATS = [
  { key: "drum", label: "敲鼓小猫", src: "/start/cats/drum-cat.mp4", position: styles.catTopLeft },
  { key: "guitar", label: "弹吉他小猫", src: "/start/cats/guitar-cat.mp4", position: styles.catTopRight },
  { key: "piano", label: "弹钢琴小猫", src: "/start/cats/piano-cat.mp4", position: styles.catBottomLeft },
  { key: "sing", label: "唱歌小猫", src: "/start/cats/sing-cat.mp4", position: styles.catBottomRight },
]

const NOTES = [
  { key: "n1", symbol: "♪", position: styles.noteOne },
  { key: "n2", symbol: "♫", position: styles.noteTwo },
  { key: "n3", symbol: "♬", position: styles.noteThree },
  { key: "n4", symbol: "♪", position: styles.noteFour },
  { key: "n5", symbol: "𝄞", position: styles.noteFive },
  { key: "n6", symbol: "♩", position: styles.noteSix },
]

const PLAY_NOTES = [
  { key: "pn1", symbol: "♪", position: styles.playNoteOne },
  { key: "pn2", symbol: "♫", position: styles.playNoteTwo },
  { key: "pn3", symbol: "𝄞", position: styles.playNoteThree },
  { key: "pn4", symbol: "♪", position: styles.playNoteFour },
  { key: "pn5", symbol: "♫", position: styles.playNoteFive },
]

export type Song = {
  id: string
  title: string
  artist: string
  bpm: number
  key: string
  chords: string[]
  duration: number
  difficulty: "easy" | "medium" | "hard"
  coverImage: string
}

export type GameState = "library" | "setup" | "playing" | "results"

export type GameSettings = {
  key: string
  bpm: number
  includeDrums: boolean
  includeBass: boolean
  bgMusicVolume?: number  // 🎵 背景音乐音量 (0-1)
  drumVolume?: number     // 🥁 鼓音量倍率 (0-3 => 0%-300%)
  chordVolume?: number    // 🎹 和弦音量倍率 (0-5 => 0%-500%)
  chordSustain?: number   // 🎼 和弦延音倍率 (0.3-3 => 30%-300%)
  lyricsScrollSpeed: number // 歌词滚动速度 (0.5-3.0)
  chordMode: "auto" | "manual" // 和弦模式：自动/手动
  inputMode: "insole" | "keyboard" // 输入模式：智能鞋垫/键盘
  pressureThresholds?: {
    footPressureThreshold: number
    heelPressureThreshold: number
    stepPressureThreshold: number
  }
  keyMapping?: {
    tapLeft: string      // 点左脚,默认 'Q'
    tapRight: string     // 点右脚,默认 'W'
    stepLeft: string     // 踏左脚,默认 'E'
    stepRight: string    // 踏右脚,默认 'R'
    stompLeft: string    // 跺左脚,默认 'T'
    stompRight: string   // 跺右脚,默认 'Y'
  }
  chordMapping?: ChordMappingConfig           // 和弦映射（向后兼容）
  keyboardChordMapping?: ChordMappingConfig   // 🔥 键盘模式专用和弦映射
  insoleChordMapping?: ChordMappingConfig     // 🔥 鞋垫模式专用和弦映射
}

export type GameResult = {
  score: number
  accuracy: number
  combo: number
  grade: "SSS" | "SS" | "S" | "A" | "B" | "C"
}

function mapDifficulty(input: string): "easy" | "medium" | "hard" {
  if (input.includes("Lv.1")) return "easy"
  if (input.includes("Lv.2")) return "medium"
  return "hard"
}

function normalizeSongTitle(id: string, title: string): string {
  if (id === "qingtian-drum") return "晴天+鼓"
  if (id === "qingtian") return "DJ"
  if (id === "pingfanzhilu") return "滚！！"
  return title.replace(/\s*版$/g, "")
}

function getDisplayOrder(id: string, fallbackOrder: number): number {
  if (id === "qingtian-drum") return -1
  return fallbackOrder
}

function SketchSongLibrary({ onSongSelect }: { onSongSelect: (song: Song) => void }) {
  const router = useRouter()
  const [songs, setSongs] = useState<Song[]>([])
  const [loading, setLoading] = useState(true)
  const [activeCatIndex, setActiveCatIndex] = useState(3)
  const [selectedSongIndex, setSelectedSongIndex] = useState(0)

  useEffect(() => {
    const loadSongs = async () => {
      try {
        const songList = await loadSongList()
        const convertedSongs: Song[] = songList.songs
          .slice()
          .sort((a, b) => getDisplayOrder(a.id, a.order) - getDisplayOrder(b.id, b.order))
          .map((item) => ({
            id: item.id,
            title: normalizeSongTitle(item.id, item.title),
            artist: item.artist,
            bpm: item.bpm,
            key: "C",
            chords: [],
            duration: 180,
            difficulty: mapDifficulty(item.difficulty),
            coverImage: item.coverImage || "/placeholder.svg",
          }))
        setSongs(convertedSongs.filter((song) => song.id !== "pingfanzhilu"))
      } catch (error) {
        console.error("加载歌曲列表失败:", error)
        setSongs([
          {
            id: "qingtian",
            title: "晴天",
            artist: "周杰伦",
            bpm: 69,
            key: "C",
            chords: [],
            duration: 180,
            difficulty: "medium",
            coverImage: "/qingtian.jpg",
          },
        ])
      } finally {
        setLoading(false)
      }
    }

    loadSongs()
  }, [])

  useEffect(() => {
    if (songs.length === 0) {
      return
    }

    setSelectedSongIndex((prev) => {
      if (prev < 0) {
        return 0
      }
      if (prev >= songs.length) {
        return songs.length - 1
      }
      return prev
    })
  }, [songs])

  const handleSwitchCat = () => {
    setActiveCatIndex((prev) => (prev + 1) % CATS.length)
  }

  const selectedSong = songs[selectedSongIndex] ?? null

  const handleConfirmSelection = useCallback(() => {
    if (!selectedSong) {
      return
    }
    onSongSelect(selectedSong)
  }, [onSongSelect, selectedSong])

  useEscapeShortcut(
    () => {
      router.push("/start")
    },
    { enabled: true },
  )

  useSpaceShortcut(handleConfirmSelection, {
    enabled: !loading && Boolean(selectedSong),
  })

  useEffect(() => {
    if (loading || songs.length === 0) {
      return
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat) {
        return
      }

      const key = event.key.toUpperCase()
      const keyIndexMap: Record<string, number> = {
        F: 0,
        G: 1,
      }

      if (!(key in keyIndexMap)) {
        return
      }

      const targetIndex = keyIndexMap[key]
      if (targetIndex >= songs.length) {
        return
      }

      event.preventDefault()
      setSelectedSongIndex(targetIndex)
    }

    window.addEventListener("keydown", onKeyDown)
    return () => {
      window.removeEventListener("keydown", onKeyDown)
    }
  }, [loading, songs.length])

  return (
    <section className={styles.libraryPage}>
      <div className={styles.vignette} />

      <div className={styles.libraryContent}>
        <header className={styles.headerRow}>
          <Link href="/start" className={`${styles.paperButton} ${styles.preButton}`}>
            pre
          </Link>

          <button type="button" className={`${styles.paperButton} ${styles.switchButton}`} onClick={handleSwitchCat}>
            切换
          </button>

          <div className={`${styles.paperButton} ${styles.modeButton}`}>演奏模式</div>
        </header>

        <div className={styles.mainLayout}>
          <section className={styles.songColumn}>
            {loading && <div className={styles.statusCard}>歌曲加载中...</div>}

            {!loading &&
              songs.map((song, index) => (
                <button
                  key={song.id}
                  type="button"
                  className={`${styles.songCard} ${selectedSongIndex === index ? styles.songCardSelected : ""}`}
                  onClick={() => {
                    setSelectedSongIndex(index)
                    onSongSelect(song)
                  }}
                >
                  <span className={styles.songTitle}>{song.title}</span>
                  <span className={styles.songBpm}>{song.bpm}BPM</span>
                  <span className={styles.songKey}>{song.key} 调</span>
                </button>
              ))}

            {!loading && songs.length === 0 && <div className={styles.statusCard}>暂无歌曲，请稍后重试</div>}
          </section>

          <aside className={styles.visualColumn}>
            <div className={styles.notes} aria-hidden="true">
              {NOTES.map((note) => (
                <span key={note.key} className={`${styles.note} ${note.position}`}>
                  {note.symbol}
                </span>
              ))}
            </div>

            <figure className={styles.catStage}>
              {CATS.map((cat, index) => (
                <video
                  key={cat.key}
                  className={`${styles.catVideo} ${cat.position} ${index === activeCatIndex ? styles.catActive : ""}`}
                  src={cat.src}
                  autoPlay
                  loop
                  muted
                  playsInline
                  preload="auto"
                  aria-label={cat.label}
                />
              ))}
            </figure>
          </aside>
        </div>

        <div className={styles.navRail} aria-hidden="true">
          <span className={styles.navDot} />
          <span className={styles.navDot} />
          <span className={styles.navDot} />
          <span className={styles.navDot} />
          <span className={styles.navDot} />
        </div>
      </div>
    </section>
  )
}

function buildKeyboardQuickStartSettings(song: Song): GameSettings {
  const defaultSettings = getDefaultSettings()
  const savedSettings = loadGameSettings()
  const merged = savedSettings ?? defaultSettings
  const safeBgMusicVolume =
    typeof merged.bgMusicVolume === "number" && merged.bgMusicVolume > 0.08
      ? merged.bgMusicVolume
      : 0.55
  const safeDrumVolume =
    typeof merged.drumVolume === "number" && merged.drumVolume > 0.08
      ? merged.drumVolume
      : 1.0
  const safeChordVolume =
    typeof merged.chordVolume === "number" && merged.chordVolume > 0.08
      ? merged.chordVolume
      : 1.0

  return {
    key: song.key || "C",
    bpm: merged.bpm ?? song.bpm,
    includeDrums: merged.includeDrums,
    includeBass: merged.includeBass,
    bgMusicVolume: safeBgMusicVolume,
    drumVolume: safeDrumVolume,
    chordVolume: safeChordVolume,
    chordSustain: merged.chordSustain ?? 1.0,
    lyricsScrollSpeed: merged.lyricsScrollSpeed,
    chordMode: merged.chordMode,
    inputMode: "keyboard",
    pressureThresholds: {
      footPressureThreshold: merged.footPressureThreshold,
      heelPressureThreshold: merged.heelPressureThreshold,
      stepPressureThreshold: merged.stepPressureThreshold,
    },
    keyMapping: merged.keyMapping,
  }
}

function SketchBoardPlayingView({
  song,
  settings,
  onGameComplete,
  onBack,
  onExit,
}: {
  song: Song
  settings: GameSettings
  onGameComplete: (result: GameResult) => void
  onBack: () => void
  onExit: () => void
}) {
  useEscapeShortcut(onExit)

  return (
    <section className={styles.playBoardPage}>
      <div className={styles.vignette} />

      <div className={styles.playBoardContent}>
        <div className={styles.playMainLayout}>
          <div className={styles.phoneStage}>
            <div className={styles.phoneShell}>
              <button type="button" className={`${styles.paperButton} ${styles.phonePreButton}`} onClick={onExit}>
                pre
              </button>
              <div className={styles.phoneViewport}>
                <GameScreenV2 song={song} settings={settings} onGameComplete={onGameComplete} onBack={onBack} />
              </div>
            </div>
          </div>

          <aside className={styles.rightBoard}>
            <div className={styles.bandComposition}>
              <div className={styles.playNotes} aria-hidden="true">
                {PLAY_NOTES.map((note) => (
                  <span key={note.key} className={`${styles.note} ${note.position}`}>
                    {note.symbol}
                  </span>
                ))}
              </div>

              <div className={styles.bandCats}>
                <video
                  className={`${styles.bandCatVideo} ${styles.bandCatSinger}`}
                  src="/start/cats/sing-cat.mp4"
                  autoPlay
                  loop
                  muted
                  playsInline
                  preload="auto"
                  aria-label="唱歌小猫"
                />
                <video
                  className={`${styles.bandCatVideo} ${styles.bandCatDrum}`}
                  src="/start/cats/drum-cat.mp4"
                  autoPlay
                  loop
                  muted
                  playsInline
                  preload="auto"
                  aria-label="敲鼓小猫"
                />
                <video
                  className={`${styles.bandCatVideo} ${styles.bandCatGuitar}`}
                  src="/start/cats/guitar-cat.mp4"
                  autoPlay
                  loop
                  muted
                  playsInline
                  preload="auto"
                  aria-label="弹吉他小猫"
                />
                <video
                  className={`${styles.bandCatVideo} ${styles.bandCatPiano}`}
                  src="/start/cats/piano-cat.mp4"
                  autoPlay
                  loop
                  muted
                  playsInline
                  preload="auto"
                  aria-label="弹钢琴小猫"
                />
              </div>
            </div>
          </aside>
        </div>
      </div>
    </section>
  )
}

/**
 * 主应用内部组件 (使用DeviceContext)
 */
function MusicHeroApp() {
  const [gameState, setGameState] = useState<GameState>("library")
  const [selectedSong, setSelectedSong] = useState<Song | null>(null)
  const [gameResult, setGameResult] = useState<GameResult | null>(null)
  const [gameSettings, setGameSettings] = useState<GameSettings | null>(null)
  const [deviceDisconnectedWarning, setDeviceDisconnectedWarning] = useState(false)

  // 获取设备状态
  const { connectedDevices } = useDevice()

  // 监听设备断开 (游戏进行中且使用智能鞋垫模式)
  useEffect(() => {
    if (
      gameState === "playing" &&
      gameSettings?.inputMode === "insole" &&
      connectedDevices.length === 0
    ) {
      // 设备断开，显示警告
      setDeviceDisconnectedWarning(true)
      console.warn("⚠️ 设备断开连接！游戏将暂停")
    } else {
      setDeviceDisconnectedWarning(false)
    }
  }, [gameState, gameSettings, connectedDevices.length])

  const handleSongSelect = (song: Song) => {
    if (song.id === "qingtian-drum" || song.id === "qingtian") {
      setSelectedSong(song)
      setGameSettings(buildKeyboardQuickStartSettings(song))
      setGameState("playing")
      return
    }

    setSelectedSong(song)
    setGameState("setup")
  }

  const handleStartGame = (settings: GameSettings) => {
    setGameSettings(settings)
    setGameState("playing")
  }

  const handleGameComplete = (result: GameResult) => {
    setGameResult(result)
    setGameState("results")
  }

  const handleBackToLibrary = () => {
    setGameState("library")
    setSelectedSong(null)
    setGameResult(null)
    setGameSettings(null)
    setDeviceDisconnectedWarning(false)
  }

  const handleBackToSetup = () => {
    setGameState("setup")
    setDeviceDisconnectedWarning(false)
  }

  return (
    <main className={gameState === "library" ? styles.mainShell : "min-h-screen bg-background"}>
      {/* 设备断开警告 (游戏进行中) */}
      {deviceDisconnectedWarning && (
        <div className="fixed top-4 left-1/2 transform -translate-x-1/2 z-50 w-full max-w-md px-4">
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <AlertTitle>设备断开连接</AlertTitle>
            <AlertDescription>
              智能鞋垫已断开,游戏已暂停。请重新连接设备或返回设置切换为键盘模式。
            </AlertDescription>
          </Alert>
        </div>
      )}

      {gameState === "library" && <SketchSongLibrary onSongSelect={handleSongSelect} />}

      {gameState === "setup" && selectedSong && (
        <SongSetupScreen song={selectedSong} onStartGame={handleStartGame} onBack={handleBackToLibrary} />
      )}

      {gameState === "playing" && selectedSong && gameSettings && (
        <>
          {selectedSong.id === "qingtian-drum" ? (
            <SketchBoardPlayingView
              song={selectedSong}
              settings={gameSettings}
              onGameComplete={handleGameComplete}
              onBack={handleBackToSetup}
              onExit={handleBackToLibrary}
            />
          ) : selectedSong.id === "qingtian" ? (
            <PerformanceDjMode onBack={handleBackToLibrary} />
          ) : (
            <GameScreenV2
              song={selectedSong}
              settings={gameSettings}
              onGameComplete={handleGameComplete}
              onBack={handleBackToSetup}
            />
          )}
        </>
      )}

      {gameState === "results" && gameResult && selectedSong && gameSettings && (
        <ResultScreen
          result={gameResult}
          song={selectedSong}
          onPlayAgain={() => handleStartGame(gameSettings)}
          onBackToLibrary={handleBackToLibrary}
        />
      )}
    </main>
  )
}

/**
 * 演奏模式主页面 (包裹DeviceProvider)
 */
export default function PerformancePage() {
  return (
    <DeviceProvider>
      <MusicHeroApp />
    </DeviceProvider>
  )
}
