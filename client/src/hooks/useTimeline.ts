import { useState, useCallback, useMemo } from 'react'
import { v4 as uuidv4 } from 'uuid'

import type { LyricSegment, LyricSection, TimelineState } from '@/types'
import { SegmentType } from '@/types/enums'
import {
  sortSegmentsByTime,
  findActiveSegment,
  updateSegmentTiming,
  updateSegmentText,
  createSpacerSegment,
  parseLyricsWithGaps,
  layoutLyricItems,
  retimeFollowingSegments,
  logger,
} from '@/utils'
import type { RetimeOptions, RetimeResult } from '@/utils'
import { useHistoryState } from './useHistoryState'

/** Everything undo/redo covers: the lyric lines and the sections holding them */
export interface TimelineDoc {
  segments: LyricSegment[]
  lyricSections: LyricSection[]
}

interface UseTimelineReturn {
  segments: LyricSegment[]
  lyricSections: LyricSection[]
  selectedSegmentId: string | null
  selectedSectionId: string | null
  timelineState: TimelineState
  activeSegment: LyricSegment | null

  // Segment operations
  addSegment: (segment: LyricSegment) => void
  removeSegment: (id: string) => void
  updateSegment: (id: string, updates: Partial<LyricSegment>) => void
  selectSegment: (id: string | null) => void
  clearSegments: () => void
  insertSpacer: (atTime: number, duration?: number) => void

  // Lyric section operations
  addLyricSection: (startTime?: number, endTime?: number) => void
  removeLyricSection: (id: string) => void
  updateLyricSection: (id: string, updates: Partial<LyricSection>) => void
  moveLyricSection: (id: string, startTime: number) => void
  selectLyricSection: (id: string | null) => void

  // Bulk operations
  importLyrics: (text: string, videoDuration: number, startTime?: number, endTime?: number) => void
  appendLyrics: (text: string, sectionStart: number, sectionEnd: number, existingSegmentIds: string[]) => void
  retimeFromSegment: (id: string, options: RetimeOptions) => RetimeResult | null
  /** Replace every line and section, e.g. from an opened project file (undoable) */
  replaceAll: (doc: TimelineDoc) => void

  // History (lyrics and sections - not selection, zoom or style)
  undo: () => void
  redo: () => void
  canUndo: boolean
  canRedo: boolean

  // Timeline controls
  setZoom: (zoom: number) => void
  setScrollPosition: (position: number) => void

  // Queries
  getSegmentAtTime: (time: number) => LyricSegment | null
}

const initialTimelineState: TimelineState = {
  zoom: 1,
  scrollPosition: 0,
  pixelsPerSecond: 50,
}

const emptyDoc: TimelineDoc = { segments: [], lyricSections: [] }

export const MIN_ZOOM = 0.5
export const MAX_ZOOM = 4

function sameSegments(a: LyricSegment[], b: LyricSegment[]) {
  return a.length === b.length && a.every((seg, i) => {
    const other = b[i]
    return seg === other || (
      seg.id === other.id &&
      seg.startTime === other.startTime &&
      seg.endTime === other.endTime &&
      seg.text === other.text &&
      seg.type === other.type
    )
  })
}

function sameSections(a: LyricSection[], b: LyricSection[]) {
  return a.length === b.length && a.every((section, i) => {
    const other = b[i]
    return section === other || (
      section.id === other.id &&
      section.startTime === other.startTime &&
      section.endTime === other.endTime
    )
  })
}

const isInside = (seg: LyricSegment, section: LyricSection) =>
  seg.startTime >= section.startTime && seg.endTime <= section.endTime

/**
 * @param mediaDuration Length of the loaded media - stretching a line never pushes lyrics past it
 */
