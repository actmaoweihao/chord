"use client"

import type { CSSProperties, PointerEvent as ReactPointerEvent } from "react"
import { useCallback, useEffect, useRef, useState } from "react"
import { useEscapeShortcut } from "@/hooks/use-escape-shortcut"
import styles from "./performance-dj-mode.module.css"

type DjPerformanceModeProps = {
  onBack: () => void
  catVideoSrc?: string
}

type PadButton = {
  id: string
  keyLabel: string
  keyboardKey: string
}

type NeonTone = {
  main: string
  soft: string
  core: string
}

type TransitionTriggerKey = "Z" | "X"

const BUTTON_ROWS: PadButton[][] = [
  [
    { id: "pad-q", keyLabel: "Q", keyboardKey: "Q" },
    { id: "pad-w", keyLabel: "W", keyboardKey: "W" },
    { id: "pad-e", keyLabel: "E", keyboardKey: "E" },
    { id: "pad-r", keyLabel: "R", keyboardKey: "R" },
  ],
  [
    { id: "pad-a", keyLabel: "A", keyboardKey: "A" },
    { id: "pad-s-mid", keyLabel: "S", keyboardKey: "S" },
    { id: "pad-d", keyLabel: "D", keyboardKey: "D" },
    { id: "pad-f", keyLabel: "F", keyboardKey: "F" },
  ],
  [
    { id: "pad-z", keyLabel: "Z", keyboardKey: "Z" },
    { id: "pad-x", keyLabel: "X", keyboardKey: "X" },
    { id: "pad-k", keyLabel: "咚", keyboardKey: "K" },
    { id: "pad-s-bottom", keyLabel: "锵", keyboardKey: "S" },
  ],
]

const KEYBOARD_TRIGGER_MAP: Record<string, string[]> = {
  Q: ["pad-q"],
  W: ["pad-w"],
  E: ["pad-e"],
  R: ["pad-r"],
  A: ["pad-a"],
  S: ["pad-s-mid", "pad-s-bottom"],
  D: ["pad-d"],
  F: ["pad-f"],
  Z: ["pad-z"],
  X: ["pad-x"],
  K: ["pad-k"],
  "+": ["dial-left"],
  "-": ["dial-right"],
}

const SONG_KEY_TO_SRC = {
  Q: encodeURI("/电子/Virtual Riot - Energy Drink.mp3"),
  W: encodeURI("/电子/Armin van Buuren - Blah Blah Blah.mp3"),
  E: encodeURI("/电子/Bangarang (feat. Sirah) (Explicit)-Skrillex&Sirah(1).mp3"),
  R: encodeURI("/电子/M800002jKjPb4KkclP.mp3"),
  A: encodeURI("/电子/M800003rXATg2g5h0L.mp3"),
  D: encodeURI("/电子/Skrillex,Missy Elliott,Mr. Oizo - RATATA.mp3"),
  F: encodeURI("/电子/Beauty And A Beat (Sped Up) (Remix)-Rohith Pai Kasturi&fedo DJ&ciaffa.mp3"),
} as const

type SongSwitchKey = keyof typeof SONG_KEY_TO_SRC
const SONG_SEQUENCE: SongSwitchKey[] = ["Q", "W", "E", "R", "A", "D", "F"]

const DRUM_AUDIO_BY_KEY = {
  K: "/audio/KickBass.wav",
  S: "/audio/Snare.wav",
} as const

const TRANSITION_AUDIO_BY_KEY: Record<TransitionTriggerKey, string> = {
  Z: "/audio/dj-transition-z-rich.mp3",
  X: "/audio/dj-transition-x-rich.mp3",
}

const SCRATCH_AUDIO_SRC = "/audio/dj-scratch-sample-703.mp3"

const DIAL_STEP_THRESHOLD = 12
const DIAL_KEYBOARD_STEP = 10
const DIAL_HOLD_ROTATION_SPEED = 220
const HOLD_SCRATCH_INTERVAL_MS = 90
const DEFAULT_SONG_VOLUME = 0.85
const SONG_VOLUME_STEP = 0.05
const DRUM_LAYER_DELAY_MS = 12
const DRUM_LAYER_DELAY_SECOND_MS = 24
const NEON_TONE_PALETTE: NeonTone[] = [
  { main: "#9f5dff", soft: "rgba(159, 93, 255, 0.46)", core: "#d6a7ff" },
  { main: "#ffd54a", soft: "rgba(255, 213, 74, 0.42)", core: "#fff3a4" },
  { main: "#ff9b3f", soft: "rgba(255, 155, 63, 0.4)", core: "#ffd2a8" },
  { main: "#56d4ff", soft: "rgba(86, 212, 255, 0.4)", core: "#baf0ff" },
  { main: "#ff54d4", soft: "rgba(255, 84, 212, 0.42)", core: "#ffc2ef" },
]

