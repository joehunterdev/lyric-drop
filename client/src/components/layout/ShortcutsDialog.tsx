import { Keyboard, X } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { MOD_LABEL } from '@/hooks'

const SHORTCUT_GROUPS: { title: string; items: { keys: string[]; label: string }[] }[] = [
  {
    title: 'Playback',
    items: [
      { keys: ['Space'], label: 'Play / pause' },
      { keys: ['←', '→'], label: 'Back / forward 1 second (Shift: 5 seconds)' },
      { keys: [',', '.'], label: 'Back / forward one frame' },
      { keys: ['Home', 'End'], label: 'Jump to the start / end' },
    ],
  },
  {
    title: 'Editing',
    items: [
      { keys: [`${MOD_LABEL}+Z`], label: 'Undo' },
      { keys: [`${MOD_LABEL}+Shift+Z`, 'Ctrl+Y'], label: 'Redo' },
      { keys: ['↑', '↓'], label: 'Select the previous / next line' },
      { keys: ['Delete'], label: 'Delete the selected line or section' },
      { keys: ['Esc'], label: 'Clear the selection' },
    ],
  },
  {
    title: 'Timeline',
    items: [
      { keys: ['+', '−'], label: 'Zoom in / out' },
      { keys: ['?'], label: 'Show this list' },
    ],
  },
]

interface ShortcutsDialogProps {
  onClose: () => void
}

export function ShortcutsDialog({ onClose }: ShortcutsDialogProps) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
      onClick={onClose}
      onKeyDown={e => e.key === 'Escape' && onClose()}
      role="dialog"
      aria-modal="true"
      aria-labelledby="shortcuts-title"
    >
      <div
        className="w-full max-w-md space-y-4 rounded-lg border border-border bg-card p-6 shadow-lg"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Keyboard className="h-5 w-5 shrink-0 text-primary" />
            <h2 id="shortcuts-title" className="font-semibold">Keyboard shortcuts</h2>
          </div>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close" autoFocus>
            <X className="w-4 h-4" />
          </Button>
        </div>

        {SHORTCUT_GROUPS.map(group => (
          <section key={group.title} className="space-y-2">
            <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{group.title}</h3>
            <dl className="space-y-1.5">
              {group.items.map(item => (
                <div key={item.label} className="flex items-center justify-between gap-4 text-sm">
                  <dt className="text-foreground">{item.label}</dt>
                  <dd className="flex shrink-0 gap-1">
                    {item.keys.map(key => (
                      <kbd
                        key={key}
                        className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground"
                      >
                        {key}
                      </kbd>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}

        <p className="text-xs text-muted-foreground">
          Shortcuts pause while you type in a lyric box, so {MOD_LABEL}+Z there undoes your typing.
        </p>
      </div>
    </div>
  )
}