export function useTimeline(currentTime: number = 0, mediaDuration: number = 0): UseTimelineReturn {
  const {
    state: doc,
    set: setDoc,
    undo,
    redo,
    canUndo,
    canRedo,
  } = useHistoryState<TimelineDoc>(emptyDoc)
  const { segments, lyricSections } = doc

  const [selectedSegmentIdState, setSelectedSegmentId] = useState<string | null>(null)
  const [selectedSectionIdState, setSelectedSectionId] = useState<string | null>(null)
  const [timelineState, setTimelineState] = useState<TimelineState>(initialTimelineState)

  // Undo/redo can remove the selected line or section - a selection that no longer
  // exists reads as none
  const selectedSegmentId = segments.some(seg => seg.id === selectedSegmentIdState)
    ? selectedSegmentIdState
    : null
  const selectedSectionId = lyricSections.some(section => section.id === selectedSectionIdState)
    ? selectedSectionIdState
    : null

  /** Apply a change as one undo step; a change that alters nothing adds no step */
  const change = useCallback((recipe: (prev: TimelineDoc) => TimelineDoc, group?: string) => {
    setDoc(prev => {
      const next = recipe(prev)
      return sameSegments(prev.segments, next.segments) && sameSections(prev.lyricSections, next.lyricSections)
        ? prev
        : next
    }, { group })
  }, [setDoc])

  // Compute active segment based on current time
  const activeSegment = useMemo(() => {
    return findActiveSegment(segments, currentTime)
  }, [segments, currentTime])

  const addSegment = useCallback((segment: LyricSegment) => {
    change(prev => ({ ...prev, segments: sortSegmentsByTime([...prev.segments, segment]) }))
    logger.debug('Segment added:', segment.id)
  }, [change])

  const removeSegment = useCallback((id: string) => {
    change(prev => {
      const segmentToRemove = prev.segments.find(seg => seg.id === id)
      if (!segmentToRemove) return prev

      // A lyric becomes a spacer, so it doesn't leave empty space
      if (segmentToRemove.type !== SegmentType.SPACER) {
        return {
          ...prev,
          segments: prev.segments.map(seg =>
            seg.id === id ? { ...seg, type: SegmentType.SPACER, text: '' } : seg
          ),
        }
      }

      // A spacer is removed and the gap closes - only within its own section
      const containingSection = prev.lyricSections.find(section => isInside(segmentToRemove, section))
      const spacerDuration = segmentToRemove.endTime - segmentToRemove.startTime
      const spacerEnd = segmentToRemove.endTime

      return {
        ...prev,
        segments: prev.segments
          .filter(seg => seg.id !== id)
          .map(seg => {
            if (seg.startTime < spacerEnd) return seg
            const inSameSection = containingSection
              ? isInside(seg, containingSection)
              : !prev.lyricSections.some(section => isInside(seg, section))
            return inSameSection
              ? updateSegmentTiming(seg, seg.startTime - spacerDuration, seg.endTime - spacerDuration)
              : seg
          }),
      }
    })

    setSelectedSegmentId(current => (current === id ? null : current))
    logger.debug('Segment removed/converted:', id)
  }, [change])

  const updateSegment = useCallback((id: string, updates: Partial<LyricSegment>) => {
    const isTiming = updates.startTime !== undefined || updates.endTime !== undefined

    change(prev => {
      const { segments, lyricSections } = prev
      const segmentIndex = segments.findIndex(seg => seg.id === id)
      if (segmentIndex === -1) return prev

      const currentSegment = segments[segmentIndex]

      // Find which section this segment belongs to
      const containingSection = lyricSections.find(section => isInside(currentSegment, section))

      // Calculate the new timing
      const newStartTime = updates.startTime ?? currentSegment.startTime
      let newEndTime = updates.endTime ?? currentSegment.endTime

      // Calculate how much the end time would shift
      let endTimeShift = newEndTime - currentSegment.endTime

      // Extending past the section's spare room grows the section and pushes everything after
      // it (later sections and their lines) along by the overflow. Nothing may be pushed past
      // the end of the media.
      let overflow = 0
      if (containingSection && endTimeShift > 0) {
        // Find all segments in this section after the current one
        const segmentsAfter = segments.filter((seg, idx) =>
          idx > segmentIndex && isInside(seg, containingSection)
        )

        // Find the last segment in the section
        const lastSegmentInSection = segmentsAfter.length > 0
          ? segmentsAfter[segmentsAfter.length - 1]
          : currentSegment

        const room = Math.max(0, containingSection.endTime - lastSegmentInSection.endTime)
        if (endTimeShift > room) {
          // How far the furthest section or line can still move before hitting the media end
          const latestEnd = Math.max(
            containingSection.endTime,
            ...segments.map(seg => seg.endTime),
            ...lyricSections.map(section => section.endTime)
          )
          const pushBudget = mediaDuration > 0 ? Math.max(0, mediaDuration - latestEnd) : Infinity
          overflow = Math.min(endTimeShift - room, pushBudget)
          endTimeShift = room + overflow
          newEndTime = currentSegment.endTime + endTimeShift
        }
      }

      // If no actual shift, just update text if needed
      if (endTimeShift === 0 && updates.startTime === undefined && updates.text !== undefined) {
        return {
          ...prev,
          segments: segments.map(seg => seg.id === id ? updateSegmentText(seg, updates.text!) : seg),
        }
      }

      const sectionEnd = containingSection?.endTime ?? Infinity

      const nextSections = overflow > 0 && containingSection
        ? lyricSections.map(section => {
            if (section.id === containingSection.id) return { ...section, endTime: section.endTime + overflow }
            if (section.startTime >= sectionEnd) {
              return { ...section, startTime: section.startTime + overflow, endTime: section.endTime + overflow }
            }
            return section
          })
        : lyricSections

      const nextSegments = segments.map((seg, index) => {
        // Lines after the grown section move with it
        if (overflow > 0 && seg.startTime >= sectionEnd) {
          return updateSegmentTiming(seg, seg.startTime + overflow, seg.endTime + overflow)
        }

        if (seg.id === id) {
          let newSegment = { ...seg }
          if (isTiming) newSegment = updateSegmentTiming(newSegment, newStartTime, newEndTime)
          if (updates.text !== undefined) newSegment = updateSegmentText(newSegment, updates.text)
          return newSegment
        }

        // Only shift segments that are after AND in the same section
        if (index > segmentIndex && endTimeShift !== 0 && containingSection && isInside(seg, containingSection)) {
          const shiftedStart = seg.startTime + endTimeShift
          const shiftedEnd = seg.endTime + endTimeShift
          if (shiftedStart >= 0) return updateSegmentTiming(seg, shiftedStart, shiftedEnd)
        }

        return seg
      })

      return { segments: sortSegmentsByTime(nextSegments), lyricSections: nextSections }
    }, `${isTiming ? 'segment-timing' : 'segment-text'}:${id}`)
  }, [change, mediaDuration])

  const selectSegment = useCallback((id: string | null) => {
    setSelectedSegmentId(id)
  }, [])

  const clearSegments = useCallback(() => {
    change(prev => ({ ...prev, segments: [] }))
    setSelectedSegmentId(null)
    logger.debug('All segments cleared')
  }, [change])

  const importLyrics = useCallback((text: string, videoDuration: number, startTime: number = 0, endTime?: number) => {
    // Extra empty lines between lines become gaps
    const items = parseLyricsWithGaps(text)
    if (items.length === 0) {
      logger.warn('No lyrics to import')
      return
    }

    const effectiveEndTime = endTime ?? videoDuration
    const newSegments = layoutLyricItems(
      items.map(item => ({ ...item, id: uuidv4() })),
      startTime,
      effectiveEndTime
    )

    // Merge with existing segments - keep segments outside this section's time range
    change(prev => ({
      ...prev,
      segments: sortSegmentsByTime([
        ...prev.segments.filter(seg => seg.endTime <= startTime || seg.startTime >= effectiveEndTime),
        ...newSegments,
      ]),
    }))

    setSelectedSegmentId(null)
    logger.info(`Imported ${newSegments.length} lyric segments from ${startTime}s to ${effectiveEndTime}s`)
  }, [change])

  // Append lyrics to existing segments (redistributes all segments in section)
  const appendLyrics = useCallback((text: string, sectionStart: number, sectionEnd: number, existingSegmentIds: string[]) => {
    // Extra empty lines between the new lines become gaps. Ids made up front keep the updater pure.
    const newItems = parseLyricsWithGaps(text).map(item => ({ ...item, id: uuidv4() }))
    if (newItems.length === 0) {
      logger.warn('No lyrics to append')
      return
    }

    change(prev => {
      // Lines already in the section keep their text, type and id - one slot each
      const existingItems = prev.segments
        .filter(seg => existingSegmentIds.includes(seg.id))
        .map(seg => ({ id: seg.id, text: seg.text, type: seg.type, slots: 1 }))
      const otherSegments = prev.segments.filter(seg => !existingSegmentIds.includes(seg.id))

      // Everything is spread back over the whole section
      const redistributed = layoutLyricItems([...existingItems, ...newItems], sectionStart, sectionEnd)
      return { ...prev, segments: sortSegmentsByTime([...otherSegments, ...redistributed]) }
    })

    logger.info(`Appended ${newItems.length} lines/gaps and redistributed the section`)
  }, [change])

  // Retime all lines after a reference line from its length and cadence
  const retimeFromSegment = useCallback((id: string, options: RetimeOptions) => {
    const result = retimeFollowingSegments(segments, lyricSections, id, options)
    if (!result) return null

    change(() => ({
      segments: result.segments,
      lyricSections: lyricSections.map(section =>
        section.id === result.section.id ? result.section : section
      ),
    }))

    logger.info(`Retimed ${result.retimedCount} segments from reference`, id, options)
    return result
  }, [segments, lyricSections, change])

  const replaceAll = useCallback((next: TimelineDoc) => {
    change(() => next)
    setSelectedSegmentId(null)
    setSelectedSectionId(null)
    logger.info(`Loaded ${next.segments.length} segments in ${next.lyricSections.length} sections`)
  }, [change])

  const setZoom = useCallback((zoom: number) => {
    setTimelineState(prev => ({
      ...prev,
      zoom: Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom)),
    }))
  }, [])

  const setScrollPosition = useCallback((position: number) => {
    setTimelineState(prev => ({
      ...prev,
      scrollPosition: Math.max(0, position),
    }))
  }, [])

  const getSegmentAtTime = useCallback((time: number) => {
    return findActiveSegment(segments, time)
  }, [segments])

  // Insert a spacer at a given time, shifting all following segments
  // If cursor is over a segment, snap to left or right edge based on position
  const insertSpacer = useCallback((atTime: number, duration: number = 2) => {
    change(prev => {
      let insertionPoint = atTime

      const segmentAtCursor = prev.segments.find(seg => atTime >= seg.startTime && atTime < seg.endTime)
      if (segmentAtCursor) {
        // Left half inserts before the segment, right half after it
        const segmentMidpoint = (segmentAtCursor.startTime + segmentAtCursor.endTime) / 2
        insertionPoint = atTime < segmentMidpoint ? segmentAtCursor.startTime : segmentAtCursor.endTime
      }

      // Shift all segments that start at or after the insertion point, then add the spacer
      const shifted = prev.segments.map(seg =>
        seg.startTime >= insertionPoint
          ? updateSegmentTiming(seg, seg.startTime + duration, seg.endTime + duration)
          : seg
      )
      const spacer = createSpacerSegment(insertionPoint, insertionPoint + duration)

      // Sections holding the insertion point (or ending at it) grow; later ones shift
      const nextSections = prev.lyricSections.map(section => {
        if (insertionPoint >= section.startTime && insertionPoint <= section.endTime) {
          return { ...section, endTime: section.endTime + duration }
        }
        if (section.startTime > insertionPoint) {
          return { ...section, startTime: section.startTime + duration, endTime: section.endTime + duration }
        }
        return section
      })

      return { segments: sortSegmentsByTime([...shifted, spacer]), lyricSections: nextSections }
    })

    logger.debug('Spacer inserted at:', atTime, 'duration:', duration)
  }, [change])

  // Lyric Section operations
  const addLyricSection = useCallback((startTime: number = 0, endTime: number = 30) => {
    // Adjacent sections (startTime === section.endTime) are allowed
    const wouldOverlap = lyricSections.some(section =>
      (startTime >= section.startTime && startTime < section.endTime) ||
      (endTime > section.startTime && endTime <= section.endTime) ||
      (startTime < section.startTime && endTime > section.endTime)
    )

    if (wouldOverlap) {
      logger.warn('Cannot add lyric section - would overlap with existing section')
      return
    }

    const newSection: LyricSection = {
      id: uuidv4(),
      startTime,
      endTime,
    }

    change(prev => ({
      ...prev,
      lyricSections: [...prev.lyricSections, newSection].sort((a, b) => a.startTime - b.startTime),
    }))
    setSelectedSectionId(newSection.id)
    logger.info('Lyric section added:', newSection.id, 'from', startTime, 'to', endTime)
  }, [lyricSections, change])

  const removeLyricSection = useCallback((id: string) => {
    // The section goes with every line inside its time range
    change(prev => {
      const sectionToRemove = prev.lyricSections.find(s => s.id === id)
      if (!sectionToRemove) return prev
      return {
        segments: prev.segments.filter(seg =>
          seg.endTime <= sectionToRemove.startTime || seg.startTime >= sectionToRemove.endTime
        ),
        lyricSections: prev.lyricSections.filter(section => section.id !== id),
      }
    })

    setSelectedSectionId(current => (current === id ? null : current))
    setSelectedSegmentId(null)
    logger.debug('Lyric section and its segments removed:', id)
  }, [change])

  // Resize a section; its lines stretch proportionally to fill the new bounds
  const updateLyricSection = useCallback((id: string, updates: Partial<LyricSection>) => {
    change(prev => {
      const currentSection = prev.lyricSections.find(s => s.id === id)
      if (!currentSection) return prev

      const newStartTime = updates.startTime ?? currentSection.startTime
      const newEndTime = updates.endTime ?? currentSection.endTime

      const nextSections = prev.lyricSections
        .map(section => (section.id === id ? { ...section, ...updates } : section))
        .sort((a, b) => a.startTime - b.startTime)

      // Lines overlapping the section's current bounds
      const segmentsInSection = prev.segments.filter(seg =>
        seg.startTime < currentSection.endTime && seg.endTime > currentSection.startTime
      )
      if (segmentsInSection.length === 0) return { ...prev, lyricSections: nextSections }

      const actualFirstStart = Math.min(...segmentsInSection.map(s => s.startTime))
      const actualLastEnd = Math.max(...segmentsInSection.map(s => s.endTime))
      const actualSegmentsDuration = actualLastEnd - actualFirstStart
      if (actualSegmentsDuration === 0) return { ...prev, lyricSections: nextSections }

      const segmentIdsInSection = new Set(segmentsInSection.map(s => s.id))
      const newSectionDuration = newEndTime - newStartTime

      // Map each line's relative position (0 to 1) onto the new bounds
      const nextSegments = prev.segments.map(seg => {
        if (!segmentIdsInSection.has(seg.id)) return seg
        const relativeStart = (seg.startTime - actualFirstStart) / actualSegmentsDuration
        const relativeEnd = (seg.endTime - actualFirstStart) / actualSegmentsDuration
        return {
          ...seg,
          startTime: newStartTime + (relativeStart * newSectionDuration),
          endTime: newStartTime + (relativeEnd * newSectionDuration),
        }
      })

      return { segments: nextSegments, lyricSections: nextSections }
    }, `section-resize:${id}`)
  }, [change])

  // Slide a section and the lines inside it to a new start, keeping their timing
  const moveLyricSection = useCallback((id: string, startTime: number) => {
    change(prev => {
      const section = prev.lyricSections.find(s => s.id === id)
      if (!section) return prev
      const delta = startTime - section.startTime
      if (delta === 0) return prev

      return {
        segments: sortSegmentsByTime(prev.segments.map(seg =>
          isInside(seg, section)
            ? updateSegmentTiming(seg, seg.startTime + delta, seg.endTime + delta)
            : seg
        )),
        lyricSections: prev.lyricSections
          .map(s => s.id === id ? { ...s, startTime: s.startTime + delta, endTime: s.endTime + delta } : s)
          .sort((a, b) => a.startTime - b.startTime),
      }
    }, `section-move:${id}`)
  }, [change])

  const selectLyricSection = useCallback((id: string | null) => {
    setSelectedSectionId(id)
    // Deselect segment when selecting a section
    if (id !== null) {
      setSelectedSegmentId(null)
    }
  }, [])

  return {
    segments,
    lyricSections,
    selectedSegmentId,
    selectedSectionId,
    timelineState,
    activeSegment,
    addSegment,
    removeSegment,
    updateSegment,
    selectSegment,
    clearSegments,
    insertSpacer,
    addLyricSection,
    removeLyricSection,
    updateLyricSection,
    moveLyricSection,
    selectLyricSection,
    importLyrics,
    appendLyrics,
    retimeFromSegment,
    replaceAll,
    undo,
    redo,
    canUndo,
    canRedo,
    setZoom,
    setScrollPosition,
    getSegmentAtTime,
  }
}
