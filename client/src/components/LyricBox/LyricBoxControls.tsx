import { AlignHorizontalJustifyCenter, AlignVerticalJustifyCenter, RotateCcw, Smartphone } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { cn } from '@/utils/cn'
import { OUTPUT_FORMATS } from '@/utils'
import { OutputFormat } from '@/types'
import type { LyricBox } from '@/types'

interface LyricBoxControlsProps {
  /** Which format's lyric box this is - decides the reset position and whether safe zones apply */
  format: OutputFormat
  box: LyricBox
  onChange: (box: LyricBox) => void
  showSafeZones: boolean
  onShowSafeZonesChange: (show: boolean) => void
  /** Compact icon row above the stage (desktop) or full-width buttons in the slide-up panel (mobile) */
  variant: 'toolbar' | 'sheet'
}

/**
 * Centre / reset the lyric box and toggle the Reel safe zones
 */
export function LyricBoxControls({
  format,
  box,
  onChange,
  showSafeZones,
  onShowSafeZonesChange,
  variant,
}: LyricBoxControlsProps) {
  const actions = [
    {
      label: 'Centre horizontally',
      Icon: AlignHorizontalJustifyCenter,
      run: () => onChange({ ...box, x: (1 - box.width) / 2 }),
    },
    {
      label: 'Centre vertically',
      Icon: AlignVerticalJustifyCenter,
      run: () => onChange({ ...box, y: (1 - box.height) / 2 }),
    },
    {
      label: 'Reset lyric box',
      Icon: RotateCcw,
      run: () => onChange(OUTPUT_FORMATS[format].lyricBox),
    },
  ]
  const canShowSafeZones = format === OutputFormat.REEL

  if (variant === 'sheet') {
    return (
      <div className="flex flex-col gap-2">
        {actions.map(({ label, Icon, run }) => (
          <Button key={label} variant="outline" className="justify-start" onClick={run}>
            <Icon className="w-4 h-4 mr-2" />
            {label}
          </Button>
        ))}
        {canShowSafeZones && (
          <Button
            variant={showSafeZones ? 'secondary' : 'outline'}
            className="justify-start"
            onClick={() => onShowSafeZonesChange(!showSafeZones)}
            aria-pressed={showSafeZones}
          >
            <Smartphone className="w-4 h-4 mr-2" />
            Safe zones
          </Button>
        )}
      </div>
    )
  }

  return (
    <div className="hidden lg:flex items-center gap-1 -mt-2">
      <span className="text-xs text-muted-foreground mr-1">Lyric box</span>
      {actions.map(({ label, Icon, run }) => (
        <Button key={label} variant="ghost" size="icon" className="h-7 w-7" onClick={run} title={label} aria-label={label}>
          <Icon className="w-4 h-4" />
        </Button>
      ))}
      {canShowSafeZones && (
        <Button
          variant="ghost"
          size="sm"
          className={cn('h-7 ml-auto', showSafeZones && 'bg-muted text-foreground')}
          onClick={() => onShowSafeZonesChange(!showSafeZones)}
          aria-pressed={showSafeZones}
          title="Show where Instagram / TikTok UI covers the frame"
        >
          <Smartphone className="w-4 h-4 mr-1" />
          Safe zones
        </Button>
      )}
    </div>
  )
}
