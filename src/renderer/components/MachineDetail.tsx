import {
  Copy,
  ExternalLink,
  FolderOpen,
  HardDrive,
  Info,
  Monitor,
  Network,
  Play,
  Plus,
  RotateCw,
  ScrollText,
  Square,
  TerminalSquare,
  Trash2
} from 'lucide-react'
import { useEffect, useState } from 'react'
import type { UpdateVmInput, VmLogEvent, VmView, WispVmStats } from '../../shared/types'
import { cn, formatBytes, formatMemory } from '../lib/utils'
import { DistroBadge, StatusDot } from './StatusDot'
import { DisplayTab } from './DisplayTab'
import { TerminalTab } from './TerminalTab'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { Switch } from './ui/switch'

type DetailTab = 'terminal' | 'display' | 'info' | 'mounts' | 'network' | 'logs'

interface MachineDetailProps {
  vm: VmView
  wispStats?: WispVmStats
  onStart: (id: string) => void
  onStop: (id: string) => void
  onRestart: (id: string) => void
  onUpdate: (id: string, patch: UpdateVmInput) => Promise<void>
  onDelete: (id: string) => Promise<void>
  onClone: (id: string) => Promise<void>
  onResetDisk: (id: string) => Promise<void>
  onSetNetworkEnabled: (id: string, enabled: boolean) => Promise<void>
}

