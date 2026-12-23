import { useState, useCallback } from 'react'

import { createHistory, pushHistory, undoHistory, redoHistory } from '@/utils/history'
import type { History } from '@/utils/history'

export interface SetHistoryOptions {
  /**
   * Changes with the same group in quick succession merge into one undo step -
   * a drag or a burst of typing undoes in one go instead of frame by frame.
   */
  group?: string
}

interface UseHistoryStateOptions {
  /** Most undo steps kept */
  limit?: number
  /** Longest pause between changes of one group that still merges them (ms) */
  groupWindowMs?: number
}

export interface UseHistoryStateReturn<T> {
  state: T
  /** Change the state as a new undo step. Returning the same value from an updater is a no-op. */
  set: (next: T | ((prev: T) => T), options?: SetHistoryOptions) => void
  undo: () => void
  redo: () => void
  canUndo: boolean
  canRedo: boolean
}

/**
 * useState with undo/redo. Past and future live in one state value so every
 * change, undo and redo is a single atomic update.
 */
export function useHistoryState<T>(
  initial: T,
  { limit = 100, groupWindowMs = 800 }: UseHistoryStateOptions = {}
): UseHistoryStateReturn<T> {
  const [history, setHistory] = useState<History<T>>(() => createHistory(initial))

  const set = useCallback((next: T | ((prev: T) => T), options?: SetHistoryOptions) => {
    // Read the clock here, not in the updater, so the updater stays pure
    const now = Date.now()
    setHistory(h => {
      const value = typeof next === 'function' ? (next as (prev: T) => T)(h.present) : next
      return pushHistory(h, value, { group: options?.group, now, limit, groupWindowMs })
    })
  }, [limit, groupWindowMs])

  const undo = useCallback(() => setHistory(undoHistory), [])
  const redo = useCallback(() => setHistory(redoHistory), [])

  return {
    state: history.present,
    set,
    undo,
    redo,
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
  }
}
