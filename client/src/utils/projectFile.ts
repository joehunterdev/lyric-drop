import { v4 as uuidv4 } from 'uuid'

import { OUTPUT_FORMATS } from './config'
import { withStyleDefaults } from './overlay/styleDefaults'
import { sortSegmentsByTime } from './lyricParser'
import { SegmentType, OutputFormat, ImageFit } from '@/types/enums'
import type { LyricSegment, LyricSection, LyricStyle, LyricBox, TrimRange } from '@/types'

/** Saved projects get this ending so the file picker can find them */
export const PROJECT_FILE_EXTENSION = '.lyricdrop.json'

const FORMAT_ID = 'lyricdrop-project'
const FORMAT_VERSION = 1

/** Everything a project file restores. The media itself isn't included, only what it was. */
export interface ProjectData {
  segments: LyricSegment[]
  lyricSections: LyricSection[]
  style: LyricStyle
  lyricBoxes: Record<OutputFormat, LyricBox>
  outputFormat: OutputFormat
  imageFit: ImageFit
  /** Export range, or null for the whole media */
  trim: TrimRange | null
  /** The media the lyrics were timed to, so a mismatch can be pointed out */
  media: { name: string; duration: number } | null
}

interface ProjectFile extends ProjectData {
  format: typeof FORMAT_ID
  version: number
  appVersion: string
  savedAt: string
}

/** A project file that can't be read - the message is shown to the user */
export class ProjectFileError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ProjectFileError'
  }
}

export function serializeProject(data: ProjectData, meta: { appVersion: string; savedAt: Date }): string {
  const file: ProjectFile = {
    format: FORMAT_ID,
    version: FORMAT_VERSION,
    appVersion: meta.appVersion,
    savedAt: meta.savedAt.toISOString(),
    ...data,
  }
  return JSON.stringify(file, null, 2)
}

/** File name for a project, from the media's name when there is one */
export function projectFileName(mediaName: string | null | undefined): string {
  const base = (mediaName ?? '').replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|]+/g, '').trim()
  return `${base || 'lyrics'}${PROJECT_FILE_EXTENSION}`
}

// ===========================================
// Reading
// ===========================================

type Json = Record<string, unknown>

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isTime = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0

const isFraction = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1

const oneOf = <T extends string>(values: Record<string, T>, value: unknown, fallback: T): T =>
  (Object.values(values) as unknown[]).includes(value) ? value as T : fallback

const damaged = (detail: string) =>
  new ProjectFileError(`This project file is damaged (${detail}) and can't be opened.`)

function readSegments(raw: unknown): LyricSegment[] {
  if (!Array.isArray(raw)) throw damaged('no lyric list')
  return sortSegmentsByTime(raw.map((item, i) => {
    if (!isObject(item) || !isTime(item.startTime) || !isTime(item.endTime) || item.endTime < item.startTime) {
      throw damaged(`line ${i + 1} has invalid timing`)
    }
    return {
      id: typeof item.id === 'string' && item.id ? item.id : uuidv4(),
      text: typeof item.text === 'string' ? item.text : '',
      startTime: item.startTime,
      endTime: item.endTime,
      type: oneOf(SegmentType, item.type, SegmentType.LYRIC),
    }
  }))
}

function readSections(raw: unknown): LyricSection[] {
  if (raw === undefined) return []
  if (!Array.isArray(raw)) throw damaged('invalid section list')
  return raw.map((item, i) => {
    if (!isObject(item) || !isTime(item.startTime) || !isTime(item.endTime) || item.endTime <= item.startTime) {
      throw damaged(`section ${i + 1} has invalid timing`)
    }
    const section: LyricSection = {
      id: typeof item.id === 'string' && item.id ? item.id : uuidv4(),
      startTime: item.startTime,
      endTime: item.endTime,
    }
    if (typeof item.color === 'string') section.color = item.color
    return section
  }).sort((a, b) => a.startTime - b.startTime)
}

function readLyricBoxes(raw: unknown): Record<OutputFormat, LyricBox> {
  const boxes = isObject(raw) ? raw : {}
  const read = (format: OutputFormat): LyricBox => {
    const box = boxes[format]
    return isObject(box) && isFraction(box.x) && isFraction(box.y) && isFraction(box.width) && isFraction(box.height)
      ? { x: box.x, y: box.y, width: box.width, height: box.height }
      : OUTPUT_FORMATS[format].lyricBox
  }
  return { reel: read(OutputFormat.REEL), youtube: read(OutputFormat.YOUTUBE) }
}

function readTrim(raw: unknown): TrimRange | null {
  return isObject(raw) && isTime(raw.start) && isTime(raw.end) && raw.end > raw.start
    ? { start: raw.start, end: raw.end }
    : null
}

function readMedia(raw: unknown): ProjectData['media'] {
  return isObject(raw) && typeof raw.name === 'string' && isTime(raw.duration)
    ? { name: raw.name, duration: raw.duration }
    : null
}

/**
 * Read a project file's text. Missing optional parts fall back to defaults;
 * anything that would break the editor throws a ProjectFileError.
 */
export function parseProject(text: string): ProjectData {
  let file: unknown
  try {
    file = JSON.parse(text)
  } catch {
    throw new ProjectFileError("This isn't a Lyric Drop project file.")
  }

  if (!isObject(file) || file.format !== FORMAT_ID) {
    throw new ProjectFileError("This isn't a Lyric Drop project file.")
  }
  if (typeof file.version !== 'number' || file.version > FORMAT_VERSION) {
    throw new ProjectFileError('This project was saved by a newer version of Lyric Drop. Refresh the page to update, then try again.')
  }

  return {
    segments: readSegments(file.segments),
    lyricSections: readSections(file.lyricSections),
    style: withStyleDefaults(isObject(file.style) ? file.style as Partial<LyricStyle> : undefined),
    lyricBoxes: readLyricBoxes(file.lyricBoxes),
    outputFormat: oneOf(OutputFormat, file.outputFormat, OutputFormat.REEL),
    imageFit: oneOf(ImageFit, file.imageFit, ImageFit.COVER),
    trim: readTrim(file.trim),
    media: readMedia(file.media),
  }
}
