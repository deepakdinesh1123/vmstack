import { FolderOpen, Monitor, Plus, TerminalSquare } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { CreateVmInput, DistroInfo, VmDistro } from '../../shared/types'
import { cn, formatMemory } from '../lib/utils'
import { Button } from './ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './ui/dialog'
import { Input } from './ui/input'

interface CreateVmModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSubmit: (input: CreateVmInput, startImmediately: boolean) => Promise<void>
  defaultMemoryMiB: number
  defaultCpus: number
}

const FALLBACK_DISTROS: Array<{ id: string; label: string; subtitle: string }> = [
  { id: 'alpine', label: 'Alpine Linux', subtitle: 'Fast & minimal (~apk)' },
  { id: 'debian', label: 'Debian', subtitle: 'Full userland (~apt)' },
  { id: 'base', label: 'Base Linux', subtitle: 'Zero-download BusyBox' }
]

const RAM_PRESETS = [512, 1024, 2048, 4096]
const CPU_PRESETS = [1, 2, 4]

export function CreateVmModal({
  open,
  onOpenChange,
  onSubmit,
  defaultMemoryMiB,
  defaultCpus
}: CreateVmModalProps) {
  const [name, setName] = useState('')
  const [distro, setDistro] = useState<VmDistro>('alpine')
  const [guiEnabled, setGuiEnabled] = useState(true)
  const [availableDistros, setAvailableDistros] = useState(FALLBACK_DISTROS)
  const [memoryMiB, setMemoryMiB] = useState(defaultMemoryMiB)
  const [cpus, setCpus] = useState(defaultCpus)
  const [hostMount, setHostMount] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!open) return
    void window.vmstack.listDistros().then((list: DistroInfo[]) => {
      const baseList = list.filter((d) => d.variant !== 'desktop' && !d.id.endsWith('-desktop'))
      if (baseList.length > 0) {
        setAvailableDistros(
          baseList.map((d) => ({
            id: d.id,
            label: d.name,
            subtitle: d.cached ? 'Cached locally' : d.source === 'registry' ? 'Pre-built EROFS' : d.description
          }))
        )
      }
    })
  }, [open])

  const handlePickFolder = async () => {
    const selected = await window.vmstack.selectFolder()
    if (selected) setHostMount(selected)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    const trimmed = name.trim() || `${distro}-${Math.floor(Math.random() * 90 + 10)}`
    setSubmitting(true)
    try {
      await onSubmit(
        {
          name: trimmed,
          distro,
          memoryMiB,
          cpus,
          networkEnabled: true,
          guiEnabled: distro === 'base' ? false : guiEnabled,
          mounts: hostMount
            ? [{ hostPath: hostMount, guestPath: '/mnt/host', readOnly: false }]
            : []
        },
        true
      )
      setName('')
      setHostMount('')
      onOpenChange(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogTitle>New Machine</DialogTitle>
        <DialogDescription>
          Boot an isolated Linux VM in WebAssembly via Unkernel with embedded Wisp networking.
        </DialogDescription>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          {/* Name */}
          <div>
            <label className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]">
              Machine Name
            </label>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={`${distro}-dev`}
              autoFocus
            />
          </div>

          {/* Distro Cards */}
          <div>
            <label className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]">
              Distribution
            </label>
            <div className="grid max-h-[160px] grid-cols-2 gap-2 overflow-y-auto pr-0.5">
              {availableDistros.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => {
                    setDistro(d.id)
                    if (d.id === 'base') setGuiEnabled(false)
                  }}
                  className={cn(
                    'rounded-lg border p-2.5 text-left transition-colors cursor-pointer',
                    distro === d.id
                      ? 'border-[#5E6AD2] bg-[#5E6AD2]/15'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)]'
                  )}
                >
                  <div className="text-[12.5px] font-semibold text-[var(--text-primary)]">
                    {d.label}
                  </div>
                  <div className="mt-0.5 text-[10.5px] text-[var(--text-muted)]">{d.subtitle}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Environment: Desktop + Terminal vs Terminal Only */}
          {distro !== 'base' && (
            <div>
              <label className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]">
                Environment
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setGuiEnabled(true)}
                  className={cn(
                    'flex items-start gap-2 rounded-lg border p-2.5 text-left transition-colors cursor-pointer',
                    guiEnabled
                      ? 'border-[#5E6AD2] bg-[#5E6AD2]/15'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)]'
                  )}
                >
                  <Monitor className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#7C86E8]" />
                  <div>
                    <div className="text-[12px] font-semibold text-[var(--text-primary)]">
                      Desktop + Terminal
                    </div>
                    <div className="text-[10.5px] text-[var(--text-muted)]">
                      Pre-configured GUI desktop
                    </div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setGuiEnabled(false)}
                  className={cn(
                    'flex items-start gap-2 rounded-lg border p-2.5 text-left transition-colors cursor-pointer',
                    !guiEnabled
                      ? 'border-[#5E6AD2] bg-[#5E6AD2]/15'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)]'
                  )}
                >
                  <TerminalSquare className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" />
                  <div>
                    <div className="text-[12px] font-semibold text-[var(--text-primary)]">
                      Terminal Only
                    </div>
                    <div className="text-[10.5px] text-[var(--text-muted)]">
                      Minimal headless Linux
                    </div>
                  </div>
                </button>
              </div>
            </div>
          )}

          {/* RAM & CPUs */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]">
                Memory
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                {RAM_PRESETS.map((mb) => (
                  <button
                    key={mb}
                    type="button"
                    onClick={() => setMemoryMiB(mb)}
                    className={cn(
                      'font-mono-nums rounded-md border py-1 text-[11.5px] cursor-pointer',
                      memoryMiB === mb
                        ? 'border-[#5E6AD2] bg-[#5E6AD2]/15 text-[var(--text-primary)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
                    )}
                  >
                    {formatMemory(mb)}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]">
                vCPUs
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                {CPU_PRESETS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setCpus(c)}
                    className={cn(
                      'font-mono-nums rounded-md border py-1 text-[11.5px] cursor-pointer',
                      cpus === c
                        ? 'border-[#5E6AD2] bg-[#5E6AD2]/15 text-[var(--text-primary)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
                    )}
                  >
                    {c}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Optional Host Mount */}
          <div>
            <label className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]">
              Host Folder Mount (optional → /mnt/host)
            </label>
            <div className="flex gap-2">
              <Input
                value={hostMount}
                onChange={(e) => setHostMount(e.target.value)}
                placeholder="Select a folder to share..."
              />
              <Button type="button" variant="secondary" size="md" onClick={handlePickFolder}>
                <FolderOpen className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>

          {error && <p className="text-[12px] text-red-400">{error}</p>}

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="md" disabled={submitting}>
              <Plus className="h-3.5 w-3.5" />
              {submitting ? 'Creating...' : 'Create & Start'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
