import { v4 as uuidv4 } from 'uuid'

import type { LyricSegment } from '@/types'
import { SegmentType } from '@/types/enums'

/**
 * Parse a block of lyrics text into lines
 * Handles various line break formats and removes empty lines
 */
export function parseLyricsToLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => line.length > 0)
}

/** A lyric line or a gap, sized in "slots" - one slot is one line's share of the section */
export interface LyricLayoutItem {
  text: string
  type: SegmentType
  slots: number
}

/**
 * Parse lyrics into lines and gaps. One empty line is a normal verse break; every further
 * empty line in a row adds one line's worth of gap before the next line. Whitespace-only
 * lines count as empty, and empty lines before the first or after the last line are ignored.
 */
export function parseLyricsWithGaps(text: string): LyricLayoutItem[] {
  const items: LyricLayoutItem[] = []
  let emptyRun = 0

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) {
      emptyRun++
      continue
    }
    if (items.length > 0 && emptyRun > 1) {
      items.push({ text: '', type: SegmentType.SPACER, slots: emptyRun - 1 })
    }
    items.push({ text: line, type: SegmentType.LYRIC, slots: 1 })
    emptyRun = 0
  }

  return items
}

/**
 * Lay lines and gaps out back to back across a time range, each taking its share by slots
 */
export function layoutLyricItems(
  items: (LyricLayoutItem & { id: string })[],
  startTime: number,
  endTime: number
): LyricSegment[] {
  const totalSlots = items.reduce((sum, item) => sum + item.slots, 0)
  if (totalSlots === 0) return []

  const slotDuration = (endTime - startTime) / totalSlots
  let slot = 0
  return items.map(item => {
    const segment: LyricSegment = {
      id: item.id,
      text: item.text,
      type: item.type,
      startTime: startTime + slot * slotDuration,
      endTime: startTime + (slot + item.slots) * slotDuration,
    }
    slot += item.slots
    return segment
  })
}

/**
 * Create lyric segments from lines with automatic timing
 * Distributes lyrics evenly across the video duration
 */
export function createSegmentsFromLines(
  lines: string[],
  videoDuration: number,
  startOffset: number = 0,
  endOffset: number = 0
): LyricSegment[] {
  if (lines.length === 0 || videoDuration <= 0) return []
  
  const effectiveDuration = videoDuration - startOffset - endOffset
  const segmentDuration = effectiveDuration / lines.length
  
  return lines.map((text, index) => ({
    id: uuidv4(),
    text,
    startTime: startOffset + (index * segmentDuration),
    endTime: startOffset + ((index + 1) * segmentDuration),
    type: SegmentType.LYRIC,
  }))
}

/**
 * Create an empty segment at a specific time
 */
export function createEmptySegment(startTime: number, endTime: number): LyricSegment {
  return {
    id: uuidv4(),
    text: '',
    startTime,
    endTime,
    type: SegmentType.LYRIC,
  }
}

/**
 * Create a spacer segment (pause/instrumental break)
 */
export function createSpacerSegment(startTime: number, endTime: number): LyricSegment {
  return {
    id: uuidv4(),
    text: '',
    startTime,
    endTime,
    type: SegmentType.SPACER,
  }
}

/**
 * Update segment timing
 */
export function updateSegmentTiming(
  segment: LyricSegment,
  startTime: number,
  endTime: number
): LyricSegment {
  return {
    ...segment,
    startTime: Math.max(0, startTime),
    endTime: Math.max(startTime, endTime),
  }
}

/**
 * Update segment text
 */
export function updateSegmentText(segment: LyricSegment, text: string): LyricSegment {
  return {
    ...segment,
    text,
  }
}

/**
 * Sort segments by start time
 */
export function sortSegmentsByTime(segments: LyricSegment[]): LyricSegment[] {
  return [...segments].sort((a, b) => a.startTime - b.startTime)
}

/**
 * Find the segment active at a given time (only returns lyric segments, not spacers)
 */
export function findActiveSegment(segments: LyricSegment[], time: number): LyricSegment | null {
  return segments.find(seg => 
    seg.type === SegmentType.LYRIC && 
    time >= seg.startTime && 
    time < seg.endTime
  ) ?? null
}

/**
 * Split a segment at a specific time into two segments
 */
export function splitSegmentAtTime(
  segment: LyricSegment,
  splitTime: number
): [LyricSegment, LyricSegment] {
  const firstHalf: LyricSegment = {
    ...segment,
    endTime: splitTime,
  }
  
  const secondHalf: LyricSegment = {
    id: uuidv4(),
    text: '',
    startTime: splitTime,
    endTime: segment.endTime,
    type: segment.type,
  }
  
  return [firstHalf, secondHalf]
}

/**
 * Merge two adjacent segments into one
 */
export function mergeSegments(first: LyricSegment, second: LyricSegment): LyricSegment {
  return {
    id: first.id,
    text: `${first.text} ${second.text}`.trim(),
    startTime: Math.min(first.startTime, second.startTime),
    endTime: Math.max(first.endTime, second.endTime),
    type: first.type,
  }
}

/**
 * Validate segment timing (no overlaps, valid ranges)
 */
export function validateSegments(segments: LyricSegment[]): boolean {
  const sorted = sortSegmentsByTime(segments)
  
  for (let i = 0; i < sorted.length; i++) {
    const segment = sorted[i]
    
    // Check valid range
    if (segment.startTime < 0 || segment.endTime <= segment.startTime) {
      return false
    }
    
    // Check no overlap with next segment
    if (i < sorted.length - 1) {
      const next = sorted[i + 1]
      if (segment.endTime > next.startTime) {
        return false
      }
    }
  }
  
  return true
}
