import { useState, useMemo, useCallback, useEffect, useRef } from 'react'
import { Settings, FileText, Palette } from 'lucide-react'

import { useMediaPlayer, useImageBackground, useTimeline, useCanvasExport, useWaveform, useMediaQuery, useViewportInsets, useFFmpeg, useKeyboardShortcuts, useProjectFile, DESKTOP_QUERY } from '@/hooks'
import type { ExportSource } from '@/hooks/useCanvasExport'
import { SettingsProvider, OverlayProvider, useOverlay, useSettings } from '@/contexts'
import { VideoPlayer } from '@/components/VideoPlayer'
import { ImageStage } from '@/components/ImageStage'
import { Timeline, RetimePanel } from '@/components/Timeline'
import { LyricEditor, LyricStrip } from '@/components/LyricEditor'
import { StylePanel } from '@/components/StylePanel'
import { ExportButton, ExportProgress } from '@/components/ExportButton'
import { Sidebar, LanguageNav, ShortcutsDialog, type AppView } from '@/components/layout'
import { VideoConverter, ConversionOverlay } from '@/components/VideoConverter'
import { Button } from '@/components/ui/button'
import { DockedSheet, type SheetSnap } from '@/components/ui/docked-sheet'
import { NewTabLink } from '@/components/ui/new-tab-link'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { SourceMode, OutputFormat, ImageFit, ExportStatus, StageSize, SegmentType } from '@/types'
import type { TrimRange } from '@/types'
import {
  isImageFile,
  validateImageFile,
  validateVideoFile,
  retimeFollowingSegments,
  getVideoDuration,
  UndecodableVideoError,
} from '@/utils'
import type { RetimeOptions, ProjectData } from '@/utils'
import './index.css'

/** Shown in the paused preview when no lyric is selected or on screen */
const SAMPLE_LYRIC = 'Sample lyric line'
/** One frame at 30 fps - what , and . step the playhead by */
const FRAME_STEP = 1 / 30

