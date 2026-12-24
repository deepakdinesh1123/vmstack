import { Play, Plus, Search, Square } from 'lucide-react'
import { useRef } from 'react'
import type { VmView } from '../../shared/types'
import { cn, formatMemory } from '../lib/utils'
import { DistroBadge, StatusDot } from './StatusDot'
import { Button } from './ui/button'

interface MachineListProps {
  vms: VmView[]
  selectedId: string | null
  searchQuery: string
  onSearchChange: (q: string) => void
  onSelect: (id: string) => void
  onCreateClick: () => void
  onStart: (id: string) => void
  onStop: (id: string) => void
  searchInputRef?: React.RefObject<HTMLInputElement | null>
}

export function MachineList({
  vms,
  selectedId,
  searchQuery,
  onSearchChange,
  onSelect,
  onCreateClick,
  onStart,
  onStop,
  searchInputRef
}: MachineListProps) {
  const localRef = useRef<HTMLInputElement>(null)
  const inputRef = searchInputRef ?? localRef

  const filtered = vms.filter(
    (vm) =>
      vm.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      vm.distro.toLowerCase().includes(searchQuery.toLowerCase())
  )

  return (
    <section className="flex h-full w-[250px] shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
      {/* Header */}
      <div className="titlebar-drag flex h-[46px] items-center justify-between border-b border-[var(--border-subtle)] px-3">
        <h2 className="text-[13px] font-semibold tracking-tight text-[var(--text-primary)]">
          Machines
        </h2>
        <Button
          variant="ghost"
          size="icon"
          className="titlebar-no-drag"
          title="New Machine (⌘N)"
          aria-label="New Machine"
          onClick={onCreateClick}
        >
          <Plus className="h-4 w-4" />
        </Button>
      </div>

      {/* Filter */}
      <div className="p-2 border-b border-[var(--border-subtle)]">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[var(--text-muted)]" />
          <input
            ref={inputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Filter machines..."
            className="h-7 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] pl-8 pr-2 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[#5E6AD2] focus:outline-none"
          />
        </div>
      </div>

      {/* List */}
      <div className="flex-1 overflow-y-auto p-1.5 space-y-0.5">
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-4 py-10 text-center">
            <p className="text-[12px] text-[var(--text-muted)]">
              {vms.length === 0 ? 'No Linux machines yet' : 'No matching machines'}
            </p>
            {vms.length === 0 && (
              <Button variant="primary" size="sm" className="mt-3" onClick={onCreateClick}>
                <Plus className="h-3.5 w-3.5" />
                Create Machine
              </Button>
            )}
          </div>
        ) : (
          filtered.map((vm) => {
            const active = vm.id === selectedId
            const isRunning = vm.runtime.status === 'running'
            const isBusy = vm.runtime.status === 'starting' || vm.runtime.status === 'stopping'

            return (
              <div
                key={vm.id}
                role="button"
                tabIndex={0}
                onClick={() => onSelect(vm.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') onSelect(vm.id)
                }}
                className={cn(
                  'group flex items-center justify-between rounded-lg px-2.5 py-2 transition-colors cursor-pointer',
                  active ? 'bg-[var(--bg-active)]' : 'hover:bg-[var(--bg-hover)]'
                )}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <DistroBadge distro={vm.distro} size="sm" />
                  <div className="min-w-0">
                    <div className="truncate text-[12.5px] font-medium text-[var(--text-primary)]">
                      {vm.name}
                    </div>
                    <div className="font-mono-nums truncate text-[11px] text-[var(--text-muted)]">
                      {vm.distro} • {formatMemory(vm.memoryMiB)}
                      {vm.guiEnabled ? ' • GUI' : ''}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 pl-1">
                  <button
                    type="button"
                    disabled={isBusy}
                    aria-label={isRunning ? `Stop ${vm.name}` : `Start ${vm.name}`}
                    onClick={(e) => {
                      e.stopPropagation()
                      if (isRunning) onStop(vm.id)
                      else onStart(vm.id)
                    }}
                    className="hidden h-6 w-6 items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] group-hover:flex cursor-pointer"
                  >
                    {isRunning ? <Square className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                  </button>
                  <StatusDot status={vm.runtime.status} />
                </div>
              </div>
            )
          })
        )}
      </div>
    </section>
  )
}
