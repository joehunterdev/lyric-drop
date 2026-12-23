import { describe, it, expect } from 'vitest'

import { createHistory, pushHistory, undoHistory, redoHistory } from './history'

const opts = { limit: 100, groupWindowMs: 800 }

describe('history', () => {
  it('undoes and redoes changes in order', () => {
    let h = createHistory('a')
    h = pushHistory(h, 'b', { ...opts, now: 0 })
    h = pushHistory(h, 'c', { ...opts, now: 5000 })

    h = undoHistory(h)
    expect(h.present).toBe('b')
    h = undoHistory(h)
    expect(h.present).toBe('a')
    expect(undoHistory(h)).toBe(h)

    h = redoHistory(h)
    h = redoHistory(h)
    expect(h.present).toBe('c')
    expect(redoHistory(h)).toBe(h)
  })

  it('ignores a change to the same value', () => {
    const h = createHistory('a')
    expect(pushHistory(h, 'a', { ...opts, now: 0 })).toBe(h)
  })

  it('clears redo on a new change', () => {
    let h = createHistory(1)
    h = pushHistory(h, 2, { ...opts, now: 0 })
    h = undoHistory(h)
    h = pushHistory(h, 3, { ...opts, now: 10 })
    expect(h.future).toEqual([])
    expect(undoHistory(h).present).toBe(1)
  })

  it('merges rapid changes of one group into one step', () => {
    let h = createHistory(0)
    for (let i = 1; i <= 10; i++) {
      h = pushHistory(h, i, { ...opts, group: 'drag:a', now: i * 16 })
    }
    expect(h.past).toEqual([0])
    expect(undoHistory(h).present).toBe(0)
  })

  it('starts a new step after a pause or a different group', () => {
    let h = createHistory(0)
    h = pushHistory(h, 1, { ...opts, group: 'drag:a', now: 0 })
    h = pushHistory(h, 2, { ...opts, group: 'drag:a', now: 2000 })
    h = pushHistory(h, 3, { ...opts, group: 'drag:b', now: 2010 })
    expect(h.past).toEqual([0, 1, 2])
  })

  it('does not merge into a change that was undone and redone', () => {
    let h = createHistory(0)
    h = pushHistory(h, 1, { ...opts, group: 'g', now: 0 })
    h = redoHistory(undoHistory(h))
    h = pushHistory(h, 2, { ...opts, group: 'g', now: 10 })
    expect(h.past).toEqual([0, 1])
  })

  it('keeps at most `limit` undo steps', () => {
    let h = createHistory(0)
    for (let i = 1; i <= 5; i++) h = pushHistory(h, i, { ...opts, limit: 3, now: i * 1000 })
    expect(h.past).toEqual([2, 3, 4])
  })
})
