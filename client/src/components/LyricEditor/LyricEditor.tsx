import { useState, useCallback, useMemo, useRef } from 'react'
import { FileText, Trash2, Plus, Pause, Layers, ChevronDown, ChevronRight, FolderOpen, Download } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { ScrollArea } from '@/components/ui/scroll-area'
import { cn, formatTime, PROJECT_FILE_EXTENSION } from '@/utils'
import type { LyricSegment, LyricSection } from '@/types'
import { SegmentType } from '@/types/enums'

/** Paste box grows with its content up to a cap, then scrolls - a whole song won't push the buttons away */
const IMPORT_TEXTAREA_CLASS = 'min-h-[100px] max-h-[calc(var(--app-height,100dvh)*0.4)] overflow-y-auto resize-none text-base md:text-sm'

/** Import / Cancel row stays pinned to the bottom of the panel while the paste box is in view */
const IMPORT_ACTIONS_CLASS = 'sticky bottom-0 z-10 flex gap-2 bg-card py-2'

interface LyricEditorProps {
  /** Inside the mobile sheet, which already shows the "Lyrics" title - drops the panel's own heading */
  embedded?: boolean
  segments: LyricSegment[]
  lyricSections: LyricSection[]
  selectedSegmentId: string | null
  selectedSectionId: string | null
  videoDuration: number
  currentTime: number
  onImportLyrics: (text: string, duration: number, startTime?: number, endTime?: number) => void
  onAppendLyrics: (text: string, sectionStart: number, sectionEnd: number, existingSegmentIds: string[]) => void
  onSelectSegment: (id: string | null) => void
  onUpdateSegment: (id: string, updates: Partial<LyricSegment>) => void
  onRemoveSegment: (id: string) => void
  onInsertSpacer: (atTime: number, duration?: number) => void
  onAddLyricSection: (startTime?: number, endTime?: number) => void
  onRemoveLyricSection: (id: string) => void
  onSelectSection: (id: string | null) => void
  /** Download the lyrics, timing and style as a project file */
  onSaveProject: () => void
  /** Open a project file picked by the user */
  onOpenProject: (file: File) => void
}