const DEFAULT_TONE_INDEX_BY_PAD_ID: Record<string, number> = {
  "pad-q": 0,
  "pad-w": 2,
  "pad-e": 3,
  "pad-r": 1,
  "pad-a": 4,
  "pad-s-mid": 3,
  "pad-d": 1,
  "pad-f": 2,
  "pad-z": 0,
  "pad-x": 1,
  "pad-k": 2,
  "pad-s-bottom": 0,
}
type HoldDirection = -1 | 0 | 1

function normalizeKeyboardKey(rawKey: string): string | null {
  const key = rawKey.trim()
  if (!key) return null

  if (/^[a-z]$/i.test(key)) {
    return key.toUpperCase()
  }

  if (key === "+" || key === "=" || key.toLowerCase() === "add") {
    return "+"
  }

  if (key === "-" || key === "_" || key.toLowerCase() === "subtract") {
    return "-"
  }

  return null
}

function normalizeAngleDelta(delta: number): number {
  if (delta > 180) return delta - 360
  if (delta < -180) return delta + 360
  return delta
}

function isSongSwitchKey(key: string): key is SongSwitchKey {
  return key in SONG_KEY_TO_SRC
}

function isTransitionTriggerKey(key: string): key is TransitionTriggerKey {
  return key in TRANSITION_AUDIO_BY_KEY
}

