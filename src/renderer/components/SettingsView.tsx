import { useState } from 'react'
import type { AppSettings, AppTheme } from '../../shared/types'
import { cn, formatMemory } from '../lib/utils'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { Switch } from './ui/switch'

interface SettingsViewProps {
  settings: AppSettings
  onUpdate: (patch: Partial<AppSettings>) => Promise<void>
}

const THEMES: AppTheme[] = ['system', 'dark', 'light']

export function SettingsView({ settings, onUpdate }: SettingsViewProps) {
  const [registryUrl, setRegistryUrl] = useState(settings.distroRegistryUrl)

  return (
    <main className="flex h-full flex-1 flex-col overflow-hidden bg-[var(--bg-canvas)]">
      <header className="titlebar-drag flex h-[54px] shrink-0 items-center border-b border-[var(--border-subtle)] px-5">
        <div>
          <h1 className="text-[14px] font-semibold tracking-tight">Settings</h1>
          <p className="text-[11.5px] text-[var(--text-muted)]">
            Configure appearance, default machine resources, and embedded Wisp proxy policy.
          </p>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto p-5 max-w-2xl space-y-5">
        {/* General */}
        <section className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] divide-y divide-[var(--border-subtle)]">
          <div className="flex items-center justify-between px-4 py-3">
            <div>
              <div className="text-[12.5px] font-medium">Appearance</div>
              <div className="text-[11.5px] text-[var(--text-muted)]">
                Match your OS or lock dark/light mode.
              </div>
            </div>
            <div className="flex gap-1">
              {THEMES.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => void onUpdate({ theme: t })}
                  className={cn(
                    'rounded-md border px-2.5 py-1 text-[11.5px] capitalize cursor-pointer',
                    settings.theme === t
                      ? 'border-[#5E6AD2] bg-[#5E6AD2]/15 text-[var(--text-primary)]'
                      : 'border-[var(--border-subtle)] text-[var(--text-secondary)]'
                  )}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between px-4 py-3">
            <div>
              <div className="text-[12.5px] font-medium">Keep running in System Tray</div>
              <div className="text-[11.5px] text-[var(--text-muted)]">
                Closing the window keeps Linux machines running in the background.
              </div>
            </div>
            <Switch
              checked={settings.keepRunningInTray}
              onCheckedChange={(checked) => void onUpdate({ keepRunningInTray: checked })}
            />
          </div>

          <div className="flex items-center justify-between px-4 py-3">
            <div>
              <div className="text-[12.5px] font-medium">Default Machine Memory</div>
              <div className="text-[11.5px] text-[var(--text-muted)]">
                Applied to newly created machines.
              </div>
            </div>
            <div className="flex gap-1">
              {[512, 1024, 2048, 4096].map((mb) => (
                <button
                  key={mb}
                  type="button"
                  onClick={() => void onUpdate({ defaultMemoryMiB: mb })}
                  className={cn(
                    'font-mono-nums rounded-md border px-2 py-1 text-[11.5px] cursor-pointer',
                    settings.defaultMemoryMiB === mb
                      ? 'border-[#5E6AD2] bg-[#5E6AD2]/15 text-[var(--text-primary)]'
                      : 'border-[var(--border-subtle)] text-[var(--text-secondary)]'
                  )}
                >
                  {formatMemory(mb)}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Embedded Wisp Proxy Policy */}
        <section className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] divide-y divide-[var(--border-subtle)]">
          <div className="flex items-center justify-between px-4 py-3">
            <div>
              <div className="text-[12.5px] font-medium">Allow Private LAN IPs via Wisp</div>
              <div className="text-[11.5px] text-[var(--text-muted)]">
                Allow VMs to connect to RFC 1918 private network addresses (10.x, 192.168.x).
              </div>
            </div>
            <Switch
              checked={settings.wispAllowPrivateIps}
              onCheckedChange={(checked) => void onUpdate({ wispAllowPrivateIps: checked })}
            />
          </div>

          <div className="flex items-center justify-between px-4 py-3">
            <div>
              <div className="text-[12.5px] font-medium">Allow Host Loopback IPs via Wisp</div>
              <div className="text-[11.5px] text-[var(--text-muted)]">
                Allow VMs to reach services listening on host 127.0.0.1.
              </div>
            </div>
            <Switch
              checked={settings.wispAllowLoopbackIps}
              onCheckedChange={(checked) => void onUpdate({ wispAllowLoopbackIps: checked })}
            />
          </div>
        </section>

        {/* Pre-built Distro Registry */}
        <section className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4 space-y-2.5">
          <div>
            <div className="text-[12.5px] font-medium">Distro Registry URL (distros.json)</div>
            <div className="text-[11.5px] text-[var(--text-muted)]">
              Point VMStack to your GitHub Release manifest published by the Build &amp; Publish
              Distro Images workflow.
            </div>
          </div>
          <div className="flex gap-2">
            <Input
              value={registryUrl}
              onChange={(e) => setRegistryUrl(e.target.value)}
              placeholder="https://github.com/owner/vmstack/releases/download/distros-latest/distros.json"
              className="font-mono-nums"
            />
            <Button
              variant="primary"
              size="md"
              onClick={() => void onUpdate({ distroRegistryUrl: registryUrl.trim() })}
            >
              Save
            </Button>
          </div>
        </section>
      </div>
    </main>
  )
}
