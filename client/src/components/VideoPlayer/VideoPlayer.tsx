import { useRef, useCallback, useState, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { Upload, FileVideo, Move } from 'lucide-react'

import { PlaybackControls } from './PlaybackControls'
import { StagePlayButton } from './StagePlayButton'
import { LyricBoxEditor, LyricBoxControls, SafeZoneOverlay } from '@/components/LyricBox'
import { Button } from '@/components/ui/button'
import { BottomSheet } from '@/components/ui/bottom-sheet'
import { useOverlay } from '@/contexts'
import { useFileDrop, useFontsVersion } from '@/hooks'
import { cn } from '@/utils/cn'
import { OutputFormat, StageSize } from '@/types'
import {
  drawLyricLayer,
  lyricFormatForSize,
  formatMaxFileSize,
  REFERENCE_SIZE,
  ALLOWED_VIDEO_EXTENSIONS,
  ALLOWED_VIDEO_TYPES,
  ALLOWED_IMAGE_EXTENSIONS,
  ALLOWED_IMAGE_TYPES,
} from '@/utils'
import type { MediaState, LyricSegment, LyricBox } from '@/types'

/** Frame shape until the video's metadata arrives */
const DEFAULT_ASPECT = 9 / 16

interface VideoPlayerProps {
  mediaRef: React.RefObject<HTMLMediaElement | null>
  mediaState: MediaState
  activeSegment: LyricSegment | null
  /** Line shown faded while paused with no lyric on screen, so style edits are visible */
  sampleText: string
  /** Takes a video or an image - an image switches to image mode */
  onLoadFile: (file: File) => Promise<void>
  onTogglePlayPause: () => void
  onSeek: (time: number) => void
  /** Mobile preview sizing: compact, full width, or cropped to fill */
  stageSize: StageSize
  /** Mobile: element in the timeline toolbar that the icon row is rendered into */
  menuSlot: HTMLElement | null
}

/**
 * Video-mode preview: the <video> plays as is, and the styled lyric is drawn on a
 * transparent canvas on top with the same code the export uses, so they match.
 */
export function VideoPlayer({
  mediaRef,
  mediaState,
  activeSegment,
  sampleText,
  onLoadFile,
  onTogglePlayPause,
  onSeek,
  stageSize,
  menuSlot,
}: VideoPlayerProps) {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const lyricCanvasRef = useRef<HTMLCanvasElement>(null)
  const [showSafeZones, setShowSafeZones] = useState(false)
  const [boxSheetOpen, setBoxSheetOpen] = useState(false)
  const { style, lyricBoxes, setLyricBox } = useOverlay()
  const fontsVersion = useFontsVersion()

  const loadFile = useCallback(async (file: File) => {
    try {
      await onLoadFile(file)
    } catch (error) {
      alert(error instanceof Error ? error.message : 'Failed to load file')
    }
  }, [onLoadFile])

  const handleFileSelect = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    // Reset input FIRST so same file can be selected again
    e.target.value = ''
    if (file) loadFile(file)
  }, [loadFile])

  // The empty stage also takes a dropped file
  const { isDragging, dropProps } = useFileDrop(loadFile, { disabled: !!mediaState.url })

  const handleUploadClick = useCallback(() => {
    fileInputRef.current?.click()
  }, [])

  // The video's own dimensions, keyed by url so a new file never shows the last one's shape
  const [measured, setMeasured] = useState<{ url: string; width: number; height: number } | null>(null)
  const videoSize = measured && measured.url === mediaState.url ? measured : null

  const handleLoadedMetadata = useCallback((e: React.SyntheticEvent<HTMLVideoElement>) => {
    const { videoWidth, videoHeight } = e.currentTarget
    if (mediaState.url && videoWidth && videoHeight) {
      setMeasured({ url: mediaState.url, width: videoWidth, height: videoHeight })
    }
  }, [mediaState.url])

  const aspect = videoSize ? videoSize.width / videoSize.height : DEFAULT_ASPECT

  // Portrait videos use the Reel lyric box, landscape the YouTube one - the export does the same
  const format = videoSize ? lyricFormatForSize(videoSize.width, videoSize.height) : OutputFormat.REEL
  const lyricBox = lyricBoxes[format]
  const onLyricBoxChange = useCallback((box: LyricBox) => setLyricBox(format, box), [setLyricBox, format])

  // The lyric canvas keeps the video's shape at about 1080p on its shorter side. Styles
  // scale with the frame, so it draws exactly what the full-size export will.
  const canvasScale = videoSize ? Math.min(1, REFERENCE_SIZE / Math.min(videoSize.width, videoSize.height)) : 1
  const canvasWidth = videoSize ? Math.round(videoSize.width * canvasScale) : 0
  const canvasHeight = videoSize ? Math.round(videoSize.height * canvasScale) : 0

  // While paused with nothing on screen, show a faded sample line to style against
  const activeText = activeSegment?.text ?? null
  const isSample = !activeText && !mediaState.isPlaying
  const text = activeText ?? (isSample ? sampleText : null)

  // Redraw the lyric whenever anything visible changes (incl. a font finishing loading)
  useEffect(() => {
    const canvas = lyricCanvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    drawLyricLayer(ctx, canvas.width, canvas.height, { text, overlay: { style, box: lyricBox }, ghost: isSample })
  }, [text, isSample, style, lyricBox, canvasWidth, canvasHeight, fontsVersion])

  const hasVideo = !!mediaState.url

  return (
    <div className="flex flex-col gap-2 lg:gap-4">
      {/* Mobile: the lyric box panel opens from the toolbar under the timeline */}
      {menuSlot && hasVideo && createPortal(
        <Button
          variant={boxSheetOpen ? 'secondary' : 'outline'}
          size="icon"
          onClick={() => setBoxSheetOpen(true)}
          aria-label="Lyric box"
          title="Lyric box"
        >
          <Move />
        </Button>,
        menuSlot
      )}
      <BottomSheet open={boxSheetOpen} onClose={() => setBoxSheetOpen(false)} title="Lyric box">
        <LyricBoxControls
          variant="sheet"
          format={format}
          box={lyricBox}
          onChange={onLyricBoxChange}
          showSafeZones={showSafeZones}
          onShowSafeZonesChange={setShowSafeZones}
        />
      </BottomSheet>

      {hasVideo && (
        <LyricBoxControls
          variant="toolbar"
          format={format}
          box={lyricBox}
          onChange={onLyricBoxChange}
          showSafeZones={showSafeZones}
          onShowSafeZonesChange={setShowSafeZones}
        />
      )}

      {/* Stage - the frame keeps the video's exact shape so the lyric canvas and box line up;
          Cover (mobile) crops the outer box instead. Tap/click outside the lyric box to play or pause. */}
      <div
        className={cn(
          'relative rounded-lg overflow-hidden',
          hasVideo
            ? 'flex justify-center'
            // Empty on mobile: no black box, just an outlined drop area
            : 'aspect-[9/16] lg:max-h-[60vh] max-lg:border max-lg:border-dashed max-lg:border-border lg:bg-black',
          !hasVideo && stageSize === StageSize.COMPACT && 'max-h-[45vh]',
          !hasVideo && stageSize === StageSize.COVER && 'max-lg:aspect-auto max-lg:h-[45vh]',
          hasVideo && stageSize === StageSize.COVER && 'max-lg:h-[45vh] max-lg:items-center',
          mediaState.isLoaded && 'cursor-pointer'
        )}
        onClick={mediaState.isLoaded ? onTogglePlayPause : undefined}
      >
        {hasVideo ? (
          <>
            <div
              className="relative shrink-0 bg-black w-[var(--stage-w-sm)] lg:w-[var(--stage-w-lg)]"
              style={{
                '--stage-w-sm': stageSize === StageSize.COMPACT
                  ? `min(100%, calc(45vh * ${aspect}))`
                  : '100%',
                '--stage-w-lg': `min(100%, calc(60vh * ${aspect}))`,
                aspectRatio: String(aspect),
              } as React.CSSProperties}
            >
              <video
                ref={mediaRef as React.RefObject<HTMLVideoElement | null>}
                src={mediaState.url ?? undefined}
                className="block w-full h-full object-contain"
                onLoadedMetadata={handleLoadedMetadata}
                playsInline
              />

              {videoSize && (
                <canvas
                  ref={lyricCanvasRef}
                  width={canvasWidth}
                  height={canvasHeight}
                  className="absolute inset-0 w-full h-full pointer-events-none"
                />
              )}

              {videoSize && showSafeZones && format === OutputFormat.REEL && <SafeZoneOverlay />}

              {videoSize && (
                <LyricBoxEditor
                  box={lyricBox}
                  onChange={onLyricBoxChange}
                  isPlaying={mediaState.isPlaying}
                  showHint={!text}
                />
              )}
            </div>

            {mediaState.isLoaded && (
              <StagePlayButton isPlaying={mediaState.isPlaying} onToggle={onTogglePlayPause} />
            )}
          </>
        ) : (
          <div
            className={cn(
              'absolute inset-0 flex flex-col items-center justify-center px-6 text-center text-muted-foreground cursor-pointer hover:bg-card/50 transition-colors',
              isDragging && 'bg-primary/10 text-foreground ring-2 ring-inset ring-primary'
            )}
            onClick={handleUploadClick}
            {...dropProps}
          >
            <Upload className={cn('w-12 h-12 mb-4', isDragging && 'text-primary')} />
            <p className="text-lg font-medium">
              {isDragging ? 'Drop to upload' : (
                <>
                  <span className="lg:hidden">Tap</span>
                  <span className="hidden lg:inline">Click or drag</span> to upload video or image
                </>
              )}
            </p>
            <p className="text-sm text-muted-foreground mt-1">
              <FileVideo className="w-3 h-3 inline mr-1" />
              {[...ALLOWED_VIDEO_EXTENSIONS, ...ALLOWED_IMAGE_EXTENSIONS].join(', ')} (max {formatMaxFileSize()})
            </p>
            <p className="text-xs text-muted-foreground/70 mt-4 max-w-sm">
              Best results: MP4 with H.264 video. iPhone and many app videos use HEVC (H.265),
              which most browsers can't play - export as MP4 (H.264) first, or we'll offer to convert it.
            </p>
          </div>
        )}

        <input
          ref={fileInputRef}
          type="file"
          accept={[
            ...ALLOWED_VIDEO_TYPES, ...ALLOWED_VIDEO_EXTENSIONS,
            ...ALLOWED_IMAGE_TYPES, ...ALLOWED_IMAGE_EXTENSIONS,
          ].join(',')}
          className="hidden"
          onChange={handleFileSelect}
        />
      </div>

      {/* Playback Controls */}
      {mediaState.isLoaded && (
        <PlaybackControls
          mediaState={mediaState}
          onTogglePlayPause={onTogglePlayPause}
          onSeek={onSeek}
        />
      )}
    </div>
  )
}