export function PerformanceDjMode({
  onBack,
  catVideoSrc = "/start/cats/dj-scratch-cat.mp4",
}: DjPerformanceModeProps) {
  useEscapeShortcut(onBack)

  useEffect(() => {
    const prevHtmlOverflow = document.documentElement.style.overflow
    const prevBodyOverflow = document.body.style.overflow
    const prevBodyOverscroll = document.body.style.overscrollBehavior

    document.documentElement.style.overflow = "hidden"
    document.body.style.overflow = "hidden"
    document.body.style.overscrollBehavior = "none"

    return () => {
      document.documentElement.style.overflow = prevHtmlOverflow
      document.body.style.overflow = prevBodyOverflow
      document.body.style.overscrollBehavior = prevBodyOverscroll
    }
  }, [])

  const [flashTokenById, setFlashTokenById] = useState<Record<string, number>>({})
  const [toneIndexById, setToneIndexById] = useState<Record<string, number>>({})
  const [dialRotation, setDialRotation] = useState(0)
  const [dialFxToken, setDialFxToken] = useState(0)
  const [dialFxToneIndex, setDialFxToneIndex] = useState(3)
  const dialRef = useRef<HTMLDivElement | null>(null)
  const dragStateRef = useRef({
    isDragging: false,
    pointerId: -1,
    lastAngle: 0,
    accumulatedDelta: 0,
  })
  const holdDirectionRef = useRef<HoldDirection>(0)
  const holdAnimationFrameRef = useRef<number | null>(null)
  const holdLastTimestampRef = useRef<number | null>(null)
  const holdLastScratchTimestampRef = useRef(0)
  const currentSongKeyRef = useRef<SongSwitchKey | null>(null)
  const transitionRunIdRef = useRef(0)
  const songVolumeRef = useRef(DEFAULT_SONG_VOLUME)
  const songPlayerRef = useRef<HTMLAudioElement | null>(null)
  const scratchPlayerRef = useRef<HTMLAudioElement | null>(null)
  const transitionPlayerRef = useRef<Record<TransitionTriggerKey, HTMLAudioElement | null>>({
    Z: null,
    X: null,
  })
  const drumPlayerRef = useRef<Record<"K" | "S", HTMLAudioElement | null>>({
    K: null,
    S: null,
  })

  useEffect(() => {
    const songPlayer = new Audio()
    songPlayer.preload = "auto"
    songPlayer.loop = true
    songPlayer.volume = songVolumeRef.current

    const scratchPlayer = new Audio(SCRATCH_AUDIO_SRC)
    scratchPlayer.preload = "auto"
    scratchPlayer.volume = 0.7

    const transitionZPlayer = new Audio(TRANSITION_AUDIO_BY_KEY.Z)
    transitionZPlayer.preload = "auto"
    transitionZPlayer.volume = 1

    const transitionXPlayer = new Audio(TRANSITION_AUDIO_BY_KEY.X)
    transitionXPlayer.preload = "auto"
    transitionXPlayer.volume = 1

    const kickPlayer = new Audio(DRUM_AUDIO_BY_KEY.K)
    kickPlayer.preload = "auto"
    kickPlayer.volume = 1
    kickPlayer.playbackRate = 0.98

    const snarePlayer = new Audio(DRUM_AUDIO_BY_KEY.S)
    snarePlayer.preload = "auto"
    snarePlayer.volume = 1
    snarePlayer.playbackRate = 1.03

    songPlayerRef.current = songPlayer
    scratchPlayerRef.current = scratchPlayer
    transitionPlayerRef.current = { Z: transitionZPlayer, X: transitionXPlayer }
    drumPlayerRef.current = { K: kickPlayer, S: snarePlayer }

    return () => {
      songPlayer.pause()
      scratchPlayer.pause()
      transitionZPlayer.pause()
      transitionXPlayer.pause()
      kickPlayer.pause()
      snarePlayer.pause()
      songPlayerRef.current = null
      scratchPlayerRef.current = null
      transitionPlayerRef.current = { Z: null, X: null }
      drumPlayerRef.current = { K: null, S: null }
    }
  }, [])

  const playOneShot = useCallback((audio: HTMLAudioElement | null) => {
    if (!audio) return
    audio.currentTime = 0
    void audio.play().catch(() => {})
  }, [])

  const playScratchSound = useCallback(() => {
    playOneShot(scratchPlayerRef.current)
  }, [playOneShot])

  const playDrumByKey = useCallback(
    (key: "K" | "S") => {
      const primary = drumPlayerRef.current[key]
      playOneShot(primary)

      // Layer extra transients for louder, punchier drums while keeping bg music untouched.
      if (primary) {
        const accentA = primary.cloneNode(true) as HTMLAudioElement
        accentA.volume = key === "K" ? 1 : 0.95
        accentA.playbackRate = key === "K" ? 0.9 : 1.1
        window.setTimeout(() => {
          accentA.currentTime = 0
          void accentA.play().catch(() => {})
        }, DRUM_LAYER_DELAY_MS)

        const accentB = primary.cloneNode(true) as HTMLAudioElement
        accentB.volume = key === "K" ? 0.85 : 0.82
        accentB.playbackRate = key === "K" ? 1.14 : 0.92
        window.setTimeout(() => {
          accentB.currentTime = 0
          void accentB.play().catch(() => {})
        }, DRUM_LAYER_DELAY_SECOND_MS)
      }
    },
    [playOneShot],
  )

  const stopTransitionPlayers = useCallback(() => {
    const players = transitionPlayerRef.current
    ;(["Z", "X"] as const).forEach((key) => {
      const player = players[key]
      if (!player) return
      player.onended = null
      player.onerror = null
      player.pause()
      player.currentTime = 0
    })
  }, [])

  const getNextSongKey = useCallback((current: SongSwitchKey | null): SongSwitchKey => {
    if (!current) return SONG_SEQUENCE[0]
    const index = SONG_SEQUENCE.indexOf(current)
    if (index < 0) return SONG_SEQUENCE[0]
    return SONG_SEQUENCE[(index + 1) % SONG_SEQUENCE.length]
  }, [])

  const playSongByKey = useCallback((key: SongSwitchKey) => {
    const player = songPlayerRef.current
    if (!player) return

    transitionRunIdRef.current += 1
    stopTransitionPlayers()

    if (currentSongKeyRef.current !== key) {
      player.src = SONG_KEY_TO_SRC[key]
      currentSongKeyRef.current = key
    }

    player.currentTime = 0
    void player.play().catch(() => {})
  }, [stopTransitionPlayers])

  const playTransitionToNextSong = useCallback(
    (transitionKey: TransitionTriggerKey) => {
      const bgPlayer = songPlayerRef.current
      const transitionPlayer = transitionPlayerRef.current[transitionKey]

      transitionRunIdRef.current += 1
      const runId = transitionRunIdRef.current
      const nextSongKey = getNextSongKey(currentSongKeyRef.current)

      if (bgPlayer) {
        bgPlayer.pause()
        bgPlayer.currentTime = 0
      }

      stopTransitionPlayers()

      const startNextSong = () => {
        if (transitionRunIdRef.current !== runId) return
        playSongByKey(nextSongKey)
      }

      if (!transitionPlayer) {
        startNextSong()
        return
      }

      transitionPlayer.currentTime = 0
      transitionPlayer.onended = () => startNextSong()
      transitionPlayer.onerror = () => startNextSong()
      void transitionPlayer.play().catch(() => {
        startNextSong()
      })
    },
    [getNextSongKey, playSongByKey, stopTransitionPlayers],
  )

  const adjustSongVolume = useCallback((stepDirection: -1 | 1) => {
    const player = songPlayerRef.current
    const nextVolume = Math.min(
      1,
      Math.max(0, Number((songVolumeRef.current + stepDirection * SONG_VOLUME_STEP).toFixed(2))),
    )
    songVolumeRef.current = nextVolume
    if (player) {
      player.volume = nextVolume
    }
  }, [])

  const toggleSongPause = useCallback(() => {
    const player = songPlayerRef.current
    if (!player || !currentSongKeyRef.current) return

    if (player.paused) {
      void player.play().catch(() => {})
      return
    }

    player.pause()
  }, [])

  const triggerPadActionByKey = useCallback(
    (key: string) => {
      if (isSongSwitchKey(key)) {
        playSongByKey(key)
        return
      }

      if (isTransitionTriggerKey(key)) {
        playTransitionToNextSong(key)
        return
      }

      if (key === "K" || key === "S") {
        playDrumByKey(key)
      }
    },
    [playDrumByKey, playSongByKey, playTransitionToNextSong],
  )

  const pulseTargets = useCallback((targetIds: string[]) => {
    setFlashTokenById((prev) => {
      const next = { ...prev }
      targetIds.forEach((id) => {
        next[id] = (next[id] ?? 0) + 1
      })
      return next
    })
    setToneIndexById((prev) => {
      const next = { ...prev }
      targetIds.forEach((id) => {
        next[id] = Math.floor(Math.random() * NEON_TONE_PALETTE.length)
      })
      return next
    })
  }, [])

  const triggerDialFx = useCallback(() => {
    setDialFxToneIndex(Math.floor(Math.random() * NEON_TONE_PALETTE.length))
    setDialFxToken((prev) => prev + 1)
  }, [])

  const triggerByKeyboardKey = useCallback(
    (rawKey: string) => {
      const key = normalizeKeyboardKey(rawKey)
      if (!key) return
      const targetIds = KEYBOARD_TRIGGER_MAP[key]
      if (!targetIds) return
      pulseTargets(targetIds)
    },
    [pulseTargets],
  )

  const stopHoldRotation = useCallback(() => {
    holdDirectionRef.current = 0
    holdLastTimestampRef.current = null
    holdLastScratchTimestampRef.current = 0
    if (holdAnimationFrameRef.current !== null) {
      cancelAnimationFrame(holdAnimationFrameRef.current)
      holdAnimationFrameRef.current = null
    }
  }, [])

  const startHoldRotation = useCallback((direction: HoldDirection) => {
    if (direction === 0) return
    holdDirectionRef.current = direction

    if (holdAnimationFrameRef.current !== null) {
      return
    }

    const step = (timestamp: number) => {
      const currentDirection = holdDirectionRef.current
      if (currentDirection === 0) {
        holdAnimationFrameRef.current = null
        holdLastTimestampRef.current = null
        return
      }

      const lastTimestamp = holdLastTimestampRef.current ?? timestamp
      const deltaSeconds = Math.min(0.05, Math.max(0, (timestamp - lastTimestamp) / 1000))
      holdLastTimestampRef.current = timestamp

      setDialRotation((prev) => prev + currentDirection * DIAL_HOLD_ROTATION_SPEED * deltaSeconds)

      if (timestamp - holdLastScratchTimestampRef.current >= HOLD_SCRATCH_INTERVAL_MS) {
        holdLastScratchTimestampRef.current = timestamp
        playScratchSound()
        triggerDialFx()
      }

      holdAnimationFrameRef.current = requestAnimationFrame(step)
    }

    holdAnimationFrameRef.current = requestAnimationFrame(step)
  }, [playScratchSound, triggerDialFx])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "ArrowLeft") {
        event.preventDefault()
        adjustSongVolume(-1)
        return
      }

      if (event.key === "ArrowRight") {
        event.preventDefault()
        adjustSongVolume(1)
        return
      }

      if (event.code === "Space") {
        event.preventDefault()
        toggleSongPause()
        return
      }

      const normalizedKey = normalizeKeyboardKey(event.key)
      if (!normalizedKey) return
      if (!KEYBOARD_TRIGGER_MAP[normalizedKey]) return
      const isDialKey = normalizedKey === "+" || normalizedKey === "-"
      if (event.repeat && !isDialKey) return

      event.preventDefault()
      triggerByKeyboardKey(normalizedKey)
      if (isDialKey) {
        const direction = normalizedKey === "+" ? -1 : 1
        setDialRotation((prev) => prev + direction * DIAL_KEYBOARD_STEP)
        playScratchSound()
        triggerDialFx()
        return
      }

      triggerPadActionByKey(normalizedKey)
    }

    const onWindowBlur = () => {
      stopHoldRotation()
    }

    window.addEventListener("keydown", onKeyDown)
    window.addEventListener("blur", onWindowBlur)
    return () => {
      window.removeEventListener("keydown", onKeyDown)
      window.removeEventListener("blur", onWindowBlur)
      stopHoldRotation()
    }
  }, [adjustSongVolume, playScratchSound, stopHoldRotation, toggleSongPause, triggerByKeyboardKey, triggerDialFx, triggerPadActionByKey])

  const getAngleFromPointer = useCallback((clientX: number, clientY: number) => {
    const dial = dialRef.current
    if (!dial) return 0
    const rect = dial.getBoundingClientRect()
    const centerX = rect.left + rect.width / 2
    const centerY = rect.top + rect.height / 2
    return (Math.atan2(clientY - centerY, clientX - centerX) * 180) / Math.PI
  }, [])

  const applyDialDelta = useCallback(
    (delta: number) => {
      if (!Number.isFinite(delta) || Math.abs(delta) < 0.1) return

      setDialRotation((prev) => prev + delta)

      const dragState = dragStateRef.current
      dragState.accumulatedDelta += delta

      if (dragState.accumulatedDelta <= -DIAL_STEP_THRESHOLD) {
        dragState.accumulatedDelta = 0
        triggerByKeyboardKey("+")
        playScratchSound()
        triggerDialFx()
      } else if (dragState.accumulatedDelta >= DIAL_STEP_THRESHOLD) {
        dragState.accumulatedDelta = 0
        triggerByKeyboardKey("-")
        playScratchSound()
        triggerDialFx()
      }
    },
    [playScratchSound, triggerByKeyboardKey, triggerDialFx],
  )

  const handleDialPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const dial = dialRef.current
      if (!dial) return

      dial.setPointerCapture(event.pointerId)
      dragStateRef.current.isDragging = true
      dragStateRef.current.pointerId = event.pointerId
      dragStateRef.current.lastAngle = getAngleFromPointer(event.clientX, event.clientY)
      dragStateRef.current.accumulatedDelta = 0
    },
    [getAngleFromPointer],
  )

  const handleDialPointerMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const dragState = dragStateRef.current
      if (!dragState.isDragging || dragState.pointerId !== event.pointerId) return

      const currentAngle = getAngleFromPointer(event.clientX, event.clientY)
      const rawDelta = currentAngle - dragState.lastAngle
      const normalizedDelta = normalizeAngleDelta(rawDelta)
      dragState.lastAngle = currentAngle
      applyDialDelta(normalizedDelta)
    },
    [applyDialDelta, getAngleFromPointer],
  )

  const stopDialDragging = useCallback((pointerId: number) => {
    const dragState = dragStateRef.current
    if (dragState.pointerId !== pointerId) return
    dragState.isDragging = false
    dragState.pointerId = -1
    dragState.accumulatedDelta = 0
  }, [])

  const dialStyle = { "--dial-rotation": `${dialRotation}deg` } as CSSProperties

  return (
    <section className={styles.page}>
      <button type="button" className={`${styles.paperButton} ${styles.preButton}`} onClick={onBack}>
        pre
      </button>

      <div className={styles.mainGrid}>
        <section className={styles.padColumn}>
          {BUTTON_ROWS.map((row, rowIndex) => {
            const rowClass = styles.buttonRowFour

            return (
              <div key={`row-${rowIndex}`} className={`${styles.buttonRow} ${rowClass}`}>
                {row.map((button) => {
                  const token = flashTokenById[button.id] ?? 0
                  const toneIndex = toneIndexById[button.id] ?? DEFAULT_TONE_INDEX_BY_PAD_ID[button.id] ?? 0
                  const tone = NEON_TONE_PALETTE[toneIndex % NEON_TONE_PALETTE.length]
                  const padToneStyle = {
                    "--pad-neon": tone.main,
                    "--pad-neon-soft": tone.soft,
                    "--pad-neon-core": tone.core,
                  } as CSSProperties
                  return (
                    <button
                      key={button.id}
                      type="button"
                      className={styles.padButton}
                      style={padToneStyle}
                      onClick={() => {
                        pulseTargets([button.id])
                        triggerPadActionByKey(button.keyboardKey)
                      }}
                      aria-label={`trigger ${button.keyboardKey}`}
                    >
                      <span className={styles.padLabel}>{button.keyLabel}</span>
                      <span className={styles.bottomGlowTrack} />
                      {token > 0 && (
                        <>
                          <span key={`${button.id}-flash-${token}`} className={styles.bottomGlowFlash} aria-hidden="true" />
                          <span key={`${button.id}-pulse-${token}`} className={styles.padNeonPulse} aria-hidden="true" />
                          <span key={`${button.id}-sweep-${token}`} className={styles.padEdgeSweep} aria-hidden="true" />
                        </>
                      )}
                    </button>
                  )
                })}
              </div>
            )
          })}
        </section>

        <aside className={styles.rightColumn}>
          <div className={styles.catWrap}>
            <video
              className={styles.catVideo}
              src={catVideoSrc}
              autoPlay
              loop
              muted
              playsInline
              preload="auto"
              aria-label="DJ scratch cat"
            />
          </div>

          <div className={styles.turntableWrap}>
            <div className={styles.turnHints}>
              {([
                { id: "dial-left", label: "+", tip: "left" },
                { id: "dial-right", label: "-", tip: "right" },
              ] as const).map((hint) => {
                const token = flashTokenById[hint.id] ?? 0
                return (
                  <button
                    key={hint.id}
                    type="button"
                    className={styles.turnHint}
                    onPointerDown={() => {
                      pulseTargets([hint.id])
                      playScratchSound()
                      triggerDialFx()
                      startHoldRotation(hint.id === "dial-left" ? -1 : 1)
                    }}
                    onPointerUp={stopHoldRotation}
                    onPointerLeave={stopHoldRotation}
                    onPointerCancel={stopHoldRotation}
                    aria-label={`${hint.tip} maps to ${hint.label}`}
                  >
                    <span className={styles.turnHintLabel}>{hint.label}</span>
                    <span className={styles.turnHintTip}>{hint.tip}</span>
                    {token > 0 && (
                      <span key={`${hint.id}-flash-${token}`} className={styles.turnHintFlash} aria-hidden="true" />
                    )}
                  </button>
                )
              })}
            </div>

            <div
              ref={dialRef}
              className={styles.turntable}
              style={dialStyle}
              onPointerDown={handleDialPointerDown}
              onPointerMove={handleDialPointerMove}
              onPointerUp={(event) => stopDialDragging(event.pointerId)}
              onPointerCancel={(event) => stopDialDragging(event.pointerId)}
              onPointerLeave={(event) => stopDialDragging(event.pointerId)}
            >
              {dialFxToken > 0 && (
                <span
                  key={`dial-fx-${dialFxToken}`}
                  className={styles.turntableSpinFlash}
                  style={
                    {
                      "--dial-fx-main": NEON_TONE_PALETTE[dialFxToneIndex].main,
                      "--dial-fx-soft": NEON_TONE_PALETTE[dialFxToneIndex].soft,
                    } as CSSProperties
                  }
                  aria-hidden="true"
                />
              )}
              <div className={styles.turntableDisc}>
                <span className={styles.turntableRing} />
                <span className={styles.turntableRingInner} />
                <span className={styles.turntableCenter} />
                <span className={styles.turntableNeedleMark} />
              </div>
            </div>
          </div>
        </aside>
      </div>
    </section>
  )
}
