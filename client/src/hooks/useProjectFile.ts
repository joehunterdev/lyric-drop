import { useCallback } from 'react'

import { serializeProject, parseProject, projectFileName, ProjectFileError, logger } from '@/utils'
import type { ProjectData } from '@/utils'
import { MOD_LABEL } from './useKeyboardShortcuts'

interface UseProjectFileOptions {
  /** The project as it is now */
  project: ProjectData
  /** Put an opened project in place */
  onOpen: (project: ProjectData) => void
}

/**
 * Save the lyrics, timing and style to a .lyricdrop.json file, and open one again
 */
export function useProjectFile({ project, onOpen }: UseProjectFileOptions) {
  const saveProject = useCallback(() => {
    const text = serializeProject(project, { appVersion: __APP_VERSION__, savedAt: new Date() })
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
    const a = document.createElement('a')
    a.href = url
    a.download = projectFileName(project.media?.name)
    a.click()
    URL.revokeObjectURL(url)
  }, [project])

  const openProject = useCallback(async (file: File) => {
    let opened: ProjectData
    try {
      opened = parseProject(await file.text())
    } catch (error) {
      logger.warn('Could not open project file:', error)
      alert(error instanceof ProjectFileError ? error.message : "Couldn't read this file.")
      return
    }

    const notes: string[] = []
    if (project.segments.length > 0) {
      notes.push(`This replaces your current lyrics and style. Undo (${MOD_LABEL}+Z) brings the lyrics back.`)
    }
    // Lyrics are timed to one piece of media - point out when a different one is loaded
    if (opened.media && project.media && opened.media.name !== project.media.name) {
      notes.push(`It was made for "${opened.media.name}", but "${project.media.name}" is loaded, so the timing may not line up.`)
    }
    if (notes.length > 0 && !window.confirm(`Open "${file.name}"?\n\n${notes.join('\n\n')}`)) return

    onOpen(opened)
  }, [project, onOpen])

  return { saveProject, openProject }
}
