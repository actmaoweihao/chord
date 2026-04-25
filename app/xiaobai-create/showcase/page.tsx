"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect, useMemo, useRef, useState } from "react"
import { Check, Copy, QrCode } from "lucide-react"

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { useEscapeShortcut } from "@/hooks/use-escape-shortcut"
import { useSpaceShortcut } from "@/hooks/use-space-shortcut"
import styles from "./page.module.css"

interface FullAudioItem {
  id: string
  name: string
  style: string
  bpm: number
  description: string
  audioUrl: string
}

type FullAudioBatch = [FullAudioItem, FullAudioItem, FullAudioItem]

interface ShowcaseSong {
  title: string
  lyrics: string
  audioUrl: string
  bpm: number
}

interface SharePayload {
  title?: unknown
  lyrics?: unknown
  audioUrl?: unknown
  bpm?: unknown
}

const LYRICS_STORAGE_KEY = "xiaobai-creation-lyrics-v1"
const FULL_AUDIO_STORAGE_KEY = "xiaobai-creation-full-audio-v2"
const SHOWCASE_CACHE_KEY = "xiaobai-creation-showcase-current-v1"
const DEFAULT_LYRICS = "还没有检测到歌词，请先回到前面的步骤生成歌词。"
const DEFAULT_SONG_TITLE = "我的创作歌曲"
const DEFAULT_BPM = 96
const DEFAULT_BACKEND_AUDIO_URL = "/女团小白兔.mp3"
const PREVIEW_LYRIC_LINES = 4

const NOTES = [
  { key: "n1", symbol: "♪", position: styles.noteOne },
  { key: "n2", symbol: "♫", position: styles.noteTwo },
  { key: "n3", symbol: "♬", position: styles.noteThree },
  { key: "n4", symbol: "♩", position: styles.noteFour },
  { key: "n5", symbol: "♪", position: styles.noteFive },
]

const CATS = [
  { key: "drum", label: "敲鼓小猫", src: "/start/cats/drum-cat.mp4", position: styles.catTopLeft },
  { key: "guitar", label: "弹吉他小猫", src: "/start/cats/guitar-cat.mp4", position: styles.catTopRight },
  { key: "piano", label: "弹钢琴小猫", src: "/start/cats/piano-cat.mp4", position: styles.catBottomLeft },
]

function isValidAudioItem(item: unknown): item is FullAudioItem {
  if (!item || typeof item !== "object") {
    return false
  }

  const record = item as Partial<FullAudioItem>
  return (
    typeof record.id === "string" &&
    typeof record.name === "string" &&
    typeof record.style === "string" &&
    typeof record.bpm === "number" &&
    typeof record.description === "string" &&
    typeof record.audioUrl === "string"
  )
}

function isValidBatch(batch: unknown): batch is FullAudioBatch {
  return Array.isArray(batch) && batch.length === 3 && batch.every((item) => isValidAudioItem(item))
}

function getNonEmptyString(value: unknown, fallback: string): string {
  if (typeof value !== "string") {
    return fallback
  }
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : fallback
}

function getFiniteNumber(value: unknown, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallback
  }
  return value
}

function getShareSongFromSearch(rawShare: string | null): ShowcaseSong | null {
  if (!rawShare) {
    return null
  }

  try {
    const parsed = JSON.parse(rawShare) as SharePayload
    const title = getNonEmptyString(parsed.title, DEFAULT_SONG_TITLE)
    const lyrics = getNonEmptyString(parsed.lyrics, DEFAULT_LYRICS)
    const audioUrl = DEFAULT_BACKEND_AUDIO_URL
    const bpm = getFiniteNumber(parsed.bpm, DEFAULT_BPM)
    return { title, lyrics, audioUrl, bpm }
  } catch {
    return null
  }
}

