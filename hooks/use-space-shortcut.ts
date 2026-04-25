"use client"

import { useEffect } from "react"

interface UseSpaceShortcutOptions {
  enabled?: boolean
  preventDefault?: boolean
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false
  }

  if (target.isContentEditable) {
    return true
  }

  return Boolean(target.closest("input, textarea, select, button, a, audio, [contenteditable='true']"))
}

export function useSpaceShortcut(
  onSpace: () => void,
  options: UseSpaceShortcutOptions = {},
) {
  const { enabled = true, preventDefault = true } = options

  useEffect(() => {
    if (!enabled) {
      return
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== "Space" || event.repeat) {
        return
      }

      if (isInteractiveTarget(event.target)) {
        return
      }

      if (preventDefault) {
        event.preventDefault()
      }

      onSpace()
    }

    window.addEventListener("keydown", onKeyDown)
    return () => {
      window.removeEventListener("keydown", onKeyDown)
    }
  }, [enabled, onSpace, preventDefault])
}