export function MachineDetail({
  vm,
  wispStats,
  onStart,
  onStop,
  onRestart,
  onUpdate,
  onDelete,
  onClone,
  onResetDisk,
  onSetNetworkEnabled
}: MachineDetailProps) {
  const [tab, setTab] = useState<DetailTab>('terminal')
  const [logs, setLogs] = useState<VmLogEvent[]>([])
  const [newGuestPath, setNewGuestPath] = useState('/mnt/shared')
  const [newHostPort, setNewHostPort] = useState('8080')
  const [newGuestPort, setNewGuestPort] = useState('80')

  useEffect(() => {
    let active = true
    void window.vmstack.getLogs(vm.id).then((initial) => {
      if (active) setLogs(initial)
    })
    const unsub = window.vmstack.onVmLog((ev) => {
      if (ev.vmId === vm.id) {
        setLogs((prev) => [...prev.slice(-499), ev])
      }
    })
    return () => {
      active = false
      unsub()
    }
  }, [vm.id])

  const isRunning = vm.runtime.status === 'running'
  const isBusy = vm.runtime.status === 'starting' || vm.runtime.status === 'stopping'

  const tabs: Array<{ id: DetailTab; label: string; icon: typeof TerminalSquare }> = [
    { id: 'terminal', label: 'Terminal', icon: TerminalSquare },
    { id: 'display', label: 'Display', icon: Monitor },
    { id: 'info', label: 'Info', icon: Info },
    { id: 'mounts', label: 'Mounts', icon: FolderOpen },
    { id: 'network', label: 'Ports & Network', icon: Network },
    { id: 'logs', label: 'Logs', icon: ScrollText }
  ]

  const handleAddMount = async () => {
    const folder = await window.vmstack.selectFolder()
    if (!folder) return
    const guestPath = newGuestPath.trim() || '/mnt/shared'
    const nextMounts = [
      ...vm.mounts,
      { id: crypto.randomUUID(), hostPath: folder, guestPath, readOnly: false }
    ]
    await onUpdate(vm.id, { mounts: nextMounts })
  }

  const handleAddPortForward = async () => {
    const hostPort = Number(newHostPort)
    const guestPort = Number(newGuestPort)
    if (!Number.isInteger(hostPort) || hostPort < 1024 || hostPort > 65535) return
    if (!Number.isInteger(guestPort) || guestPort < 1 || guestPort > 65535) return
    const next = [
      ...vm.portForwards,
      { id: crypto.randomUUID(), hostPort, guestPort, protocol: 'tcp' as const }
    ]
    await onUpdate(vm.id, { portForwards: next })
  }

  return (
    <main className="flex h-full flex-1 flex-col overflow-hidden bg-[var(--bg-canvas)]">
      {/* Header */}
      <header className="titlebar-drag flex h-[54px] shrink-0 items-center justify-between border-b border-[var(--border-subtle)] px-4">
        <div className="flex min-w-0 items-center gap-3">
          <DistroBadge distro={vm.distro} />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="truncate text-[14px] font-semibold tracking-tight text-[var(--text-primary)]">
                {vm.name}
              </h1>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] capitalize text-[var(--text-secondary)]">
                <StatusDot status={vm.runtime.status} />
                {vm.runtime.status}
              </span>
            </div>
            <div className="font-mono-nums text-[11px] text-[var(--text-muted)]">
              {vm.distro} • aarch64 (kwemu) • {formatMemory(vm.memoryMiB)} RAM • {vm.cpus} vCPU
            </div>
          </div>
        </div>

        <div className="titlebar-no-drag flex items-center gap-1.5">
          {isRunning ? (
            <>
              <Button variant="secondary" disabled={isBusy} onClick={() => onStop(vm.id)}>
                <Square className="h-3 w-3" />
                Stop
              </Button>
              <Button variant="ghost" size="icon" title="Restart" onClick={() => onRestart(vm.id)}>
                <RotateCw className="h-3.5 w-3.5" />
              </Button>
            </>
          ) : (
            <Button variant="primary" disabled={isBusy} onClick={() => onStart(vm.id)}>
              <Play className="h-3 w-3" />
              {vm.runtime.status === 'starting' ? 'Starting...' : 'Start'}
            </Button>
          )}
          <Button variant="ghost" size="icon" title="Clone machine" onClick={() => void onClone(vm.id)}>
            <Copy className="h-3.5 w-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            title="Delete machine"
            className="text-red-400/80 hover:text-red-400"
            onClick={() => void onDelete(vm.id)}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      </header>

      {/* Segmented Tab Bar */}
      <div className="flex shrink-0 items-center gap-1 border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/50 px-4 py-1.5">
        {tabs.map((t) => {
          const Icon = t.icon
          const active = tab === t.id
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={cn(
                'flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[12px] font-medium transition-colors cursor-pointer',
                active
                  ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-xs border border-[var(--border-subtle)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
              )}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          )
        })}
      </div>

      {/* Tab Content */}
      <div className="flex-1 overflow-hidden">
        {tab === 'terminal' && <TerminalTab vm={vm} onStart={onStart} />}
        {tab === 'display' && <DisplayTab vm={vm} onStart={onStart} />}

        {tab === 'info' && (
          <div className="h-full overflow-y-auto p-5 space-y-5 max-w-2xl">
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] divide-y divide-[var(--border-subtle)]">
              <div className="flex items-center justify-between px-4 py-2.5">
                <span className="text-[var(--text-secondary)]">Distribution</span>
                <span className="font-mono-nums font-medium">{vm.distro}</span>
              </div>
              <div className="flex items-center justify-between px-4 py-2.5">
                <span className="text-[var(--text-secondary)]">Architecture</span>
                <span className="font-mono-nums">aarch64 (Linux Wasm + kwemu JIT)</span>
              </div>
              <div className="flex items-center justify-between px-4 py-2.5">
                <span className="text-[var(--text-secondary)]">Memory</span>
                <div className="flex items-center gap-1.5">
                  {[512, 1024, 2048, 4096].map((mb) => (
                    <button
                      key={mb}
                      type="button"
                      onClick={() => void onUpdate(vm.id, { memoryMiB: mb })}
                      className={cn(
                        'font-mono-nums rounded px-2 py-0.5 text-[11.5px] border cursor-pointer',
                        vm.memoryMiB === mb
                          ? 'border-[#5E6AD2] bg-[#5E6AD2]/15 text-[var(--text-primary)]'
                          : 'border-[var(--border-subtle)] text-[var(--text-muted)]'
                      )}
                    >
                      {formatMemory(mb)}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-between px-4 py-2.5">
                <span className="text-[var(--text-secondary)]">vCPUs</span>
                <div className="flex items-center gap-1.5">
                  {[1, 2, 4].map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => void onUpdate(vm.id, { cpus: c })}
                      className={cn(
                        'font-mono-nums rounded px-2.5 py-0.5 text-[11.5px] border cursor-pointer',
                        vm.cpus === c
                          ? 'border-[#5E6AD2] bg-[#5E6AD2]/15 text-[var(--text-primary)]'
                          : 'border-[var(--border-subtle)] text-[var(--text-muted)]'
                      )}
                    >
                      {c}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-between px-4 py-2.5">
                <span className="text-[var(--text-secondary)]">Auto-start on app launch</span>
                <Switch
                  checked={vm.autoStart}
                  onCheckedChange={(checked) => void onUpdate(vm.id, { autoStart: checked })}
                />
              </div>
            </div>

            <div className="flex items-center justify-between rounded-lg border border-red-500/20 bg-red-500/5 px-4 py-3">
              <div>
                <div className="text-[12.5px] font-medium text-[var(--text-primary)]">
                  Factory Reset Disk
                </div>
                <div className="text-[11.5px] text-[var(--text-muted)]">
                  Wipes the persistent overlay disk for this machine.
                </div>
              </div>
              <Button variant="danger" onClick={() => void onResetDisk(vm.id)}>
                <HardDrive className="h-3.5 w-3.5" />
                Reset Disk
              </Button>
            </div>
          </div>
        )}

        {tab === 'mounts' && (
          <div className="h-full overflow-y-auto p-5 space-y-4 max-w-2xl">
            <div className="flex items-center gap-2">
              <Input
                value={newGuestPath}
                onChange={(e) => setNewGuestPath(e.target.value)}
                placeholder="/mnt/shared"
                className="max-w-[200px] font-mono-nums"
              />
              <Button variant="primary" size="md" onClick={() => void handleAddMount()}>
                <FolderOpen className="h-3.5 w-3.5" />
                Add Host Folder
              </Button>
            </div>

            {vm.mounts.length === 0 ? (
              <p className="text-[12px] text-[var(--text-muted)]">
                No host folders mounted. Added mounts take effect on next machine start.
              </p>
            ) : (
              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] divide-y divide-[var(--border-subtle)]">
                {vm.mounts.map((m) => (
                  <div key={m.id} className="flex items-center justify-between px-4 py-2.5 gap-3">
                    <div className="min-w-0">
                      <div className="font-mono-nums truncate text-[12px] text-[var(--text-primary)]">
                        {m.hostPath}
                      </div>
                      <div className="font-mono-nums text-[11px] text-[var(--text-muted)]">
                        → {m.guestPath} {m.readOnly ? '(read-only)' : '(read-write)'}
                      </div>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() =>
                        void onUpdate(vm.id, {
                          mounts: vm.mounts.filter((item) => item.id !== m.id)
                        })
                      }
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'network' && (
          <div className="h-full overflow-y-auto p-5 space-y-5 max-w-2xl">
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-[13px] font-medium text-[var(--text-primary)]">
                    Embedded Wisp Networking
                  </div>
                  <div className="text-[11.5px] text-[var(--text-muted)]">
                    Toggle outbound TCP/UDP access through VMStack&apos;s local Wisp proxy.
                  </div>
                </div>
                <Switch
                  checked={vm.networkEnabled}
                  onCheckedChange={(checked) => void onSetNetworkEnabled(vm.id, checked)}
                />
              </div>

              <div className="grid grid-cols-3 gap-2 pt-1">
                <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2">
                  <div className="text-[10.5px] text-[var(--text-muted)]">Active Sockets</div>
                  <div className="font-mono-nums mt-0.5 text-[14px] font-semibold">
                    {wispStats?.activeSockets ?? 0}
                  </div>
                </div>
                <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2">
                  <div className="text-[10.5px] text-[var(--text-muted)]">RX</div>
                  <div className="font-mono-nums mt-0.5 text-[14px] font-semibold">
                    {formatBytes(wispStats?.bytesRx ?? 0)}
                  </div>
                </div>
                <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2">
                  <div className="text-[10.5px] text-[var(--text-muted)]">TX</div>
                  <div className="font-mono-nums mt-0.5 text-[14px] font-semibold">
                    {formatBytes(wispStats?.bytesTx ?? 0)}
                  </div>
                </div>
              </div>
            </div>

            <div className="space-y-2.5">
              <div className="text-[12.5px] font-medium text-[var(--text-primary)]">
                Port Forwarding (127.0.0.1)
              </div>
              <div className="flex items-center gap-2">
                <Input
                  value={newHostPort}
                  onChange={(e) => setNewHostPort(e.target.value)}
                  placeholder="Host port (e.g. 8080)"
                  className="max-w-[130px] font-mono-nums"
                />
                <span className="text-[var(--text-muted)]">→</span>
                <Input
                  value={newGuestPort}
                  onChange={(e) => setNewGuestPort(e.target.value)}
                  placeholder="Guest port (e.g. 80)"
                  className="max-w-[130px] font-mono-nums"
                />
                <Button variant="primary" size="md" onClick={() => void handleAddPortForward()}>
                  <Plus className="h-3.5 w-3.5" />
                  Add Rule
                </Button>
              </div>

              {vm.portForwards.length > 0 && (
                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] divide-y divide-[var(--border-subtle)]">
                  {vm.portForwards.map((p) => (
                    <div key={p.id} className="flex items-center justify-between px-4 py-2">
                      <div className="flex items-center gap-2 font-mono-nums text-[12px]">
                        <span>127.0.0.1:{p.hostPort}</span>
                        <span className="text-[var(--text-muted)]">→</span>
                        <span>guest:{p.guestPort}</span>
                      </div>
                      <div className="flex items-center gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            void window.vmstack.openExternal(`http://127.0.0.1:${p.hostPort}`)
                          }
                        >
                          <ExternalLink className="h-3 w-3" />
                          Open
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() =>
                            void onUpdate(vm.id, {
                              portForwards: vm.portForwards.filter((x) => x.id !== p.id)
                            })
                          }
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'logs' && (
          <div className="flex h-full flex-col bg-[#111113]">
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-2">
              <span className="text-[11.5px] text-zinc-400">{logs.length} log entries</span>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  void window.vmstack.clearLogs(vm.id)
                  setLogs([])
                }}
              >
                Clear
              </Button>
            </div>
            <div className="font-mono-nums flex-1 overflow-y-auto p-4 text-[11.5px] text-zinc-300 space-y-1 select-text">
              {logs.length === 0 ? (
                <div className="text-zinc-500">No logs recorded for this machine yet.</div>
              ) : (
                logs.map((entry, idx) => (
                  <div key={`${entry.timestamp}-${idx}`} className="flex gap-2">
                    <span className="shrink-0 text-zinc-500">
                      {entry.timestamp.slice(11, 19)}
                    </span>
                    <span className="break-all">{entry.line}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </main>
  )
}
