import { useRef, useCallback, useState } from 'react'
import { Upload, FileVideo } from 'lucide-react'

import { PlaybackControls } from './PlaybackControls'
import { StagePlayButton } from './StagePlayButton'
import { cn } from '@/utils/cn'
import { StageSize } from '@/types'
import {
  formatMaxFileSize,
  ALLOWED_VIDEO_EXTENSIONS,
  ALLOWED_VIDEO_TYPES,
  ALLOWED_IMAGE_EXTENSIONS,
  ALLOWED_IMAGE_TYPES,
} from '@/utils'
import type { MediaState, LyricSegment } from '@/types'

/** Frame shape until the video's metadata arrives */
const DEFAULT_ASPECT = 9 / 16

interface VideoPlayerProps {
  mediaRef: React.RefObject<HTMLMediaElement | null>
  mediaState: MediaState
  activeSegment: LyricSegment | null
  /** Takes a video or an image - an image switches to image mode */
  onLoadFile: (file: File) => Promise<void>
  onTogglePlayPause: () => void
  onSeek: (time: number) => void
  /** Mobile preview sizing: compact, full width, or cropped to fill */
  stageSize: StageSize
}

export function VideoPlayer({
  mediaRef,
  mediaState,
  activeSegment,
  onLoadFile,
  onTogglePlayPause,
  onSeek,
  stageSize,
}: VideoPlayerProps) {
  const fileInputRef = useRef<HTMLInputElement>(null)
  
  const handleFileSelect = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    
    // Reset input FIRST so same file can be selected again
    e.target.value = ''
    
    if (!file) return

    try {
      await onLoadFile(file)
    } catch (error) {
      alert(error instanceof Error ? error.message : 'Failed to load file')
    }
  }, [onLoadFile])
  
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

  return (
    <div className="flex flex-col gap-2 lg:gap-4">
      {/* Video Container - tap/click to play or pause once loaded */}
      <div
        className={cn(
          'relative rounded-lg overflow-hidden',
          mediaState.url
            // Loaded: centre a frame sized to the video's own shape (what export renders)
            ? 'flex justify-center'
            // Empty on mobile: no black box, just an outlined drop area
            : 'aspect-[9/16] lg:max-h-[60vh] max-lg:border max-lg:border-dashed max-lg:border-border lg:bg-black',
          !mediaState.url && stageSize === StageSize.COMPACT && 'max-h-[45vh]',
          !mediaState.url && stageSize === StageSize.COVER && 'max-lg:aspect-auto max-lg:h-[45vh]',
          mediaState.isLoaded && 'cursor-pointer'
        )}
        onClick={mediaState.isLoaded ? onTogglePlayPause : undefined}
      >
        {mediaState.url ? (
          <div
            className={cn(
              'relative shrink-0 bg-black w-[var(--stage-w-sm)] lg:w-[var(--stage-w-lg)]',
              // Cover (mobile): the frame fills a fixed-height box and the video is cropped to it,
              // so the play button and lyric stay inside what's visible
              stageSize === StageSize.COVER && 'max-lg:h-[45vh] max-lg:aspect-auto!'
            )}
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
              src={mediaState.url}
              className={cn(
                'block w-full h-full object-contain',
                stageSize === StageSize.COVER && 'max-lg:object-cover'
              )}
              onLoadedMetadata={handleLoadedMetadata}
              playsInline
            />

            {/* Lyric Drop */}
            {activeSegment && (
              <div className="absolute inset-x-0 bottom-16 flex justify-center px-4">
                <div className="bg-black/70 text-white text-lg md:text-2xl font-bold px-6 py-3 rounded-lg text-center max-w-[90%]">
                  {activeSegment.text}
                </div>
              </div>
            )}

            {mediaState.isLoaded && (
              <StagePlayButton isPlaying={mediaState.isPlaying} onToggle={onTogglePlayPause} />
            )}
          </div>
        ) : (
          <div 
            className="absolute inset-0 flex flex-col items-center justify-center px-6 text-center text-muted-foreground cursor-pointer hover:bg-card/50 transition-colors"
            onClick={handleUploadClick}
          >
            <Upload className="w-12 h-12 mb-4" />
            <p className="text-lg font-medium">
              <span className="lg:hidden">Tap</span><span className="hidden lg:inline">Click</span> to upload video or image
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
