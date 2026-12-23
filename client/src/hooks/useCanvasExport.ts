import { useState, useCallback, useRef } from 'react'

import {
  logger,
  canVideoBeExported,
  findActiveSegment,
  renderFrame,
  EXPORT_BITRATE,
  EXPORT_FRAMERATE,
  OUTPUT_FORMATS,
  lyricFormatForSize,
  ensureFontLoaded,
  pickExportMimeType,
} from '@/utils'
import type { ExportFileFormat } from '@/utils'
import { ExportStatus } from '@/types/enums'
import type { ImageFit, OutputFormat } from '@/types/enums'
import type { LyricSegment, ExportProgress, ImageBackground, FrameBackground, LyricBox, LyricStyle, TrimRange } from '@/types'

/**
 * What the export draws behind the lyrics
 */
export type ExportSource =
  | {
      kind: 'video'
      style: LyricStyle
      /** The video's shape picks which box is used (see lyricFormatForSize) */
      lyricBoxes: Record<OutputFormat, LyricBox>
    }
  | {
      kind: 'image'
      image: ImageBackground | null
      format: OutputFormat
      fit: ImageFit
      overlay: { style: LyricStyle; box: LyricBox }
    }

interface UseCanvasExportOptions {
  /** The <video> (video mode) or <audio> (image mode) element driving playback */
  mediaRef: React.RefObject<HTMLMediaElement | null>
  segments: LyricSegment[]
  source: ExportSource
  /** Preferred file format - falls back to the other if the browser can't record it */
  fileFormat: ExportFileFormat
  /** Only this part of the media is recorded; the whole thing when omitted */
  trim?: TrimRange | null
}

interface AudioGraph {
  context: AudioContext
  destination: MediaStreamAudioDestinationNode
}

/**
 * Web Audio graphs per media element. createMediaElementSource can only be
 * called once per element, so the graph is built once and reused.
 */
const audioGraphs = new WeakMap<HTMLMediaElement, AudioGraph>()

/**
 * Get a recordable audio track for a media element via Web Audio.
 * Works for <audio> in all major browsers (element.captureStream doesn't).
 */
async function captureMediaAudio(media: HTMLMediaElement): Promise<MediaStreamTrack[]> {
  let graph = audioGraphs.get(media)
  if (!graph) {
    const context = new AudioContext()
    const source = context.createMediaElementSource(media)
    const destination = context.createMediaStreamDestination()
    // Once routed through Web Audio the element is silent unless connected to the speakers
    source.connect(context.destination)
    source.connect(destination)
    graph = { context, destination }
    audioGraphs.set(media, graph)
  }
  await graph.context.resume()
  return graph.destination.stream.getAudioTracks()
}

interface UseCanvasExportReturn {
  exportVideo: () => Promise<void>
  cancelExport: () => void
  progress: ExportProgress
}

/**
 * Hook for exporting video with Lyric Drops using Canvas + MediaRecorder
 * This approach exports in real-time (30s video = ~30s export) without slow WASM transcoding
 */
