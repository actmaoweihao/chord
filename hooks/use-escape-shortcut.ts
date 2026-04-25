"use client"

import { useEffect } from "react"

interface UseEscapeShortcutOptions {
  enabled?: boolean
  preventDefault?: boolean
}

export function useEscapeShortcut(
  onEscape: () => void,
  options: UseEscapeShortcutOptions = {},
) {
  const { enabled = true, preventDefault = true } = options

  useEffect(() => {
    if (!enabled) {
      return
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.repeat) {
        return
      }

      if (preventDefault) {
        event.preventDefault()
      }

      onEscape()
    }

    window.addEventListener("keydown", onKeyDown)
    return () => {
      window.removeEventListener("keydown", onKeyDown)
    }
  }, [enabled, onEscape, preventDefault])
}

