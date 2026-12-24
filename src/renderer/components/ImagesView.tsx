import { CheckCircle2, Download, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { DistroInfo } from '../../shared/types'
import { formatBytes } from '../lib/utils'
import { DistroBadge } from './StatusDot'
import { Button } from './ui/button'

export function ImagesView() {
  const [distros, setDistros] = useState<DistroInfo[]>([])
  const [progress, setProgress] = useState<Record<string, number>>({})
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void window.vmstack.listDistros().then(setDistros)
    const unsub = window.vmstack.onDistroProgress((p) => {
      setProgress((prev) => ({ ...prev, [p.distro]: p.percent }))
    })
    return unsub
  }, [])

  const handleDownload = async (id: DistroInfo['id']) => {
    setError(null)
    setProgress((prev) => ({ ...prev, [id]: 0 }))
    try {
      const updated = await window.vmstack.downloadDistro(id)
      setDistros(updated)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setProgress((prev) => {
        const next = { ...prev }
        delete next[id]
        return next
      })
    }
  }

  const handleDelete = async (id: DistroInfo['id']) => {
    const updated = await window.vmstack.deleteDistro(id)
    setDistros(updated)
  }

  return (
    <main className="flex h-full flex-1 flex-col overflow-hidden bg-[var(--bg-canvas)]">
      <header className="titlebar-drag flex h-[54px] shrink-0 items-center border-b border-[var(--border-subtle)] px-5">
        <div>
          <h1 className="text-[14px] font-semibold tracking-tight">Images &amp; Distros</h1>
          <p className="text-[11.5px] text-[var(--text-muted)]">
            Read-only Linux rootfs images cached locally for sub-second boots.
          </p>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto p-5 max-w-3xl space-y-3">
        {error && (
          <div className="rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-[12px] text-red-400">
            {error}
          </div>
        )}

        <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] divide-y divide-[var(--border-subtle)]">
          {distros.map((d) => {
            const pct = progress[d.id]
            const isDownloading = pct !== undefined

            return (
              <div key={d.id} className="flex items-center justify-between px-4 py-3.5 gap-4">
                <div className="flex items-center gap-3 min-w-0">
                  <DistroBadge distro={d.id} />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[13px] font-medium text-[var(--text-primary)]">
                        {d.name}
                      </span>
                      {d.cached && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10.5px] text-emerald-400">
                          <CheckCircle2 className="h-3 w-3" />
                          {d.id === 'base'
                            ? 'Bundled'
                            : d.sizeBytes
                              ? formatBytes(d.sizeBytes)
                              : 'Cached'}
                        </span>
                      )}
                    </div>
                    <p className="text-[11.5px] text-[var(--text-muted)] truncate">
                      {d.description}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {d.id !== 'base' && !d.cached && (
                    <Button
                      variant="primary"
                      disabled={isDownloading}
                      onClick={() => void handleDownload(d.id)}
                    >
                      <Download className="h-3.5 w-3.5" />
                      {isDownloading ? `Downloading ${pct}%` : 'Download'}
                    </Button>
                  )}
                  {d.id !== 'base' && d.cached && (
                    <Button variant="ghost" size="icon" onClick={() => void handleDelete(d.id)}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </main>
  )
}
