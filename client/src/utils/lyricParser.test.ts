import { describe, it, expect } from 'vitest'

import { parseLyricsWithGaps, layoutLyricItems } from './lyricParser'
import { SegmentType } from '@/types/enums'

const summary = (text: string) =>
  parseLyricsWithGaps(text).map(item => (item.type === SegmentType.SPACER ? `gap×${item.slots}` : item.text))

describe('parseLyricsWithGaps', () => {
  it('treats one empty line as a normal break and extra empty lines as a gap', () => {
    // Includes trailing spaces and a whitespace-only line, as pasted lyrics often do
    const lyrics = [
      'Where the end begins ',
      '',
      'Well im drifting through the atmosphere',
      'The stars difuse and disappear',
      'Thousand miles away from here ',
      '',
      "I'm circumpolar, out of phase",
      'tracing circles through the haze',
      'I take the veil and turn away',
      '',
      ' ',
      'Where the end begins',
      'Where the end begins',
    ].join('\n')

    expect(summary(lyrics)).toEqual([
      'Where the end begins',
      'Well im drifting through the atmosphere',
      'The stars difuse and disappear',
      'Thousand miles away from here',
      "I'm circumpolar, out of phase",
      'tracing circles through the haze',
      'I take the veil and turn away',
      'gap×1',
      'Where the end begins',
      'Where the end begins',
    ])
  })

  it('makes longer gaps from more empty lines', () => {
    // Three empty lines: one normal break + two lines' worth of gap
    expect(summary('a\n\n\n\nb')).toEqual(['a', 'gap×2', 'b'])
  })

  it('ignores empty lines before the first and after the last line', () => {
    expect(summary('\n\n\na\nb\n\n\n')).toEqual(['a', 'b'])
  })

  it('handles Windows line endings', () => {
    expect(summary('a\r\n\r\n\r\nb')).toEqual(['a', 'gap×1', 'b'])
  })

  it('returns nothing for blank text', () => {
    expect(parseLyricsWithGaps(' \n\n ')).toEqual([])
  })
})

describe('layoutLyricItems', () => {
  it('spreads lines and gaps over the range by their slots', () => {
    // Four empty lines: a 3-slot gap. 1 + 3 + 1 slots over 10s -> 2s per slot.
    const items = parseLyricsWithGaps('a\n\n\n\n\nb').map((item, i) => ({ ...item, id: String(i) }))
    const segments = layoutLyricItems(items, 10, 20)
    expect(segments.map(s => [s.type, s.startTime, s.endTime])).toEqual([
      [SegmentType.LYRIC, 10, 12],
      [SegmentType.SPACER, 12, 18],
      [SegmentType.LYRIC, 18, 20],
    ])
  })
})
