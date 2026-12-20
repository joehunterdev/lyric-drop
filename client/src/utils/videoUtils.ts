import { logger } from './logger'

/**
 * Format seconds to MM:SS or HH:MM:SS display
 */
export function formatTime(seconds: number): string {
  if (!isFinite(seconds) || seconds < 0) return '00:00'
  
  const hrs = Math.floor(seconds / 3600)
  const mins = Math.floor((seconds % 3600) / 60)
  const secs = Math.floor(seconds % 60)
  
  if (hrs > 0) {
    return `${hrs.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`
  }
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`
}

/**
 * Parse time string (MM:SS or HH:MM:SS) to seconds
 */
export function parseTimeToSeconds(timeString: string): number {
  const parts = timeString.split(':').map(Number)
  if (parts.length === 2) {
    return parts[0] * 60 + parts[1]
  } else if (parts.length === 3) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2]
  }
  return 0
}

const UNDECODABLE_VIDEO_MESSAGE =
  "Your browser can't play this video's codec (common with iPhone HEVC or ProRes .mov files). " +
  'Convert it to MP4 (H.264) with HandBrake (free) or CloudConvert, or try it in Safari.'

/** The browser opened the file but can't decode its video - it needs converting */
export class UndecodableVideoError extends Error {
  constructor() {
    super(UNDECODABLE_VIDEO_MESSAGE)
    this.name = 'UndecodableVideoError'
  }
}

/**
 * Read the duration of a video or audio File via a detached media element
 */
function getMediaDuration(file: File, kind: 'video' | 'audio'): Promise<number> {
  return new Promise((resolve, reject) => {
    const media = document.createElement(kind)
    media.preload = 'metadata'

    media.onloadedmetadata = () => {
      URL.revokeObjectURL(media.src)
      // A container the browser opens but whose video codec it can't decode
      // (e.g. HEVC or ProRes in a .mov) loads with no picture - reject it
      if (media instanceof HTMLVideoElement && (!media.videoWidth || !media.videoHeight)) {
        reject(new UndecodableVideoError())
        return
      }
      logger.debug(`${kind} duration:`, media.duration)
      resolve(media.duration)
    }

    media.onerror = () => {
      URL.revokeObjectURL(media.src)
      reject(kind === 'video' ? new UndecodableVideoError() : new Error('Failed to load audio metadata'))
    }

    media.src = URL.createObjectURL(file)
  })
}

/**
 * Get video duration from a File
 */
export function getVideoDuration(file: File): Promise<number> {
  return getMediaDuration(file, 'video')
}

/**
 * Get audio duration from a File
 */
export function getAudioDuration(file: File): Promise<number> {
  return getMediaDuration(file, 'audio')
}

/**
 * Create an object URL for a video file
 */
export function createVideoUrl(file: File): string {
  return URL.createObjectURL(file)
}

/**
 * Revoke an object URL to free memory
 */
export function revokeVideoUrl(url: string): void {
  URL.revokeObjectURL(url)
}

/**
 * Check if video element can actually be drawn to canvas
 * This tests if the browser can decode the video
 */
export async function canVideoBeExported(video: HTMLVideoElement): Promise<boolean> {
  return new Promise((resolve) => {
    // If video has no dimensions, it can't be decoded
    if (!video.videoWidth || !video.videoHeight) {
      resolve(false)
      return
    }
    
    // Try to draw a frame to canvas
    try {
      const canvas = document.createElement('canvas')
      canvas.width = 1
      canvas.height = 1
      const ctx = canvas.getContext('2d')
      if (!ctx) {
        resolve(false)
        return
      }
      
      ctx.drawImage(video, 0, 0, 1, 1)
      
      // Check if we got actual pixel data (not blank)
      const imageData = ctx.getImageData(0, 0, 1, 1)
      const hasData = imageData.data.some(v => v !== 0)
      resolve(hasData)
    } catch {
      resolve(false)
    }
  })
}

/**
 * Get human-readable file size
 */
export function formatFileSize(bytes: number): string {
  if (bytes === 0) return '0 Bytes'
  
  const k = 1024
  const sizes = ['Bytes', 'KB', 'MB', 'GB']
  const i = Math.floor(Math.log(bytes) / Math.log(k))
  
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i]
}