export function useCanvasExport({
  mediaRef,
  segments,
  source,
  fileFormat,
  trim,
}: UseCanvasExportOptions): UseCanvasExportReturn {
  const [progress, setProgress] = useState<ExportProgress>({
    status: ExportStatus.IDLE,
    progress: 0,
    message: '',
  })
  
  const mediaRecorderRef = useRef<MediaRecorder | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const animationFrameRef = useRef<number | null>(null)
  const isExportingRef = useRef(false)
  /** Removes the export's visibility listener and end-of-range timer */
  const stopWatchersRef = useRef<(() => void) | null>(null)

  /**
   * Start export process
   */
  const exportVideo = useCallback(async () => {
    const media = mediaRef.current
    const isImage = source.kind === 'image'

    console.log('[Export] Starting export...', { source: source.kind, media: !!media, segments: segments.length })

    if (!media) {
      console.error('[Export] No media element')
      setProgress({
        status: ExportStatus.ERROR,
        progress: 0,
        message: isImage ? 'No audio loaded' : 'No video loaded',
      })
      return
    }

    if (isImage && !source.image) {
      setProgress({
        status: ExportStatus.ERROR,
        progress: 0,
        message: 'No image loaded',
      })
      return
    }

    if (segments.length === 0) {
      console.error('[Export] No segments')
      setProgress({
        status: ExportStatus.ERROR,
        progress: 0,
        message: 'No lyrics to export',
      })
      return
    }

    isExportingRef.current = true

    try {
      setProgress({
        status: ExportStatus.PREPARING,
        progress: 0,
        message: 'Preparing export...',
      })

      // Output size: fixed per format for images, native size for video
      let width: number
      let height: number
      let background: FrameBackground
      let overlay: { style: LyricStyle; box: LyricBox }

      if (source.kind === 'image') {
        ;({ width, height } = OUTPUT_FORMATS[source.format])
        background = { kind: 'image', source: source.image!.bitmap, fit: source.fit }
        overlay = source.overlay
      } else {
        if (!(media instanceof HTMLVideoElement)) {
          throw new Error('No video loaded')
        }
        width = media.videoWidth
        height = media.videoHeight
        background = { kind: 'video', source: media }
        overlay = { style: source.style, box: source.lyricBoxes[lyricFormatForSize(width, height)] }
      }
      const duration = media.duration

      console.log('[Export] Output dimensions:', { width, height, duration })

      if (!width || !height || !duration) {
        throw new Error('Media not properly loaded - missing dimensions or duration')
      }

      // Only the trimmed part is recorded
      const rangeStart = Math.max(0, Math.min(trim?.start ?? 0, duration))
      const rangeEnd = Math.max(rangeStart, Math.min(trim?.end ?? duration, duration))
      const rangeLength = rangeEnd - rangeStart
      if (rangeLength <= 0) {
        throw new Error('The trimmed range is empty')
      }

      if (background.kind === 'video') {
        // Check if video can be drawn to canvas (codec compatibility)
        const canExport = await canVideoBeExported(background.source)
        console.log('[Export] Can video be exported:', canExport)

        if (!canExport) {
          throw new Error('This video format cannot be exported. Please convert to MP4 (H.264) first. Try HandBrake (free) or an online converter.')
        }
      }

      // Canvas silently falls back if the font isn't loaded - never export in the wrong font
      const { fontFamily, fontWeight } = overlay.style.text
      if (!(await ensureFontLoaded(fontFamily, fontWeight))) {
        throw new Error(`The font "${fontFamily}" couldn't be loaded. Check your connection or pick another font.`)
      }

      logger.info('Starting canvas export', { source: source.kind, width, height, duration })

      // Create canvas
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      canvasRef.current = canvas

      const ctx = canvas.getContext('2d')
      if (!ctx) {
        throw new Error('Failed to get canvas context')
      }

      // Create MediaRecorder with configured framerate
      const stream = canvas.captureStream(EXPORT_FRAMERATE)
      
      // Add audio track - image mode records the <audio> element via Web Audio
      const audioTracks = isImage
        ? await captureMediaAudio(media)
        : (media as HTMLMediaElement & { captureStream?: () => MediaStream })
          .captureStream?.()?.getAudioTracks()
      
      if (audioTracks && audioTracks.length > 0) {
        audioTracks.forEach(track => stream.addTrack(track))
      }

      // Best supported format - empty lets the browser pick its default
      const requestedType = pickExportMimeType(fileFormat)

      logger.info('Requested MIME type:', requestedType || '(browser default)')
      logger.info('Export settings:', { bitrate: EXPORT_BITRATE, framerate: EXPORT_FRAMERATE })

      const chunks: Blob[] = []
      const mediaRecorder = new MediaRecorder(stream, {
        ...(requestedType && { mimeType: requestedType }),
        videoBitsPerSecond: EXPORT_BITRATE,
      })
      // What the recorder actually writes, which decides the file extension
      const mimeType = mediaRecorder.mimeType || requestedType || 'video/webm'
      const extension = mimeType.startsWith('video/mp4') ? 'mp4' : 'webm'
      mediaRecorderRef.current = mediaRecorder

      mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) {
          chunks.push(e.data)
          console.log('[Export] Chunk received:', e.data.size, 'bytes')
        }
      }

      mediaRecorder.onstop = () => {
        console.log('[Export] MediaRecorder stopped, chunks:', chunks.length)
        
        if (!isExportingRef.current) {
          // Export was cancelled
          setProgress({
            status: ExportStatus.IDLE,
            progress: 0,
            message: '',
          })
          return
        }

        // Create download
        const blob = new Blob(chunks, { type: mimeType })
        console.log('[Export] Created blob:', blob.size, 'bytes')
        
        const url = URL.createObjectURL(blob)
        
        const a = document.createElement('a')
        a.href = url
        a.download = source.kind === 'image'
          ? `lyric-drop-${source.format}-${Date.now()}.${extension}`
          : `lyric-overlay-${Date.now()}.${extension}`
        a.style.display = 'none'
        document.body.appendChild(a)
        
        console.log('[Export] Triggering download...')
        a.click()
        
        // Mark export as complete
        isExportingRef.current = false
        
        // Small delay before cleanup
        setTimeout(() => {
          document.body.removeChild(a)
          URL.revokeObjectURL(url)
        }, 100)

        logger.info('Export complete', { size: blob.size })

        setProgress({
          status: ExportStatus.COMPLETE,
          progress: 100,
          message: 'Export complete!',
        })

        // Reset after 3 seconds
        setTimeout(() => {
          setProgress({
            status: ExportStatus.IDLE,
            progress: 0,
            message: '',
          })
        }, 3000)
      }

      mediaRecorder.onerror = (e) => {
        logger.error('MediaRecorder error:', e)
        setProgress({
          status: ExportStatus.ERROR,
          progress: 0,
          message: 'Recording failed',
        })
      }

      // Jump to the start of the trimmed range before recording starts, so nothing from
      // before it (or the paused playhead position) ends up in the file. Mobile seeks can be slow.
      media.pause()
      if (Math.abs(media.currentTime - rangeStart) > 0.01) {
        await new Promise<void>(resolve => {
          const done = () => {
            media.removeEventListener('seeked', done)
            clearTimeout(timer)
            resolve()
          }
          const timer = setTimeout(done, 5000)
          media.addEventListener('seeked', done)
          media.currentTime = rangeStart
        })
      }
      if (!isExportingRef.current) return

      // Paint the first frame so the recording doesn't open on a blank canvas
      renderFrame(ctx, width, height, {
        background,
        text: findActiveSegment(segments, media.currentTime)?.text ?? null,
        overlay,
      })

      // Start recording
      mediaRecorder.start(100) // Collect data every 100ms

      setProgress({
        status: ExportStatus.PROCESSING,
        progress: 0,
        message: 'Recording... 0%',
      })

      console.log('[Export] Starting playback...', { rangeStart, rangeEnd })

      try {
        await media.play()
        console.log('[Export] Media playing')
      } catch (playError) {
        console.error('[Export] Media play failed:', playError)
        throw new Error('Could not play media - check browser autoplay settings')
      }

      // Stop at the end of the trimmed range (or when the media ends). Runs from both the
      // render loop and a timer, so it still fires if animation frames stop.
      const checkFinished = () => {
        if (!isExportingRef.current || mediaRecorder.state === 'inactive') return true
        if (!media.ended && media.currentTime < rangeEnd) return false
        console.log('[Export] Reached end of range, stopping recorder')
        stopWatchersRef.current?.()
        media.pause()
        mediaRecorder.stop()
        // Don't set isExportingRef.current = false here!
        // The onstop callback needs it to be true to trigger download
        return true
      }

      // Animation loop - draw frames to canvas. Redraw every frame even for a
      // still image: captureStream only emits frames when the canvas is painted.
      const renderLoop = () => {
        if (!isExportingRef.current) return

        const activeSegment = findActiveSegment(segments, media.currentTime)
        renderFrame(ctx, width, height, {
          background,
          text: activeSegment?.text ?? null,
          overlay,
        })

        if (mediaRecorder.state === 'recording') {
          const progressPercent = Math.max(0, Math.min(100,
            Math.round(((media.currentTime - rangeStart) / rangeLength) * 100)
          ))
          setProgress(prev => ({
            ...prev,
            progress: progressPercent,
            message: `Recording... ${progressPercent}%`,
          }))
        }

        if (checkFinished()) return
        animationFrameRef.current = requestAnimationFrame(renderLoop)
      }

      // Browsers stop animation frames in a hidden tab (or a locked phone) while the audio
      // keeps playing - the recording would run past the range on a frozen frame. Pause
      // playback and recording while hidden, carry on when the tab is visible again.
      const handleVisibility = () => {
        if (!isExportingRef.current || mediaRecorder.state === 'inactive') return
        if (document.hidden) {
          media.pause()
          if (mediaRecorder.state === 'recording') mediaRecorder.pause()
          setProgress(prev => ({ ...prev, message: 'Paused - return to this tab to finish exporting' }))
        } else if (mediaRecorder.state === 'paused') {
          mediaRecorder.resume()
          void media.play().catch(error => logger.error('Export resume failed:', error))
          if (animationFrameRef.current) cancelAnimationFrame(animationFrameRef.current)
          animationFrameRef.current = requestAnimationFrame(renderLoop)
        }
      }
      document.addEventListener('visibilitychange', handleVisibility)
      const watchdog = window.setInterval(checkFinished, 250)
      stopWatchersRef.current = () => {
        document.removeEventListener('visibilitychange', handleVisibility)
        clearInterval(watchdog)
        stopWatchersRef.current = null
      }

      // Already hidden (e.g. the tab was switched during the seek)
      handleVisibility()
      animationFrameRef.current = requestAnimationFrame(renderLoop)

    } catch (error) {
      logger.error('Export failed:', error)
      isExportingRef.current = false
      setProgress({
        status: ExportStatus.ERROR,
        progress: 0,
        message: error instanceof Error ? error.message : 'Export failed',
      })
    }
  }, [mediaRef, segments, source, fileFormat, trim])

  /**
   * Cancel ongoing export
   */
  const cancelExport = useCallback(() => {
    isExportingRef.current = false
    stopWatchersRef.current?.()

    if (animationFrameRef.current) {
      cancelAnimationFrame(animationFrameRef.current)
      animationFrameRef.current = null
    }

    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop()
    }

    if (mediaRef.current) {
      mediaRef.current.pause()
    }

    setProgress({
      status: ExportStatus.IDLE,
      progress: 0,
      message: '',
    })

    logger.info('Export cancelled')
  }, [mediaRef])

  return {
    exportVideo,
    cancelExport,
    progress,
  }
}
