import { Shield, Wifi } from 'lucide-react'
import type { VmView, WispTelemetrySnapshot } from '../../shared/types'
import { formatBytes } from '../lib/utils'
import { StatusDot } from './StatusDot'

interface NetworkViewProps {
  wisp: WispTelemetrySnapshot | null
  vms: VmView[]
}

export function NetworkView({ wisp, vms }: NetworkViewProps) {
  const vmNameById = new Map(vms.map((v) => [v.id, v.name]))
  const perVmEntries = wisp ? Object.values(wisp.perVm) : []

  return (
    <main className="flex h-full flex-1 flex-col overflow-hidden bg-[var(--bg-canvas)]">
      <header className="titlebar-drag flex h-[54px] shrink-0 items-center justify-between border-b border-[var(--border-subtle)] px-5">
        <div>
          <h1 className="text-[14px] font-semibold tracking-tight">Embedded Wisp Proxy</h1>
          <p className="text-[11.5px] text-[var(--text-muted)]">
            Loopback-only multiplexed TCP/UDP relay powering all VM network traffic.
          </p>
        </div>
        <span className="font-mono-nums inline-flex items-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1 text-[11.5px]">
          <StatusDot status={wisp?.running ? 'running' : 'stopped'} />
          {wisp?.running ? `ws://${wisp.host}:${wisp.port}/wisp/` : 'Stopped'}
        </span>
      </header>

      <div className="flex-1 overflow-y-auto p-5 max-w-3xl space-y-5">
        {/* Global stats */}
        <div className="grid grid-cols-3 gap-3">
          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3.5">
            <div className="text-[11px] text-[var(--text-muted)]">Active Wisp Sockets</div>
            <div className="font-mono-nums mt-1 text-[20px] font-semibold">
              {wisp?.totalActiveSockets ?? 0}
            </div>
          </div>
          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3.5">
            <div className="text-[11px] text-[var(--text-muted)]">Total Received (RX)</div>
            <div className="font-mono-nums mt-1 text-[20px] font-semibold">
              {formatBytes(wisp?.totalBytesRx ?? 0)}
            </div>
          </div>
          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3.5">
            <div className="text-[11px] text-[var(--text-muted)]">Total Transmitted (TX)</div>
            <div className="font-mono-nums mt-1 text-[20px] font-semibold">
              {formatBytes(wisp?.totalBytesTx ?? 0)}
            </div>
          </div>
        </div>

        {/* Security summary */}
        <div className="flex items-center gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 py-3 text-[12px]">
          <Shield className="h-4 w-4 text-[#7C86E8] shrink-0" />
          <div className="text-[var(--text-secondary)]">
            Bound to <span className="font-mono-nums text-[var(--text-primary)]">127.0.0.1</span>{' '}
            with per-session token auth • Private IPs:{' '}
            <strong>{wisp?.allowPrivateIps ? 'Allowed' : 'Blocked'}</strong> • Loopback IPs:{' '}
            <strong>{wisp?.allowLoopbackIps ? 'Allowed' : 'Blocked'}</strong>
          </div>
        </div>

        {/* Per-VM Table */}
        <div className="space-y-2">
          <h2 className="text-[12.5px] font-semibold text-[var(--text-secondary)]">
            Per-Machine Activity
          </h2>
          {perVmEntries.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] py-10 text-center">
              <Wifi className="h-5 w-5 text-[var(--text-muted)]" />
              <p className="mt-2 text-[12px] text-[var(--text-muted)]">
                No Wisp traffic yet. Start a machine to see live proxy telemetry.
              </p>
            </div>
          ) : (
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] divide-y divide-[var(--border-subtle)]">
              {perVmEntries.map((entry) => (
                <div key={entry.vmId} className="flex items-center justify-between px-4 py-2.5">
                  <div className="flex items-center gap-2">
                    <StatusDot status={entry.connected ? 'running' : 'stopped'} />
                    <span className="text-[12.5px] font-medium">
                      {vmNameById.get(entry.vmId) ?? entry.vmId}
                    </span>
                  </div>
                  <div className="font-mono-nums flex items-center gap-4 text-[11.5px] text-[var(--text-secondary)]">
                    <span>{entry.activeSockets} sockets</span>
                    <span>RX {formatBytes(entry.bytesRx)}</span>
                    <span>TX {formatBytes(entry.bytesTx)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </main>
  )
}