export function LyricEditor({
  embedded = false,
  segments,
  lyricSections,
  selectedSegmentId,
  selectedSectionId,
  videoDuration,
  onImportLyrics,
  onAppendLyrics,
  onSelectSegment,
  onUpdateSegment,
  onRemoveSegment,
  onInsertSpacer,
  onAddLyricSection,
  onRemoveLyricSection,
  onSelectSection,
  onSaveProject,
  onOpenProject,
}: LyricEditorProps) {
  const projectInputRef = useRef<HTMLInputElement>(null)
  const projectInput = (
    <input
      ref={projectInputRef}
      type="file"
      accept={`${PROJECT_FILE_EXTENSION},.json,application/json`}
      className="hidden"
      onChange={e => {
        const file = e.target.files?.[0]
        // Reset so the same file can be opened again
        e.target.value = ''
        if (file) onOpenProject(file)
      }}
    />
  )
  const [lyricsInput, setLyricsInput] = useState('')
  const [isAddingSection, setIsAddingSection] = useState(false)
  const [importingSectionId, setImportingSectionId] = useState<string | null>(null)
  const [expandedSections, setExpandedSections] = useState<Set<string>>(new Set())
  
  // Get segments grouped by which section they belong to
  const getSegmentsInSection = useCallback((section: LyricSection) => {
    return segments.filter(seg => 
      seg.startTime >= section.startTime && seg.endTime <= section.endTime
    )
  }, [segments])
  
  // Get segments not in any section
  const orphanSegments = useMemo(() => {
    return segments.filter(seg => {
      return !lyricSections.some(section => 
        seg.startTime >= section.startTime && seg.endTime <= section.endTime
      )
    })
  }, [segments, lyricSections])
  
  const handleAddSection = useCallback(() => {
    // Find the end of the last section, or start at 0 if no sections exist
    const lastSectionEnd = lyricSections.length > 0
      ? Math.max(...lyricSections.map(s => s.endTime))
      : 0
    
    // New section starts after last section
    const newStart = lastSectionEnd
    
    // Only add if there's room (need at least 1 second)
    if (newStart >= videoDuration - 1) {
      alert('No room for new section. Try resizing or deleting an existing section.')
      return
    }
    
    // New section fills all remaining space to video duration
    const newEnd = videoDuration
    
    onAddLyricSection(newStart, newEnd)
    setIsAddingSection(true)
  }, [onAddLyricSection, videoDuration, lyricSections])
  
  const handleImportToSection = useCallback((sectionId: string) => {
    if (!lyricsInput.trim() || videoDuration === 0) return
    
    const section = lyricSections.find(s => s.id === sectionId)
    if (!section) return
    
    // Check if section already has segments
    const existingSegments = segments.filter(seg => 
      seg.startTime >= section.startTime && seg.endTime <= section.endTime
    )
    
    if (existingSegments.length > 0) {
      // Append to existing - redistribute all segments within section
      const existingIds = existingSegments.map(seg => seg.id)
      onAppendLyrics(lyricsInput, section.startTime, section.endTime, existingIds)
    } else {
      // Fresh import for empty section
      onImportLyrics(lyricsInput, videoDuration, section.startTime, section.endTime)
    }
    
    setLyricsInput('')
    setIsAddingSection(false)
    setImportingSectionId(null)
    // Expand the section to show imported lyrics
    setExpandedSections(prev => new Set([...prev, sectionId]))
  }, [lyricsInput, videoDuration, lyricSections, segments, onImportLyrics, onAppendLyrics])
  
  const toggleSectionExpanded = useCallback((sectionId: string) => {
    setExpandedSections(prev => {
      const next = new Set(prev)
      if (next.has(sectionId)) {
        next.delete(sectionId)
      } else {
        next.add(sectionId)
      }
      return next
    })
  }, [])

  const renderSegment = (segment: LyricSegment, index: number) => {
    const isSpacer = segment.type === SegmentType.SPACER
    
    return (
      <div
        key={segment.id}
        className={cn(
          'p-2 rounded-md border cursor-pointer transition-colors',
          'hover:border-primary/50',
          selectedSegmentId === segment.id
            ? 'border-primary bg-primary/10'
            : isSpacer
              ? 'border-dashed border-muted-foreground/30 bg-muted/20'
              : 'border-border bg-card/50'
        )}
        onClick={() => onSelectSegment(segment.id)}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex-1 min-w-0">
            <div className="text-[10px] text-muted-foreground mb-0.5">
              {index + 1}. {formatTime(segment.startTime)} - {formatTime(segment.endTime)}
              {isSpacer && <span className="ml-1">(Space)</span>}
            </div>
            {isSpacer ? (
              <p className="text-xs text-muted-foreground italic flex items-center gap-1">
                <Pause className="w-3 h-3" /> Pause
              </p>
            ) : selectedSegmentId === segment.id ? (
              <Textarea
                value={segment.text}
                onChange={(e) => onUpdateSegment(segment.id, { text: e.target.value })}
                onClick={(e) => e.stopPropagation()}
                className="min-h-[50px] text-base md:text-sm"
                placeholder="Enter lyrics..."
              />
            ) : (
              <p className="text-sm truncate">
                {segment.text || <span className="text-muted-foreground italic">Empty</span>}
              </p>
            )}
          </div>
          
          <Button
            variant="ghost"
            size="icon"
            className="flex-shrink-0 h-6 w-6 text-destructive hover:text-destructive"
            onClick={(e) => {
              e.stopPropagation()
              onRemoveSegment(segment.id)
            }}
          >
            <Trash2 className="w-3 h-3" />
          </Button>
        </div>
      </div>
    )
  }
  
  // No sections yet - show "Add Lyric Section" prompt
  if (lyricSections.length === 0 && segments.length === 0) {
    return (
      <Card className={cn('h-full', embedded && 'border-0 py-3 shadow-none')}>
        {!embedded && (
          <CardHeader className="pb-3">
            <CardTitle className="text-lg flex items-center gap-2">
              <FileText className="w-5 h-5" />
              Lyrics
            </CardTitle>
          </CardHeader>
        )}
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Add a lyric section to get started. Sections define where lyrics appear in your video.
          </p>
          
          <Button
            onClick={handleAddSection}
            disabled={videoDuration === 0}
            className="w-full"
          >
            <Layers className="w-4 h-4 mr-2" />
            Add Lyric Section
          </Button>
          
          {videoDuration === 0 && (
            <p className="text-sm text-muted-foreground text-center">
              Upload a video first to add lyrics.
            </p>
          )}

          <Button
            variant="outline"
            onClick={() => projectInputRef.current?.click()}
            className="w-full"
            title="Open lyrics, timing and style saved from Lyric Drop"
          >
            <FolderOpen className="w-4 h-4 mr-2" />
            Open saved project
          </Button>
          {projectInput}
        </CardContent>
      </Card>
    )
  }
  
  return (
    <Card className={cn('h-full flex-1 min-h-0 flex flex-col', embedded && 'gap-0 border-0 py-0 shadow-none')}>
      <CardHeader className={cn('flex-shrink-0', embedded ? 'py-2' : 'pb-2')}>
        <div className="flex items-center justify-between">
          <CardTitle className={embedded ? 'text-sm font-normal text-muted-foreground' : 'text-lg'}>
            {embedded ? '' : 'Lyrics '}({segments.filter(s => s.type === SegmentType.LYRIC).length}{embedded ? ' lines' : ''})
          </CardTitle>
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              onClick={() => projectInputRef.current?.click()}
              aria-label="Open project"
              title="Open a saved project"
            >
              <FolderOpen className="w-4 h-4" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              onClick={onSaveProject}
              aria-label="Save project"
              title="Save lyrics, timing and style to a file"
            >
              <Download className="w-4 h-4" />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={handleAddSection}
              title="Add a new lyric section"
              className="text-primary hover:text-primary hover:bg-primary/10"
            >
              <Plus className="w-4 h-4 mr-1" />
              Section
            </Button>
          </div>
          {projectInput}
        </div>
      </CardHeader>
      
      <CardContent className="flex-1 min-h-0 overflow-hidden p-0">
        <ScrollArea className="h-full px-4">
          <div className="space-y-3 pb-4">
            {/* Lyric Sections with nested segments */}
            {lyricSections.map(section => {
              const sectionSegments = getSegmentsInSection(section)
              const isExpanded = expandedSections.has(section.id)
              const isSelected = selectedSectionId === section.id
              // A selected section with no lyrics yet opens straight to the paste box
              // (e.g. one just created by "Set start" on the timeline)
              const isNewSection = (isAddingSection && section === lyricSections[lyricSections.length - 1]) ||
                (isSelected && sectionSegments.length === 0)
              
              return (
                <div
                  key={section.id}
                  className={cn(
                    'rounded-lg border-2 overflow-hidden transition-colors',
                    'border-primary/30 bg-primary/5',
                    isSelected && 'border-primary ring-1 ring-primary'
                  )}
                >
                  {/* Section Header */}
                  <div
                    className={cn(
                      'flex items-center justify-between px-3 py-2 cursor-pointer',
                      'bg-primary/15 hover:bg-primary/25 transition-colors'
                    )}
                    onClick={() => {
                      onSelectSection(section.id)
                      toggleSectionExpanded(section.id)
                    }}
                  >
                    <div className="flex items-center gap-2">
                      {isExpanded || isNewSection ? (
                        <ChevronDown className="w-4 h-4 text-primary" />
                      ) : (
                        <ChevronRight className="w-4 h-4 text-primary" />
                      )}
                      <Layers className="w-4 h-4 text-primary" />
                      <span className="text-sm font-medium text-primary">
                        {formatTime(section.startTime)} - {formatTime(section.endTime)}
                      </span>
                      <span className="text-xs text-primary/70">
                        ({sectionSegments.length} segments)
                      </span>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-6 w-6 text-destructive hover:text-destructive"
                      onClick={(e) => {
                        e.stopPropagation()
                        onRemoveLyricSection(section.id)
                      }}
                    >
                      <Trash2 className="w-3 h-3" />
                    </Button>
                  </div>
                  
                  {/* Section Content - Import or Segments */}
                  {(isExpanded || isNewSection) && (
                    <div className="p-3 space-y-2">
                      {/* Show import textarea for new sections or empty sections (at top) */}
                      {(isNewSection || sectionSegments.length === 0) && (
                        <div className="space-y-2">
                          <Textarea
                            placeholder="Paste lyrics here... Each line becomes a segment."
                            value={lyricsInput}
                            onChange={(e) => setLyricsInput(e.target.value)}
                            className={IMPORT_TEXTAREA_CLASS}
                            autoFocus={isNewSection}
                          />
                          <div className={IMPORT_ACTIONS_CLASS}>
                            <Button
                              size="sm"
                              onClick={() => handleImportToSection(section.id)}
                              disabled={!lyricsInput.trim()}
                              className="flex-1"
                            >
                              Import Lyrics
                            </Button>
                            {isNewSection && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  setIsAddingSection(false)
                                  setImportingSectionId(null)
                                  setLyricsInput('')
                                  // Deselect too, or a selected empty section keeps the paste box open
                                  onSelectSection(null)
                                }}
                              >
                                Cancel
                              </Button>
                            )}
                          </div>
                        </div>
                      )}
                      
                      {/* Segments list */}
                      {sectionSegments.length > 0 && (
                        <div className="space-y-1">
                          {sectionSegments.map((seg, idx) => renderSegment(seg, idx))}
                        </div>
                      )}
                      
                      {/* Add more lyrics - show at bottom when section has segments */}
                      {sectionSegments.length > 0 && (
                        <div className="pt-2 border-t border-border/30">
                          {importingSectionId === section.id ? (
                            <div className="space-y-2">
                              <Textarea
                                placeholder="Paste additional lyrics here..."
                                value={lyricsInput}
                                onChange={(e) => setLyricsInput(e.target.value)}
                                className={IMPORT_TEXTAREA_CLASS}
                                autoFocus
                              />
                              <div className={IMPORT_ACTIONS_CLASS}>
                                <Button
                                  size="sm"
                                  onClick={() => handleImportToSection(section.id)}
                                  disabled={!lyricsInput.trim()}
                                  className="flex-1"
                                >
                                  Add Lyrics
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => {
                                    setImportingSectionId(null)
                                    setLyricsInput('')
                                  }}
                                >
                                  Cancel
                                </Button>
                              </div>
                            </div>
                          ) : (
                            <div className="flex gap-2">
                              <Button
                                variant="ghost"
                                size="sm"
                                className="flex-1 text-muted-foreground hover:text-foreground"
                                onClick={() => {
                                  setImportingSectionId(section.id)
                                  setLyricsInput('')
                                }}
                              >
                                <Plus className="w-3 h-3 mr-1" />
                                Add More Lyrics
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                className="text-muted-foreground hover:text-foreground"
                                onClick={() => {
                                  // If a segment in this section is selected, insert after it
                                  // Otherwise insert after the last segment
                                  const selectedInSection = sectionSegments.find(s => s.id === selectedSegmentId)
                                  const targetSegment = selectedInSection ?? sectionSegments[sectionSegments.length - 1]
                                  if (targetSegment) {
                                    onInsertSpacer(targetSegment.endTime)
                                  }
                                }}
                              >
                                <Pause className="w-3 h-3 mr-1" />
                                Space
                              </Button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
            
            {/* Orphan segments (not in any section) */}
            {orphanSegments.length > 0 && (
              <div className="rounded-lg border border-border/50 bg-muted/20 p-3">
                <div className="text-xs text-muted-foreground mb-2">
                  Segments outside sections
                </div>
                <div className="space-y-1">
                  {orphanSegments.map((seg, idx) => renderSegment(seg, idx))}
                </div>
              </div>
            )}
          </div>
        </ScrollArea>
      </CardContent>
    </Card>
  )
}
