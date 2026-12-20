import { drawStyledLyric } from './overlay/drawLyric'
import { ImageFit } from '@/types/enums'
import type { FrameBackground, LyricBox, LyricStyle } from '@/types'

/** Opacity of the sample line shown in the paused preview */
const GHOST_OPACITY = 0.55

export interface LyricLayerOptions {
  /** Lyric text to draw, or null for none */
  text: string | null
  overlay: { style: LyricStyle; box: LyricBox }
  /** Draw the lyric faded - a preview-only sample line */
  ghost?: boolean
}

interface RenderFrameOptions extends LyricLayerOptions {
  background: FrameBackground
}

/**
 * Draw one frame (background + Lyric Drop) to a canvas.
 * Shared by the previews and the export so they look identical.
 */
export function renderFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  { background, ...lyric }: RenderFrameOptions
): void {
  if (background.kind === 'video') {
    ctx.drawImage(background.source, 0, 0, width, height)
  } else {
    ctx.drawImage(getImageBackdrop(background.source, background.fit, width, height), 0, 0)
  }
  drawLyricLayer(ctx, width, height, lyric)
}

/**
 * Draw just the lyric. The video preview draws this on a transparent canvas over
 * the playing <video>, so it matches the export without redrawing video frames.
 */
export function drawLyricLayer(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  { text, overlay, ghost = false }: LyricLayerOptions
): void {
  if (!text) return
  ctx.save()
  if (ghost) ctx.globalAlpha = GHOST_OPACITY
  drawStyledLyric(ctx, width, height, text, overlay.style, overlay.box)
  ctx.restore()
}

// ===========================================
// Image backdrop
// ===========================================

interface CachedBackdrop {
  key: string
  canvas: HTMLCanvasElement
}

/** Pre-rendered backdrops - an image is static, so fit/blur only needs doing once */
const backdropCache = new WeakMap<ImageBitmap, CachedBackdrop>()

function getImageBackdrop(
  bitmap: ImageBitmap,
  fit: ImageFit,
  width: number,
  height: number
): HTMLCanvasElement {
  const key = `${fit}:${width}x${height}`
  const cached = backdropCache.get(bitmap)
  if (cached?.key === key) return cached.canvas

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')!

  ctx.fillStyle = '#000000'
  ctx.fillRect(0, 0, width, height)

  if (fit === ImageFit.BLUR_FILL) {
    // Blurred, darkened cover copy behind the whole image
    const blur = Math.round(Math.min(width, height) * 0.04)
    ctx.save()
    ctx.filter = `blur(${blur}px)`
    // Overscale slightly so the blur doesn't pull in dark edges
    drawFitted(ctx, bitmap, width, height, 'cover', 1.1)
    ctx.restore()
    ctx.fillStyle = 'rgba(0, 0, 0, 0.4)'
    ctx.fillRect(0, 0, width, height)
    drawFitted(ctx, bitmap, width, height, 'contain')
  } else {
    drawFitted(ctx, bitmap, width, height, 'cover')
  }

  backdropCache.set(bitmap, { key, canvas })
  return canvas
}

/**
 * Draw an image centred, scaled to cover or be contained by the frame
 */
function drawFitted(
  ctx: CanvasRenderingContext2D,
  bitmap: ImageBitmap,
  width: number,
  height: number,
  mode: 'cover' | 'contain',
  extraScale = 1
): void {
  const scaleX = width / bitmap.width
  const scaleY = height / bitmap.height
  const scale = (mode === 'cover' ? Math.max(scaleX, scaleY) : Math.min(scaleX, scaleY)) * extraScale
  const drawWidth = bitmap.width * scale
  const drawHeight = bitmap.height * scale
  ctx.drawImage(
    bitmap,
    (width - drawWidth) / 2,
    (height - drawHeight) / 2,
    drawWidth,
    drawHeight
  )
}