function getSongFromLocalStorage(): ShowcaseSong {
  let lyrics = DEFAULT_LYRICS
  let title = DEFAULT_SONG_TITLE
  let audioUrl = DEFAULT_BACKEND_AUDIO_URL
  let bpm = DEFAULT_BPM

  try {
    const rawLyrics = window.localStorage.getItem(LYRICS_STORAGE_KEY)
    if (rawLyrics) {
      const parsedLyrics = JSON.parse(rawLyrics) as { currentLyrics?: unknown }
      lyrics = getNonEmptyString(parsedLyrics.currentLyrics, DEFAULT_LYRICS)
    }
  } catch (error) {
    console.error("读取歌词缓存失败:", error)
  }

  try {
    const rawFullAudio = window.localStorage.getItem(FULL_AUDIO_STORAGE_KEY)
    if (rawFullAudio) {
      const parsedFullAudio = JSON.parse(rawFullAudio) as {
        history?: unknown
        currentIndex?: unknown
        selectedAudioId?: unknown
      }

      const history = Array.isArray(parsedFullAudio.history)
        ? parsedFullAudio.history.filter((batch) => isValidBatch(batch))
        : []
      if (history.length > 0) {
        const rawIndex =
          typeof parsedFullAudio.currentIndex === "number" ? parsedFullAudio.currentIndex : history.length - 1
        const currentIndex = Math.min(Math.max(0, Math.floor(rawIndex)), history.length - 1)
        const batch = history[currentIndex]
        const selectedAudioId = typeof parsedFullAudio.selectedAudioId === "string" ? parsedFullAudio.selectedAudioId : null
        const selected = batch.find((item) => item.id === selectedAudioId) || batch[0]

        if (selected) {
          title = selected.name
          bpm = selected.bpm
        }
      }
    }
  } catch (error) {
    console.error("读取完整音频缓存失败:", error)
  }

  return { title, lyrics, audioUrl, bpm }
}

function getAudioMimeType(audioUrl: string): string {
  const normalized = audioUrl.toLowerCase()
  if (normalized.endsWith(".mp3")) return "audio/mpeg"
  if (normalized.endsWith(".ogg")) return "audio/ogg"
  return "audio/wav"
}

function buildLyricPreview(lyrics: string): string {
  const lines = lyrics
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)

  if (lines.length === 0) {
    return DEFAULT_LYRICS
  }

  return lines.slice(0, PREVIEW_LYRIC_LINES).join("\n")
}

