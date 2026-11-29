import { Button } from '@/components/ui/button'
import { CHANNEL_LABELS, type Channel } from './manifest'

export interface ToggleOption<T extends string> {
  value: T
  label: string
}

/** A labelled row of buttons where exactly one is selected. */
export function Toggle<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: ToggleOption<T>[]
  value: T
  onChange: (value: T) => void
}) {
  return (
    <div className="flex items-center gap-2" role="radiogroup" aria-label={label}>
      <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</span>
      <div className="flex flex-wrap gap-1">
        {options.map((option) => (
          <Button
            key={option.value}
            size="sm"
            variant={option.value === value ? 'default' : 'outline'}
            role="radio"
            aria-checked={option.value === value}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </Button>
        ))}
      </div>
    </div>
  )
}

/** "P3 · H2AX + 53BP1" style labels from the manifest's plate_channels. */
export function plateOptions(channels: Record<string, Channel[]>): ToggleOption<string>[] {
  return Object.keys(channels)
    .sort()
    .map((plate) => ({
      value: plate,
      label: `${plate} · ${channels[plate].map((channel) => CHANNEL_LABELS[channel]).join(' + ')}`,
    }))
}