function AppContent() {
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [stageSize, setStageSize] = useState<StageSize>(StageSize.COMPACT)
  // Slot in the timeline toolbar where the image stage renders its mobile icon row
  const [menuSlot, setMenuSlot] = useState<HTMLElement | null>(null)
  // Mobile toolbar under the stage: stage icons by default, timeline tools after touching the timeline
  const [timelineToolsOpen, setTimelineToolsOpen] = useState(false)
  // Mobile: Lyrics / Style live in a docked panel (desktop keeps the sidebar tabs)
  const isDesktop = useMediaQuery(DESKTOP_QUERY)
  // Keeps the mobile shell and docked panel sized to what's visible when the keyboard is up
  useViewportInsets()
  const [mobileSheet, setMobileSheet] = useState<'lyrics' | 'style' | 'retime' | null>(null)
  const [sheetSnap, setSheetSnap] = useState<SheetSnap>('half')
  const [currentView, setCurrentView] = useState<AppView>('editor')
  const [sourceMode, setSourceMode] = useState<SourceMode>(SourceMode.VIDEO)
  const [outputFormat, setOutputFormat] = useState<OutputFormat>(OutputFormat.REEL)
  const [imageFit, setImageFit] = useState<ImageFit>(ImageFit.COVER)
  const { style, lyricBoxes, setStyle, setLyricBox } = useOverlay()
  const { settings } = useSettings()
  const lyricBox = lyricBoxes[outputFormat]

  const {
    mediaRef,
    mediaState,
    loadVideo,
    loadAudio,
    play,
    pause,
    seek,
    reset: resetMedia,
  } = useMediaPlayer()

  const { image, loadImage, clearImage } = useImageBackground()
  const waveform = useWaveform(mediaState.file)

  // Export range. Remembers which media it was set for, so loading another file starts
  // from its full length without needing an effect to reset it.
  const [trimState, setTrimState] = useState<{ url: string | null; range: TrimRange }>({
    url: null,
    range: { start: 0, end: 0 },
  })
  const trim = useMemo<TrimRange>(() => {
    const full = { start: 0, end: mediaState.duration }
    if (trimState.url !== mediaState.url) return full
    const start = Math.min(trimState.range.start, mediaState.duration)
    return { start, end: Math.min(trimState.range.end, mediaState.duration) || full.end }
  }, [trimState, mediaState.url, mediaState.duration])
  const handleTrimChange = useCallback(
    (range: TrimRange) => setTrimState({ url: mediaState.url, range }),
    [mediaState.url]
  )

  // Switching source clears the loaded media; lyrics are kept
  const changeSourceMode = useCallback((mode: SourceMode) => {
    if (mode === sourceMode) return
    resetMedia()
    clearImage()
    setSourceMode(mode)
  }, [sourceMode, resetMedia, clearImage])

  // In-browser conversion for videos whose codec the browser can't decode
  const { progress: conversionProgress, transcodeToMp4, cancel: cancelTranscode } = useFFmpeg()
  const [convertingFile, setConvertingFile] = useState<string | null>(null)
  const conversionCancelledRef = useRef(false)

  /** The file itself if the browser can play it, an MP4 conversion of it, or null if the user backed out */
  const convertIfUndecodable = useCallback(async (file: File): Promise<File | null> => {
    try {
      await getVideoDuration(file)
      return file
    } catch (error) {
      if (!(error instanceof UndecodableVideoError)) throw error
    }

    const shouldConvert = window.confirm(
      `Your browser can't play the video format in "${file.name}" ` +
      '(common with iPhone HEVC or ProRes .mov files).\n\n' +
      'Convert it to MP4 now? It runs on your device and can take a few minutes for long clips.'
    )
    if (!shouldConvert) return null

    conversionCancelledRef.current = false
    setConvertingFile(file.name)
    try {
      const converted = await transcodeToMp4(file, { preset: 'ultrafast' })
      if (conversionCancelledRef.current) return null
      if (!converted) {
        throw new Error(
          "Couldn't convert this video in the browser. " +
          'Please convert it to MP4 (H.264) with HandBrake (free) or CloudConvert.'
        )
      }
      return converted
    } finally {
      setConvertingFile(null)
    }
  }, [transcodeToMp4])

  const cancelConversion = useCallback(() => {
    conversionCancelledRef.current = true
    cancelTranscode()
  }, [cancelTranscode])

  // The empty stage takes an image or a video - the file decides the mode.
  // Validate before switching so a bad file doesn't clear what's loaded.
  const loadStageFile = useCallback(async (file: File) => {
    const isImage = isImageFile(file)
    const validation = isImage ? validateImageFile(file) : validateVideoFile(file)
    if (!validation.valid) {
      throw new Error(isImage
        ? validation.error
        : `${validation.error}\n\nPlease convert your video using HandBrake (free) or an online converter like CloudConvert.`)
    }

    if (isImage) {
      changeSourceMode(SourceMode.IMAGE)
      await loadImage(file)
      return
    }

    // Make sure the browser can decode it before switching, so a failure keeps what's loaded.
    // Codecs it can't play (HEVC / ProRes .mov) can be converted to MP4 on the device.
    const playable = await convertIfUndecodable(file)
    if (!playable) return

    changeSourceMode(SourceMode.VIDEO)
    await loadVideo(playable)
  }, [changeSourceMode, loadImage, loadVideo, convertIfUndecodable])

  const exportSource = useMemo<ExportSource>(() => (
    sourceMode === SourceMode.IMAGE
      ? { kind: 'image', image, format: outputFormat, fit: imageFit, overlay: { style, box: lyricBox } }
      : { kind: 'video', style, lyricBoxes }
  ), [sourceMode, image, outputFormat, imageFit, style, lyricBox, lyricBoxes])

  const {
    segments,
    lyricSections,
    selectedSegmentId,
    selectedSectionId,
    timelineState,
    activeSegment,
    selectSegment,
    updateSegment,
    removeSegment,
    insertSpacer,
    importLyrics,
    appendLyrics,
    setZoom,
    addLyricSection,
    removeLyricSection,
    updateLyricSection,
    moveLyricSection,
    selectLyricSection,
    retimeFromSegment,
    replaceAll,
    undo,
    redo,
    canUndo,
    canRedo,
  } = useTimeline(mediaState.currentTime, mediaState.duration)

  // Project file: lyrics, timing and look, saved to disk and opened again later.
  // The media isn't in the file - only its name and length, to spot a mismatch.
  const isTrimmed = trim.start > 0 || (trim.end > 0 && trim.end < mediaState.duration)
  const project = useMemo<ProjectData>(() => ({
    segments,
    lyricSections,
    style,
    lyricBoxes,
    outputFormat,
    imageFit,
    trim: isTrimmed ? trim : null,
    media: mediaState.file ? { name: mediaState.file.name, duration: mediaState.duration } : null,
  }), [segments, lyricSections, style, lyricBoxes, outputFormat, imageFit, isTrimmed, trim, mediaState.file, mediaState.duration])

  const applyProject = useCallback((opened: ProjectData) => {
    replaceAll({ segments: opened.segments, lyricSections: opened.lyricSections })
    setStyle(opened.style)
    for (const format of Object.values(OutputFormat)) setLyricBox(format, opened.lyricBoxes[format])
    setOutputFormat(opened.outputFormat)
    setImageFit(opened.imageFit)
    // The export range belongs to the loaded media, so it only comes back with media loaded
    if (opened.trim && mediaState.url) {
      const end = Math.min(opened.trim.end, mediaState.duration)
      if (opened.trim.start < end) handleTrimChange({ start: opened.trim.start, end })
    }
  }, [replaceAll, setStyle, setLyricBox, mediaState.url, mediaState.duration, handleTrimChange])

  const { saveProject, openProject } = useProjectFile({ project, onOpen: applyProject })

  const sampleText = segments.find(seg => seg.id === selectedSegmentId)?.text || SAMPLE_LYRIC

  // Auto-time (retime) settings live here so they survive closing the panel. The panel shows
  // under the timeline toolbar on desktop and in the docked sheet on mobile.
  const [desktopRetimeOpen, setDesktopRetimeOpen] = useState(false)
  const [cadence, setCadence] = useState(0)
  const [bpm, setBpm] = useState('')
  const retimeOptions = useMemo<RetimeOptions>(() => ({
    cadence: cadence / 100,
    bpm: parseFloat(bpm) > 0 ? parseFloat(bpm) : null,
    mediaDuration: mediaState.duration,
  }), [cadence, bpm, mediaState.duration])
  const retimePreview = useMemo(() => (
    selectedSegmentId
      ? retimeFollowingSegments(segments, lyricSections, selectedSegmentId, retimeOptions)
      : null
  ), [segments, lyricSections, selectedSegmentId, retimeOptions])
  const applyRetime = () => {
    if (selectedSegmentId) retimeFromSegment(selectedSegmentId, retimeOptions)
  }

  // Export lives here so the header can show its progress next to the button
  const { exportVideo, cancelExport, progress: exportProgress } = useCanvasExport({
    mediaRef,
    segments,
    source: exportSource,
    fileFormat: settings.exportFormat,
    trim,
  })
  const canExport = mediaState.isLoaded && segments.length > 0 &&
    (exportSource.kind === 'video' || !!exportSource.image)
  const isExporting = exportProgress.status === ExportStatus.PREPARING ||
    exportProgress.status === ExportStatus.PROCESSING

  // Playback follows the export range: play starts at the trim start (when the playhead is
  // outside the range or the end was reached) and stops at the trim end.
  const togglePlayback = useCallback(() => {
    if (mediaState.isPlaying) {
      pause()
      return
    }
    const atEnd = trim.end > 0 && mediaState.currentTime >= trim.end - 0.05
    if (mediaState.currentTime < trim.start || atEnd) seek(trim.start)
    play()
  }, [mediaState.isPlaying, mediaState.currentTime, trim, play, pause, seek])

  const isTrimActive = trim.end > 0 && trim.end < mediaState.duration - 0.05
  useEffect(() => {
    if (!mediaState.isPlaying || isExporting || !isTrimActive) return
    let frame = 0
    const check = () => {
      const media = mediaRef.current
      if (media && media.currentTime >= trim.end) {
        media.pause()
        seek(trim.end)
        return
      }
      frame = requestAnimationFrame(check)
    }
    frame = requestAnimationFrame(check)
    return () => cancelAnimationFrame(frame)
  }, [mediaState.isPlaying, isExporting, isTrimActive, trim.end, mediaRef, seek])

  const [shortcutsOpen, setShortcutsOpen] = useState(false)

  const seekBy = (delta: number) => {
    if (!mediaState.isLoaded) return
    seek(Math.max(0, Math.min(mediaState.duration, mediaState.currentTime + delta)))
  }

  // Up/Down walk the lyric lines (gaps skipped); with none selected they start from the playhead
  const selectAdjacentLine = (direction: 1 | -1) => {
    const lines = segments.filter(seg => seg.type === SegmentType.LYRIC)
    if (lines.length === 0) return
    const index = lines.findIndex(seg => seg.id === selectedSegmentId)
    const next = index !== -1
      ? lines[Math.max(0, Math.min(lines.length - 1, index + direction))]
      : direction === 1
        ? lines.find(seg => seg.startTime >= mediaState.currentTime) ?? lines[lines.length - 1]
        : [...lines].reverse().find(seg => seg.startTime < mediaState.currentTime) ?? lines[0]
    selectSegment(next.id)
    if (mediaState.isLoaded) seek(next.startTime)
  }

  const deleteSelection = () => {
    if (selectedSegmentId) removeSegment(selectedSegmentId)
    else if (selectedSectionId) removeLyricSection(selectedSectionId)
  }

  // Editor shortcuts. They step aside while typing or on a focused control, and pause
  // mid-export (export drives playback) and while the shortcuts list is open.
  useKeyboardShortcuts([
    { keys: ['mod+z'], run: undo, repeat: true },
    { keys: ['mod+shift+z', 'mod+y'], run: redo, repeat: true },
    { keys: ['Space'], run: togglePlayback },
    { keys: ['ArrowLeft'], run: () => seekBy(-1), repeat: true },
    { keys: ['ArrowRight'], run: () => seekBy(1), repeat: true },
    { keys: ['shift+ArrowLeft'], run: () => seekBy(-5), repeat: true },
    { keys: ['shift+ArrowRight'], run: () => seekBy(5), repeat: true },
    { keys: [','], run: () => seekBy(-FRAME_STEP), repeat: true },
    { keys: ['.'], run: () => seekBy(FRAME_STEP), repeat: true },
    { keys: ['Home'], run: () => mediaState.isLoaded && seek(trim.start) },
    { keys: ['End'], run: () => mediaState.isLoaded && seek(trim.end || mediaState.duration) },
    { keys: ['ArrowUp'], run: () => selectAdjacentLine(-1), repeat: true },
    { keys: ['ArrowDown'], run: () => selectAdjacentLine(1), repeat: true },
    { keys: ['Delete', 'Backspace'], run: deleteSelection },
    { keys: ['Escape'], run: () => { selectSegment(null); selectLyricSection(null) } },
    { keys: ['+', '='], run: () => setZoom(timelineState.zoom + 0.5), repeat: true },
    { keys: ['-', '_'], run: () => setZoom(timelineState.zoom - 0.5), repeat: true },
    { keys: ['?'], run: () => setShortcutsOpen(true) },
  ], { enabled: currentView === 'editor' && !isExporting && !shortcutsOpen })

  // Mobile: a tap on the stage that only dismisses the docked panel or swaps the toolbar
  // back to the stage icons must not also play/pause. Whether the tap does that is decided
  // on pointer down, before those states reset.
  const stageTapIsDismissRef = useRef(false)
  const handleStagePointerDown = () => {
    stageTapIsDismissRef.current = !isDesktop &&
      (timelineToolsOpen || (mobileSheet !== null && mobileSheet !== 'retime'))
    setTimelineToolsOpen(false)
  }
  const handleStageTap = () => {
    if (stageTapIsDismissRef.current) {
      stageTapIsDismissRef.current = false
      return
    }
    togglePlayback()
  }

  // Lyrics opens tall (room to write), Style opens half so the preview stays visible
  const toggleMobileSheet = (kind: 'lyrics' | 'style' | 'retime') => {
    if (mobileSheet === kind) {
      setMobileSheet(null)
      return
    }
    if (!mobileSheet) setSheetSnap(kind === 'lyrics' ? 'tall' : 'half')
    setMobileSheet(kind)
  }

  const retimePanel = (embedded: boolean) => (
    <RetimePanel
      embedded={embedded}
      preview={retimePreview}
      cadence={cadence}
      bpm={bpm}
      onCadenceChange={setCadence}
      onBpmChange={setBpm}
      onApply={applyRetime}
      onClose={embedded ? undefined : () => setDesktopRetimeOpen(false)}
    />
  )

  const lyricEditor = (
    <LyricEditor
      embedded={!isDesktop}
      segments={segments}
      lyricSections={lyricSections}
      selectedSegmentId={selectedSegmentId}
      selectedSectionId={selectedSectionId}
      videoDuration={mediaState.duration}
      currentTime={mediaState.currentTime}
      onImportLyrics={importLyrics}
      onAppendLyrics={appendLyrics}
      onSelectSegment={selectSegment}
      onUpdateSegment={updateSegment}
      onRemoveSegment={removeSegment}
      onInsertSpacer={insertSpacer}
      onAddLyricSection={addLyricSection}
      onRemoveLyricSection={removeLyricSection}
      onSelectSection={selectLyricSection}
      onSaveProject={saveProject}
      onOpenProject={openProject}
    />
  )
  const stylePanel = <StylePanel isImageMode={sourceMode === SourceMode.IMAGE} embedded={!isDesktop} />

  return (
    // Mobile: exactly the visible height, header fixed on top, the rest scrolls inside.
    // Desktop: normal page flow (the scroll wrapper below is `contents`).
    <div className="flex h-[var(--app-height,100dvh)] flex-col bg-background lg:h-auto lg:min-h-screen">
      {/* Header */}
      <header className="border-b border-border px-3 lg:px-4 py-3 pt-[calc(0.75rem+env(safe-area-inset-top))] lg:pt-3 bg-[rgba(0,0,0,0.8)]">
        <div className="max-w-7xl mx-auto flex items-center justify-between">
          <button
            type="button"
            onClick={() => setCurrentView('editor')}
            className="flex items-center gap-2.5 shrink-0 rounded-md transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            aria-label="Lyric Drop home"
          >
            <img
              src="/logo.png"
              alt=""
              aria-hidden="true"
              className="h-7 w-7 object-contain"
            />
            <span className="text-xl font-extrabold tracking-tight text-foreground">
              <span className="text-secondary">Lyric</span>Drop
            </span>
          </button>
          {/* Export progress - only takes space while exporting */}
          {currentView === 'editor' && (
            <ExportProgress
              progress={exportProgress}
              onDismiss={cancelExport}
              className="flex-1 max-w-md mx-6"
            />
          )}
          <div className="flex items-center gap-2">
            {/* Content Pages Nav (EN / ES dropdowns) */}
            <LanguageNav />
            {/* View Switcher - desktop only; on mobile it lives in the slide panel */}
            <div className="hidden md:flex gap-1 mr-2">
              <Button
                variant={currentView === 'editor' ? 'default' : 'ghost'}
                size="sm"
                onClick={() => setCurrentView('editor')}
              >
                Editor
              </Button>
              <Button
                variant={currentView === 'converter' ? 'default' : 'ghost'}
                size="sm"
                onClick={() => setCurrentView('converter')}
              >
                Converter
              </Button>
            </div>
            {currentView === 'editor' && (
              <ExportButton
                progress={exportProgress}
                onExport={exportVideo}
                onCancel={cancelExport}
                disabled={!canExport}
              />
            )}
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setSidebarOpen(true)}
              title="Settings"
            >
              <Settings className="w-5 h-5" />
            </Button>
          </div>
        </div>
      </header>
      
      {/* Main Content */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto overflow-x-hidden lg:contents">
      <main className="flex-1 min-w-0">
        {currentView === 'editor' ? (
          <div className="max-w-7xl mx-auto px-2 py-2 lg:p-4">
            {/* Mobile order: video -> timeline -> lyrics/style.
                Desktop: video + lyrics side by side, timeline full width below. */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 lg:gap-6 lg:items-start">
              {/* Video Player - Left/Center */}
              <div
                className="order-1 lg:col-span-2"
                onPointerDownCapture={handleStagePointerDown}
              >
                {/* Source Mode Switcher - disabled for now: the empty stage picks the mode from the file type
                <div className="flex gap-1 mb-4">
                  <Button
                    variant={sourceMode === SourceMode.VIDEO ? 'default' : 'outline'}
                    size="sm"
                    onClick={() => changeSourceMode(SourceMode.VIDEO)}
                  >
                    <FileVideo className="w-4 h-4 mr-2" />
                    Video
                  </Button>
                  <Button
                    variant={sourceMode === SourceMode.IMAGE ? 'default' : 'outline'}
                    size="sm"
                    onClick={() => changeSourceMode(SourceMode.IMAGE)}
                  >
                    <ImageIcon className="w-4 h-4 mr-2" />
                    Image + Audio
                  </Button>
                </div>
                */}

                {sourceMode === SourceMode.IMAGE ? (
                  <ImageStage
                    mediaRef={mediaRef}
                    mediaState={mediaState}
                    image={image}
                    activeSegment={activeSegment}
                    sampleText={sampleText}
                    format={outputFormat}
                    fit={imageFit}
                    onFormatChange={setOutputFormat}
                    onFitChange={setImageFit}
                    onLoadImage={loadImage}
                    onLoadStageFile={loadStageFile}
                    onLoadAudio={loadAudio}
                    onTogglePlayPause={handleStageTap}
                    onSeek={seek}
                    stageSize={stageSize}
                    menuSlot={menuSlot}
                  />
                ) : (
                  <VideoPlayer
                    mediaRef={mediaRef}
                    mediaState={mediaState}
                    activeSegment={activeSegment}
                    sampleText={sampleText}
                    onLoadFile={loadStageFile}
                    onTogglePlayPause={handleStageTap}
                    onSeek={seek}
                    stageSize={stageSize}
                    menuSlot={menuSlot}
                  />
                )}
              </div>

              {/* Lyrics / Style - desktop right sidebar; capped height + internal scroll.
                  On mobile they open from the menu row in a docked panel instead. */}
              {isDesktop && (
              <div className="lg:order-2 lg:col-span-1 lg:h-[80vh] overflow-hidden flex flex-col">
                <Tabs defaultValue="lyrics" className="flex-1 min-h-0">
                  <TabsList className="w-full">
                    <TabsTrigger value="lyrics">
                      <FileText /> Lyrics
                    </TabsTrigger>
                    <TabsTrigger value="style">
                      <Palette /> Style
                    </TabsTrigger>
                  </TabsList>
                  <TabsContent value="lyrics" className="min-h-0 overflow-hidden flex flex-col">
                    {lyricEditor}
                  </TabsContent>
                  <TabsContent value="style" className="min-h-0 overflow-hidden flex flex-col">
                    {stylePanel}
                  </TabsContent>
                </Tabs>
              </div>
              )}

              {/* Timeline - full width */}
              <div className="order-2 lg:order-3 lg:col-span-3 min-w-0">
                <Timeline
                  segments={segments}
                  lyricSections={lyricSections}
                  selectedSegmentId={selectedSegmentId}
                  selectedSectionId={selectedSectionId}
                  currentTime={mediaState.currentTime}
                  duration={mediaState.duration}
                  timelineState={timelineState}
                  waveform={waveform}
                  isPlaying={mediaState.isPlaying}
                  onSelectSegment={selectSegment}
                  onUpdateSegment={updateSegment}
                  onInsertSpacer={insertSpacer}
                  onSelectSection={selectLyricSection}
                  onUpdateSection={updateLyricSection}
                  onMoveSection={moveLyricSection}
                  onAddSection={addLyricSection}
                  onSeek={seek}
                  onPause={pause}
                  onZoom={setZoom}
                  onUndo={undo}
                  onRedo={redo}
                  canUndo={canUndo}
                  canRedo={canRedo}
                  onShowShortcuts={() => setShortcutsOpen(true)}
                  retimeOpen={isDesktop ? desktopRetimeOpen : mobileSheet === 'retime'}
                  onRetimeToggle={() => (isDesktop ? setDesktopRetimeOpen(open => !open) : toggleMobileSheet('retime'))}
                  retimePanel={isDesktop ? retimePanel(false) : undefined}
                  hasMobileMenu
                  mobileMenuExtra={
                    <>
                      <Button
                        variant={mobileSheet === 'lyrics' ? 'secondary' : 'outline'}
                        size="icon"
                        data-docked-sheet-toggle
                        onClick={() => toggleMobileSheet('lyrics')}
                        aria-label="Lyrics"
                        title="Lyrics"
                      >
                        <FileText />
                      </Button>
                      <Button
                        variant={mobileSheet === 'style' ? 'secondary' : 'outline'}
                        size="icon"
                        data-docked-sheet-toggle
                        onClick={() => toggleMobileSheet('style')}
                        aria-label="Style"
                        title="Style"
                      >
                        <Palette />
                      </Button>
                    </>
                  }
                  toolsOpen={timelineToolsOpen}
                  onToolsOpenChange={setTimelineToolsOpen}
                  stageSize={stageSize}
                  onStageSizeChange={setStageSize}
                  trim={trim}
                  onTrimChange={handleTrimChange}
                  onMenuSlotChange={setMenuSlot}
                />
              </div>

              {/* Mobile: quick inline lyric editing under the timeline (full editor via the panel) */}
              {!isDesktop && (
                <LyricStrip
                  className="order-3"
                  segments={segments}
                  lyricSections={lyricSections}
                  selectedSegmentId={selectedSegmentId}
                  selectedSectionId={selectedSectionId}
                  videoDuration={mediaState.duration}
                  onSelectSegment={selectSegment}
                  onUpdateSegment={updateSegment}
                  onRemoveSegment={removeSegment}
                  onImportLyrics={importLyrics}
                  onAppendLyrics={appendLyrics}
                  onAddLyricSection={addLyricSection}
                  onSeek={seek}
                  onOpenFull={() => {
                    setSheetSnap('tall')
                    setMobileSheet('lyrics')
                  }}
                />
              )}
            </div>

            {!isDesktop && (
              <DockedSheet
                open={mobileSheet !== null}
                onClose={() => setMobileSheet(null)}
                title={mobileSheet === 'style' ? 'Style' : mobileSheet === 'retime' ? 'Auto-time' : 'Lyrics'}
                // Auto-time needs the timeline to pick its reference line, so taps there keep it open
                dismissOnOutsideTap={mobileSheet !== 'retime'}
                snap={sheetSnap}
                onSnapChange={setSheetSnap}
              >
                {mobileSheet === 'lyrics' && lyricEditor}
                {mobileSheet === 'style' && stylePanel}
                {mobileSheet === 'retime' && (
                  <div className="min-h-0 flex-1 overflow-y-auto">{retimePanel(true)}</div>
                )}
              </DockedSheet>
            )}
          </div>
        ) : (
          <VideoConverter />
        )}
      </main>

      {shortcutsOpen && <ShortcutsDialog onClose={() => setShortcutsOpen(false)} />}

      {convertingFile && (
        <ConversionOverlay
          fileName={convertingFile}
          status={conversionProgress.status}
          progress={conversionProgress.progress}
          onCancel={cancelConversion}
        />
      )}
      
      {/* Footer */}
      <footer className="border-t border-border px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] mt-auto bg-[rgba(0,0,0,0.8)]">
        <div className="max-w-7xl mx-auto text-center text-sm text-muted-foreground">
          <span className="text-primary font-semibold">Lyric Drop</span> v{__APP_VERSION__} • Built by{' '}
          <NewTabLink
            href="https://joehunter.es"
            className="text-primary hover:text-primary/80 transition-colors"
          >
            Joe Hunter
          </NewTabLink>
        </div>
      </footer>
      </div>

      {/* Sidebar */}
      <Sidebar
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        currentView={currentView}
        onViewChange={setCurrentView}
      />
    </div>
  )
}

function App() {
  return (
    <SettingsProvider>
      <OverlayProvider>
        <AppContent />
      </OverlayProvider>
    </SettingsProvider>
  )
}

export default App
