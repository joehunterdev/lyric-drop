import { Loader2 } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { TranscodeStatus } from '@/hooks/useFFmpeg'

interface ConversionOverlayProps {
  fileName: string
  status: TranscodeStatus
  progress: number
  onCancel: () => void
}

/**
 * Blocks the editor while an uploaded video the browser can't play is converted to MP4
 */
export function ConversionOverlay({ fileName, status, progress, onCancel }: ConversionOverlayProps) {
  const isLoadingProcessor = status === TranscodeStatus.LOADING || status === TranscodeStatus.IDLE

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="conversion-title"
    >
      <div className="w-full max-w-md space-y-4 rounded-lg border border-border bg-card p-6 shadow-lg">
        <div className="flex items-center gap-2">
          <Loader2 className="h-5 w-5 shrink-0 animate-spin text-primary" />
          <h2 id="conversion-title" className="font-semibold">Converting video to MP4</h2>
        </div>

        <p className="truncate text-sm text-muted-foreground" title={fileName}>{fileName}</p>

        <div className="space-y-1">
          <div
            className="h-2 w-full rounded-full bg-secondary"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={isLoadingProcessor ? undefined : progress}
          >
            <div
              className="h-2 rounded-full bg-primary transition-all duration-300"
              style={{ width: `${isLoadingProcessor ? 0 : progress}%` }}
            />
          </div>
          <p className="text-xs text-muted-foreground">
            {isLoadingProcessor
              ? 'Loading video processor (~31 MB, first time only)...'
              : `${progress}%`}
          </p>
        </div>

        <p className="text-xs text-muted-foreground">
          This runs on your device - the video isn't uploaded anywhere. Long or high-resolution
          clips can take several minutes; keep this tab open.
        </p>

        <Button variant="outline" className="w-full" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  )
}
