import type { VmDistro, VmStatus } from '../../shared/types'
import { cn } from '../lib/utils'

export function StatusDot({ status, className }: { status: VmStatus; className?: string }) {
  const color =
    status === 'running'
      ? 'bg-emerald-500 shadow-[0_0_6px_rgba(34,197,94,0.55)]'
      : status === 'starting' || status === 'stopping'
        ? 'bg-amber-400 animate-pulse'
        : status === 'error'
          ? 'bg-red-500'
          : 'bg-zinc-500/70'

  return <span className={cn('inline-block h-2 w-2 rounded-full shrink-0', color, className)} />
}

export function DistroBadge({ distro, size = 'md' }: { distro: VmDistro; size?: 'sm' | 'md' }) {
  const meta: Record<string, { label: string; bg: string; text: string }> = {
    alpine: { label: 'A', bg: 'bg-sky-500/15 border-sky-500/30', text: 'text-sky-400' },
    debian: { label: 'D', bg: 'bg-rose-500/15 border-rose-500/30', text: 'text-rose-400' },
    ubuntu: { label: 'U', bg: 'bg-orange-500/15 border-orange-500/30', text: 'text-orange-400' },
    arch: { label: 'Ar', bg: 'bg-cyan-500/15 border-cyan-500/30', text: 'text-cyan-400' },
    fedora: { label: 'F', bg: 'bg-blue-500/15 border-blue-500/30', text: 'text-blue-400' },
    opensuse: { label: 'S', bg: 'bg-emerald-500/15 border-emerald-500/30', text: 'text-emerald-400' },
    void: { label: 'V', bg: 'bg-teal-500/15 border-teal-500/30', text: 'text-teal-400' },
    base: { label: 'L', bg: 'bg-indigo-500/15 border-indigo-500/30', text: 'text-indigo-400' },
    custom: { label: 'C', bg: 'bg-violet-500/15 border-violet-500/30', text: 'text-violet-400' }
  }
  const m = meta[distro] ?? {
    label: distro.slice(0, 2).toUpperCase(),
    bg: 'bg-violet-500/15 border-violet-500/30',
    text: 'text-violet-400'
  }
  return (
    <span
      className={cn(
        'inline-flex items-center justify-center rounded-md border font-semibold shrink-0',
        size === 'sm' ? 'h-6 w-6 text-[11px]' : 'h-7 w-7 text-[12px]',
        m.bg,
        m.text
      )}
    >
      {m.label}
    </span>
  )
}
