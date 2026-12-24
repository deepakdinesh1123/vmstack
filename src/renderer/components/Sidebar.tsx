import { Boxes, Disc3, Network, Settings } from 'lucide-react'
import type { WispTelemetrySnapshot } from '../../shared/types'
import { cn } from '../lib/utils'

function VmstackLogo() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="shrink-0"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="vmstack-grad" x1="2" y1="2" x2="22" y2="22" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#818CF8" />
          <stop offset="100%" stopColor="#4F46E5" />
        </linearGradient>
      </defs>
      <rect width="24" height="24" rx="6" fill="url(#vmstack-grad)" />
      <path
        d="M12 5.5L18.5 9L12 12.5L5.5 9L12 5.5Z"
        fill="white"
        fillOpacity="0.95"
      />
      <path
        d="M5.5 12.5L12 16L18.5 12.5"
        stroke="white"
        strokeOpacity="0.8"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M5.5 16L12 19.5L18.5 16"
        stroke="white"
        strokeOpacity="0.5"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export type NavSection = 'machines' | 'images' | 'network' | 'settings'

interface SidebarProps {
  activeSection: NavSection
  onSelectSection: (section: NavSection) => void
  runningCount: number
  wisp: WispTelemetrySnapshot | null
  isMac: boolean
}

export function Sidebar({
  activeSection,
  onSelectSection,
  runningCount,
  wisp,
  isMac
}: SidebarProps) {
  const navItems: Array<{
    id: NavSection
    label: string
    icon: typeof Boxes
    badge?: number
  }> = [
    { id: 'machines', label: 'Machines', icon: Boxes, badge: runningCount },
    { id: 'images', label: 'Images', icon: Disc3 },
    { id: 'network', label: 'Network', icon: Network }
  ]

  return (
    <aside className="flex h-full w-[200px] shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-sidebar)]">
      {/* Top draggable titlebar space for macOS traffic lights */}
      {isMac && <div className="titlebar-drag h-[34px] shrink-0" />}

      {/* Brand header */}
      <div className="titlebar-drag flex items-center gap-2.5 px-3.5 py-2.5">
        <VmstackLogo />
        <span className="text-[13.5px] font-semibold tracking-tight text-[var(--text-primary)]">
          VMStack
        </span>
      </div>

      {/* Primary navigation */}
      <nav className="flex-1 space-y-0.5 px-2 py-2">
        {navItems.map((item) => {
          const Icon = item.icon
          const active = activeSection === item.id
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectSection(item.id)}
              className={cn(
                'flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-[12.5px] font-medium transition-colors cursor-pointer',
                active
                  ? 'bg-[var(--bg-active)] text-[#7C86E8]'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
              )}
            >
              <span className="flex items-center gap-2">
                <Icon className="h-3.5 w-3.5" />
                {item.label}
              </span>
              {item.badge !== undefined && item.badge > 0 && (
                <span className="font-mono-nums rounded-full bg-emerald-500/15 px-1.5 py-0.2 text-[10.5px] font-semibold text-emerald-400">
                  {item.badge}
                </span>
              )}
            </button>
          )
        })}
      </nav>

      {/* Bottom Wisp status pill & Settings */}
      <div className="border-t border-[var(--border-subtle)] p-2 space-y-1">
        <button
          type="button"
          onClick={() => onSelectSection('network')}
          className="flex w-full items-center justify-between rounded-md bg-[var(--bg-elevated)] px-2.5 py-1.5 text-[11.5px] border border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] cursor-pointer"
        >
          <span className="flex items-center gap-1.5 text-[var(--text-secondary)]">
            <span
              className={cn(
                'h-1.5 w-1.5 rounded-full',
                wisp?.running ? 'bg-emerald-500' : 'bg-zinc-500'
              )}
            />
            Wisp Proxy
          </span>
          <span className="font-mono-nums text-[11px] text-[var(--text-muted)]">
            {wisp?.running ? `:${wisp.port}` : 'off'}
          </span>
        </button>

        <button
          type="button"
          onClick={() => onSelectSection('settings')}
          className={cn(
            'flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-[12.5px] font-medium transition-colors cursor-pointer',
            activeSection === 'settings'
              ? 'bg-[var(--bg-active)] text-[#7C86E8]'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
          )}
        >
          <Settings className="h-3.5 w-3.5" />
          Settings
        </button>
      </div>
    </aside>
  )
}
