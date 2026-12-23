/** Undo/redo history around a value. Pure transitions; useHistoryState holds it in React state. */
export interface History<T> {
  past: T[]
  present: T
  future: T[]
  /** Group of the last change and when it happened, so rapid changes of one kind merge */
  group: string | null
  groupAt: number
}

export interface PushOptions {
  /** Changes with the same group less than `groupWindowMs` apart merge into one undo step */
  group?: string | null
  /** When the change happened (ms) */
  now: number
  /** Most undo steps kept */
  limit: number
  groupWindowMs: number
}

export function createHistory<T>(present: T): History<T> {
  return { past: [], present, future: [], group: null, groupAt: 0 }
}

/** Record a new present. The same value is a no-op; any change clears redo. */
export function pushHistory<T>(h: History<T>, value: T, { group = null, now, limit, groupWindowMs }: PushOptions): History<T> {
  if (Object.is(value, h.present)) return h
  const merge = group !== null && group === h.group && now - h.groupAt < groupWindowMs
  return {
    past: merge ? h.past : [...h.past, h.present].slice(-limit),
    present: value,
    future: [],
    group,
    groupAt: now,
  }
}

export function undoHistory<T>(h: History<T>): History<T> {
  if (h.past.length === 0) return h
  return {
    past: h.past.slice(0, -1),
    present: h.past[h.past.length - 1],
    future: [h.present, ...h.future],
    group: null,
    groupAt: 0,
  }
}

export function redoHistory<T>(h: History<T>): History<T> {
  if (h.future.length === 0) return h
  return {
    past: [...h.past, h.present],
    present: h.future[0],
    future: h.future.slice(1),
    group: null,
    groupAt: 0,
  }
}
