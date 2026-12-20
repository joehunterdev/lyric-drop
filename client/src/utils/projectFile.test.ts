import { describe, it, expect } from 'vitest'

import { serializeProject, parseProject, projectFileName, ProjectFileError } from './projectFile'
import type { ProjectData } from './projectFile'
import { DEFAULT_LYRIC_STYLE } from './overlay/styleDefaults'
import { OUTPUT_FORMATS } from './config'
import { SegmentType, OutputFormat, ImageFit } from '@/types/enums'

const project: ProjectData = {
  segments: [
    { id: 'a', text: 'Where the end begins', startTime: 0, endTime: 2.5, type: SegmentType.LYRIC },
    { id: 'b', text: '', startTime: 2.5, endTime: 4, type: SegmentType.SPACER },
  ],
  lyricSections: [{ id: 's1', startTime: 0, endTime: 4 }],
  style: { ...DEFAULT_LYRIC_STYLE, text: { ...DEFAULT_LYRIC_STYLE.text, color: '#ff0000' } },
  lyricBoxes: {
    reel: { x: 0.1, y: 0.5, width: 0.8, height: 0.2 },
    youtube: OUTPUT_FORMATS.youtube.lyricBox,
  },
  outputFormat: OutputFormat.YOUTUBE,
  imageFit: ImageFit.BLUR_FILL,
  trim: { start: 1, end: 3 },
  media: { name: 'polar-magnetism.mp4', duration: 180 },
}

const save = (data: unknown) => JSON.stringify({ format: 'lyricdrop-project', version: 1, ...data as object })

describe('project file', () => {
  it('opens exactly what was saved', () => {
    const text = serializeProject(project, { appVersion: '0.4.3', savedAt: new Date(0) })
    expect(parseProject(text)).toEqual(project)
  })

  it('fills in defaults for parts an older or hand-made file leaves out', () => {
    const opened = parseProject(save({
      segments: [{ text: 'hi', startTime: 0, endTime: 1 }],
      style: { text: { color: '#00ff00' } },
    }))
    expect(opened.segments[0]).toMatchObject({ text: 'hi', type: SegmentType.LYRIC })
    expect(opened.segments[0].id).toEqual(expect.any(String))
    expect(opened.lyricSections).toEqual([])
    expect(opened.style.text.color).toBe('#00ff00')
    expect(opened.style.text.fontFamily).toBe(DEFAULT_LYRIC_STYLE.text.fontFamily)
    expect(opened.lyricBoxes.reel).toEqual(OUTPUT_FORMATS.reel.lyricBox)
    expect(opened.outputFormat).toBe(OutputFormat.REEL)
    expect(opened.imageFit).toBe(ImageFit.COVER)
    expect(opened.trim).toBeNull()
    expect(opened.media).toBeNull()
  })

  it('sorts lines by time', () => {
    const opened = parseProject(save({
      segments: [
        { id: 'late', text: 'b', startTime: 5, endTime: 6 },
        { id: 'early', text: 'a', startTime: 1, endTime: 2 },
      ],
    }))
    expect(opened.segments.map(s => s.id)).toEqual(['early', 'late'])
  })

  it('rejects files that are not Lyric Drop projects', () => {
    expect(() => parseProject('not json')).toThrow(ProjectFileError)
    expect(() => parseProject('{"segments": []}')).toThrow("isn't a Lyric Drop project")
  })

  it('rejects files from a newer version', () => {
    expect(() => parseProject(JSON.stringify({ format: 'lyricdrop-project', version: 99, segments: [] })))
      .toThrow('newer version')
  })

  it('rejects lines with broken timing', () => {
    expect(() => parseProject(save({ segments: [{ text: 'x', startTime: 3, endTime: 1 }] })))
      .toThrow('line 1 has invalid timing')
    expect(() => parseProject(save({ segments: [{ text: 'x', startTime: 'soon', endTime: 1 }] })))
      .toThrow(ProjectFileError)
  })
})

describe('projectFileName', () => {
  it('names the file after the media', () => {
    expect(projectFileName('polar-magnetism.mp4')).toBe('polar-magnetism.lyricdrop.json')
    expect(projectFileName(null)).toBe('lyrics.lyricdrop.json')
    expect(projectFileName('bad:name?.mov')).toBe('badname.lyricdrop.json')
  })
})
