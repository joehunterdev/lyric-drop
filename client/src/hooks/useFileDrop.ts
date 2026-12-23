import { useState, useRef, useEffect } from 'react'
import type { DragEvent } from 'react'

const carriesFiles = (e: { dataTransfer: DataTransfer | null }) =>
  !!e.dataTransfer?.types.includes('Files')

interface UseFileDropOptions {
  disabled?: boolean
}

/**
 * Drag-and-drop a file onto an element. Spread `dropProps` on the drop zone and use
 * `isDragging` to highlight it. Only the first dropped file is passed on.
 *
 * Dropping a file anywhere else on the page is ignored, instead of the browser
 * opening it in place of the app (and losing the user's work).
 */
export function useFileDrop(onFile: (file: File) => void, { disabled = false }: UseFileDropOptions = {}) {
  const [isDragging, setIsDragging] = useState(false)
  // Entering a child of the zone fires dragleave on the parent - count depth so the
  // highlight doesn't flicker
  const depthRef = useRef(0)

  useEffect(() => {
    const ignoreStrayDrop = (e: globalThis.DragEvent) => {
      if (carriesFiles(e)) e.preventDefault()
    }
    window.addEventListener('dragover', ignoreStrayDrop)
    window.addEventListener('drop', ignoreStrayDrop)
    return () => {
      window.removeEventListener('dragover', ignoreStrayDrop)
      window.removeEventListener('drop', ignoreStrayDrop)
    }
  }, [])

  const accepts = (e: DragEvent) => !disabled && carriesFiles(e)

  const dropProps = {
    onDragEnter: (e: DragEvent) => {
      if (!accepts(e)) return
      e.preventDefault()
      depthRef.current++
      setIsDragging(true)
    },
    onDragOver: (e: DragEvent) => {
      if (!accepts(e)) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'copy'
    },
    onDragLeave: (e: DragEvent) => {
      if (!accepts(e)) return
      depthRef.current = Math.max(0, depthRef.current - 1)
      if (depthRef.current === 0) setIsDragging(false)
    },
    onDrop: (e: DragEvent) => {
      if (!accepts(e)) return
      e.preventDefault()
      depthRef.current = 0
      setIsDragging(false)
      const file = e.dataTransfer.files[0]
      if (file) onFile(file)
    },
  }

  return { isDragging: isDragging && !disabled, dropProps }
}
