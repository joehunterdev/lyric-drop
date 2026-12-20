import { useEffect, useEffectEvent } from 'react'

export interface Shortcut {
  /**
   * Keys that trigger it, e.g. 'mod+z', 'shift+ArrowLeft', 'Space', '?'.
   * `mod` is Cmd on Mac and Ctrl elsewhere. Letters ignore case; Space and arrows
   * match `KeyboardEvent.code`/`key`, anything else matches `key`.
   */
  keys: string[]
  run: (e: KeyboardEvent) => void
  /** Fire while held down too (seeking, stepping). Off by default. */
  repeat?: boolean
}

interface UseKeyboardShortcutsOptions {
  enabled?: boolean
}

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)

/** Label for a modifier in tooltips and the shortcuts list */
export const MOD_LABEL = isMac ? '⌘' : 'Ctrl'

/** Typing owns every key (Ctrl+Z undoes text, arrows move the caret) */
const TYPING = 'input, textarea, select, [contenteditable="true"]'
/** Buttons and links own Space and Enter */
const PRESSABLE = 'button, a'
const PRESS_KEYS = new Set([' ', 'Enter'])
/** Sliders, tabs and menus own those plus the arrows */
const NAVIGABLE = '[role="slider"], [role="tab"], [role="menuitem"], [role="option"]'
const NAVIGATION_KEYS = new Set([' ', 'Enter', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'])

/** A focused field or control already handles this key itself */
function ownedByFocus(e: KeyboardEvent) {
  const target = e.target as HTMLElement | null
  if (!target?.closest) return false
  if (target.closest(TYPING)) return true
  if (target.closest(NAVIGABLE)) return NAVIGATION_KEYS.has(e.key)
  if (target.closest(PRESSABLE)) return PRESS_KEYS.has(e.key)
  return false
}

function parse(combo: string) {
  const parts = combo.split('+')
  const key = parts.pop()!
  return {
    key,
    mod: parts.includes('mod'),
    shift: parts.includes('shift'),
    alt: parts.includes('alt'),
  }
}

function matches(e: KeyboardEvent, combo: string) {
  const { key, mod, shift, alt } = parse(combo)
  const modPressed = isMac ? e.metaKey : e.ctrlKey
  if (modPressed !== mod || e.altKey !== alt) return false

  if (key === 'Space') return e.code === 'Space' && e.shiftKey === shift
  // Symbols like ? or + come from shift on many layouts - match the character, not shift
  if (key.length === 1 && !/[a-z0-9]/i.test(key)) return e.key === key
  return e.key.toLowerCase() === key.toLowerCase() && e.shiftKey === shift
}

/** Window-level keyboard shortcuts that keep out of the way of typing and focused controls */
export function useKeyboardShortcuts(shortcuts: Shortcut[], { enabled = true }: UseKeyboardShortcutsOptions = {}) {
  // Always sees the latest shortcuts, so the listener is added once
  const onKeyDown = useEffectEvent((e: KeyboardEvent) => {
    if (e.defaultPrevented || e.isComposing || ownedByFocus(e)) return

    const shortcut = shortcuts.find(s => s.keys.some(combo => matches(e, combo)))
    if (!shortcut || (e.repeat && !shortcut.repeat)) return

    e.preventDefault()
    shortcut.run(e)
  })

  useEffect(() => {
    if (!enabled) return
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [enabled])
}
