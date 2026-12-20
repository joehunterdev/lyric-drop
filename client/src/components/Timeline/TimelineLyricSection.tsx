import { useRef, useCallback, useState } from 'react'
import { cn } from '@/utils'
import type { LyricSection } from '@/types'

interface TimelineLyricSectionProps {
  section: LyricSection
  isSelected: boolean
  pixelsPerSecond: number
  minTime: number  // Can't move/resize the left edge before this (previous section, or the visible start)
  maxTime: number  // Can't move/resize the right edge past this (next section, or the visible end)
  onSelect: (id: string) => void
  onUpdate: (id: string, updates: Partial<LyricSection>) => void
  /** Slide the section (and its lines) to a new start time */
  onMove: (id: string, startTime: number) => void
}

type DragType = 'left' | 'right' | 'move' | null

interface DragState {
  type: 'left' | 'right' | 'move'
  startX: number
  startStartTime: number
  startEndTime: number
  /** A move only starts once the pointer has travelled a few px, so a click doesn't nudge it */
  moved: boolean
}

const HANDLE_WIDTH = 12 // pixels - wide enough for a finger
const MOVE_THRESHOLD = 3 // pixels

export function TimelineLyricSection({
  section,
  isSelected,
  pixelsPerSecond,
  minTime,
  maxTime,
  onSelect,
  onUpdate,
  onMove,
}: TimelineLyricSectionProps) {
  const sectionRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<DragState | null>(null)
  const [dragType, setDragType] = useState<DragType>(null)
  const [isDragging, setIsDragging] = useState(false)

  // Calculate position and width
  const left = section.startTime * pixelsPerSecond
  const width = Math.max((section.endTime - section.startTime) * pixelsPerSecond, 40)

  // A section already past a bound (e.g. trimmed off) may stay there, just not go further
  const lowerBound = Math.min(minTime, section.startTime)
  const upperBound = Math.max(maxTime, section.endTime)

  // Pointer events (not mouse events) so dragging works with mouse, touch and pen.
  // The pressed element captures the pointer, so the drag keeps tracking outside it.
  const handlePointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>, type: 'left' | 'right' | 'move') => {
    if (e.button !== 0) return
    // Edges need the section selected first. The body drags straight away with a mouse; a
    // finger has to select it first so swiping over it still scrolls the timeline.
    if (!isSelected && (type !== 'move' || e.pointerType !== 'mouse')) {
      onSelect(section.id)
      return
    }
    if (!isSelected) onSelect(section.id)

    // Not a timeline pan/scrub as well
    e.stopPropagation()
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)

    dragRef.current = {
      type,
      startX: e.clientX,
      startStartTime: section.startTime,
      startEndTime: section.endTime,
      moved: false,
    }
    setDragType(type)
    setIsDragging(true)
  }, [isSelected, section.id, section.startTime, section.endTime, onSelect])

  const handlePointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag) return

    const deltaX = e.clientX - drag.startX
    if (!drag.moved && Math.abs(deltaX) < MOVE_THRESHOLD) return
    drag.moved = true
    const deltaTime = deltaX / pixelsPerSecond

    if (drag.type === 'move') {
      // Slide the whole section, keeping its length, between its neighbours
      const length = drag.startEndTime - drag.startStartTime
      const newStartTime = Math.max(lowerBound, Math.min(drag.startStartTime + deltaTime, upperBound - length))
      onMove(section.id, newStartTime)
    } else if (drag.type === 'left') {
      // Adjust start time - can't go before the lower bound, can't go past end - 1
      const newStartTime = Math.max(lowerBound, Math.min(drag.startStartTime + deltaTime, drag.startEndTime - 1))
      onUpdate(section.id, { startTime: newStartTime })
    } else {
      // Adjust end time - can't go before start + 1, can't exceed the upper bound
      const newEndTime = Math.max(drag.startStartTime + 1, Math.min(drag.startEndTime + deltaTime, upperBound))
      onUpdate(section.id, { endTime: newEndTime })
    }
  }, [pixelsPerSecond, lowerBound, upperBound, section.id, onUpdate, onMove])

  const handlePointerUp = useCallback(() => {
    dragRef.current = null
    setDragType(null)
    setIsDragging(false)
  }, [])

  // Handle click to select
  const handleClick = useCallback((e: React.MouseEvent) => {
    e.stopPropagation()
    if (!isDragging) {
      onSelect(section.id)
    }
  }, [isDragging, section.id, onSelect])

  return (
    <div
      ref={sectionRef}
      className={cn(
        'absolute top-1 bottom-1 rounded-md transition-colors',
        'bg-primary/20 border-2 border-primary/50 hover:border-primary',
        dragType === 'move' ? 'cursor-grabbing' : 'cursor-grab',
        // Selected: a finger drags the section instead of scrolling the timeline
        isSelected && 'ring-2 ring-primary ring-offset-1 ring-offset-timeline-bg border-primary touch-none',
        isDragging && 'opacity-80'
      )}
      style={{
        left,
        width,
      }}
      onClick={handleClick}
      onPointerDown={(e) => handlePointerDown(e, 'move')}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      title="Drag to move the section and its lines"
    >
      {/* Section label */}
      <div className="px-2 py-0.5 text-xs text-primary truncate select-none h-full flex items-center">
        Lyric Section
      </div>

      {/* Left Resize Handle - only show when selected */}
      {isSelected && (
        <div
          className={cn(
            'absolute left-0 top-0 bottom-0 cursor-ew-resize touch-none',
            'bg-primary/50 hover:bg-primary/80 rounded-l transition-colors',
            dragType === 'left' && 'bg-primary'
          )}
          style={{ width: HANDLE_WIDTH }}
          onPointerDown={(e) => {
            e.stopPropagation()
            handlePointerDown(e, 'left')
          }}
          onPointerMove={(e) => {
            e.stopPropagation()
            handlePointerMove(e)
          }}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        />
      )}

      {/* Right Resize Handle - only show when selected */}
      {isSelected && (
        <div
          className={cn(
            'absolute right-0 top-0 bottom-0 cursor-ew-resize touch-none',
            'bg-primary/50 hover:bg-primary/80 rounded-r transition-colors',
            dragType === 'right' && 'bg-primary'
          )}
          style={{ width: HANDLE_WIDTH }}
          onPointerDown={(e) => {
            e.stopPropagation()
            handlePointerDown(e, 'right')
          }}
          onPointerMove={(e) => {
            e.stopPropagation()
            handlePointerMove(e)
          }}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        />
      )}
    </div>
  )
}