export default function ShowcasePage() {
  const router = useRouter()
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const autoPlayedAudioUrlRef = useRef<string | null>(null)

  const [song, setSong] = useState<ShowcaseSong>({
    title: DEFAULT_SONG_TITLE,
    lyrics: DEFAULT_LYRICS,
    audioUrl: DEFAULT_BACKEND_AUDIO_URL,
    bpm: DEFAULT_BPM,
  })
  const [actionHint, setActionHint] = useState("页面会自动播放完整成品，你也可以手动暂停/继续试听。")
  const [shareDialogOpen, setShareDialogOpen] = useState(false)
  const [shareUrl, setShareUrl] = useState("")
  const [qrCodeUrl, setQrCodeUrl] = useState("")
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (typeof window === "undefined") {
      return
    }

    const shareSong = getShareSongFromSearch(new URLSearchParams(window.location.search).get("share"))
    if (shareSong) {
      setSong(shareSong)
      setActionHint("这是一个分享过来的作品，你也可以继续试听、演奏和转发。")
      return
    }

    setSong(getSongFromLocalStorage())
  }, [])

  useEffect(() => {
    if (typeof window === "undefined") {
      return
    }

    window.localStorage.setItem(SHOWCASE_CACHE_KEY, JSON.stringify(song))
  }, [song])

  useEffect(() => {
    const audioElement = audioRef.current
    if (!audioElement) {
      return
    }

    const handleEnded = () => setActionHint("试听结束，可以点击下方播放器继续播放，或直接去演唱。")

    audioElement.addEventListener("ended", handleEnded)

    return () => {
      audioElement.removeEventListener("ended", handleEnded)
    }
  }, [])

  const hasAudio = useMemo(() => song.audioUrl.trim().length > 0, [song.audioUrl])
  const lyricPreview = useMemo(() => buildLyricPreview(song.lyrics), [song.lyrics])

  useEffect(() => {
    const audioElement = audioRef.current
    if (!audioElement || !hasAudio) {
      return
    }

    const normalizedAudioUrl = song.audioUrl.trim()
    if (!normalizedAudioUrl || autoPlayedAudioUrlRef.current === normalizedAudioUrl) {
      return
    }

    autoPlayedAudioUrlRef.current = normalizedAudioUrl

    const playOnEnter = async () => {
      try {
        audioElement.currentTime = 0
        await audioElement.play()
      } catch (error) {
        console.error("自动播放失败:", error)
        setActionHint("浏览器拦截了自动播放，请点击“试听作品”手动播放。")
      }
    }

    void playOnEnter()
  }, [hasAudio, song.audioUrl])

  const handleShare = () => {
    if (typeof window === "undefined") {
      return
    }

    const payload = JSON.stringify({
      title: song.title,
      lyrics: song.lyrics,
      audioUrl: song.audioUrl,
      bpm: song.bpm,
    })
    const query = new URLSearchParams({ share: payload }).toString()
    const nextShareUrl = `${window.location.origin}/xiaobai-create/showcase?${query}`
    const nextQrCodeUrl = `https://api.qrserver.com/v1/create-qr-code/?size=260x260&data=${encodeURIComponent(nextShareUrl)}`

    setShareUrl(nextShareUrl)
    setQrCodeUrl(nextQrCodeUrl)
    setCopied(false)
    setShareDialogOpen(true)
    setActionHint("已生成分享二维码和链接。")
  }

  const handleCopyShareUrl = async () => {
    if (!shareUrl) {
      return
    }

    try {
      await navigator.clipboard.writeText(shareUrl)
      setCopied(true)
    } catch (error) {
      console.error("复制失败:", error)
      setCopied(false)
    }
  }

  const handleEdit = () => {
    router.push("/xiaobai-create/humming-style")
  }

  const goToPerformance = () => {
    router.push("/xiaobai-create/performance")
  }

  useSpaceShortcut(goToPerformance, { enabled: true })
  useEscapeShortcut(() => {
    router.push("/xiaobai-create/humming-style")
  }, { enabled: !shareDialogOpen })

  return (
    <>
      <main className={styles.page}>
        <div className={styles.vignette} />

        <div className={styles.stage}>
          <header className={styles.topRow}>
            <Link href="/xiaobai-create/humming-style" className={styles.backButton}>
              返回风格选择
            </Link>
            <p className={styles.stepLabel}>小白创作·第六步</p>
          </header>

          <section className={styles.board}>
            <div className={styles.notes} aria-hidden="true">
              {NOTES.map((note) => (
                <span key={note.key} className={`${styles.note} ${note.position}`}>
                  {note.symbol}
                </span>
              ))}
            </div>

            {CATS.map((cat) => (
              <figure key={cat.key} className={`${styles.catCard} ${cat.position}`}>
                <video
                  className={styles.catVideo}
                  src={cat.src}
                  autoPlay
                  loop
                  muted
                  playsInline
                  preload="auto"
                  aria-label={cat.label}
                />
              </figure>
            ))}

            <div className={styles.songPanel}>
              <p className={styles.songTagline}>创作风格</p>
              <h1 className={styles.songTitle}>{song.title}</h1>
              <p className={styles.songMeta}>参考速度：{song.bpm} BPM</p>
              <div className={styles.lyricsPaper}>
                <p className={styles.lyricsPreview}>{lyricPreview}</p>
              </div>
            </div>

            <aside className={styles.actionRail}>
              <button type="button" onClick={goToPerformance} className={`${styles.paperButton} ${styles.actionButton}`}>
                去演唱
              </button>
              <button type="button" onClick={handleShare} className={`${styles.paperButton} ${styles.actionButton}`}>
                分享
              </button>
              <button type="button" onClick={handleEdit} className={`${styles.paperButton} ${styles.actionButton}`}>
                去编辑
              </button>
            </aside>

            <div className={styles.audioPaper}>
              {hasAudio ? (
                <audio ref={audioRef} controls className={styles.audioPlayer} preload="none">
                  <source src={song.audioUrl} type={getAudioMimeType(song.audioUrl)} />
                </audio>
              ) : (
                <p className={styles.audioFallback}>当前没有可用音频，请先返回上一步生成完整版本。</p>
              )}
            </div>

            <p className={styles.actionHint}>{actionHint}</p>
          </section>
        </div>
      </main>

      <Dialog open={shareDialogOpen} onOpenChange={setShareDialogOpen}>
        <DialogContent className="max-w-xl border-slate-700 bg-slate-900 text-slate-100">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-slate-50">
              <QrCode className="h-5 w-5 text-cyan-300" />
              分享创作歌曲
            </DialogTitle>
            <DialogDescription className="text-slate-400">二维码和链接已生成，复制后即可分享。</DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            {qrCodeUrl && (
              <div className="mx-auto flex w-fit rounded-xl border border-slate-700 bg-white p-3">
                <img src={qrCodeUrl} alt="分享二维码" className="h-52 w-52" />
              </div>
            )}

            <div className="rounded-xl border border-slate-700 bg-slate-950/70 p-3">
              <p className="mb-2 text-xs text-slate-400">分享链接</p>
              <p className="break-all text-sm text-slate-200">{shareUrl}</p>
            </div>

            <button
              type="button"
              onClick={handleCopyShareUrl}
              className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-cyan-500 px-4 py-2 font-medium text-cyan-950 transition-colors hover:bg-cyan-400"
            >
              {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              {copied ? "已复制链接" : "复制链接"}
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}

