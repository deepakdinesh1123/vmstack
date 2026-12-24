import { Plus, Terminal } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type {
  AppSettings,
  CreateVmInput,
  UpdateVmInput,
  VmView,
  WispTelemetrySnapshot
} from '../shared/types'
import { CreateVmModal } from './components/CreateVmModal'
import { ImagesView } from './components/ImagesView'
import { MachineDetail } from './components/MachineDetail'
import { MachineList } from './components/MachineList'
import { NetworkView } from './components/NetworkView'
import { SettingsView } from './components/SettingsView'
import { Sidebar, type NavSection } from './components/Sidebar'
import { Button } from './components/ui/button'

export function App() {
  const [section, setSection] = useState<NavSection>('machines')
  const [vms, setVms] = useState<VmView[]>([])
  const [selectedVmId, setSelectedVmId] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [createOpen, setCreateOpen] = useState(false)
  const [wisp, setWisp] = useState<WispTelemetrySnapshot | null>(null)
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    void window.vmstack.listVms().then((list) => {
      setVms(list)
      if (list.length > 0) setSelectedVmId((prev) => prev ?? list[0].id)
    })
    void window.vmstack.getWispStatus().then(setWisp)
    void window.vmstack.getSettings().then(setSettings)

    const unsubVms = window.vmstack.onVmStateChanged((list) => {
      setVms(list)
      setSelectedVmId((prev) => {
        if (prev && list.some((v) => v.id === prev)) return prev
        return list[0]?.id ?? null
      })
    })
    const unsubWisp = window.vmstack.onWispTelemetry(setWisp)
    const unsubSelectVm = window.vmstack.onSelectVm((vmId) => {
      setSection('machines')
      setSelectedVmId(vmId)
    })

    return () => {
      unsubVms()
      unsubWisp()
      unsubSelectVm()
    }
  }, [])

  // Apply dark/light theme class
  useEffect(() => {
    const theme = settings?.theme ?? 'system'
    const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? true
    const useDark = theme === 'dark' || (theme === 'system' && prefersDark)
    document.documentElement.classList.toggle('dark', useDark)
  }, [settings?.theme])

  // Keyboard shortcuts: Cmd/Ctrl+N (New), Cmd/Ctrl+K (Filter), Cmd/Ctrl+, (Settings)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return
      if (e.key.toLowerCase() === 'n') {
        e.preventDefault()
        setCreateOpen(true)
      } else if (e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setSection('machines')
        setTimeout(() => searchInputRef.current?.focus(), 0)
      } else if (e.key === ',') {
        e.preventDefault()
        setSection('settings')
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const selectedVm = vms.find((v) => v.id === selectedVmId) ?? null
  const runningCount = vms.filter((v) => v.runtime.status === 'running').length

  const handleCreate = async (input: CreateVmInput, startImmediately: boolean) => {
    const created = await window.vmstack.createVm(input)
    setSelectedVmId(created.id)
    setSection('machines')
    if (startImmediately) {
      void window.vmstack.startVm(created.id)
    }
  }

  const handleUpdateVm = async (id: string, patch: UpdateVmInput) => {
    await window.vmstack.updateVm(id, patch)
  }

  const handleClone = async (id: string) => {
    const source = vms.find((v) => v.id === id)
    if (!source) return
    const cloned = await window.vmstack.cloneVm(id, `${source.name}-copy-${Date.now() % 1000}`)
    setSelectedVmId(cloned.id)
  }

  const handleUpdateSettings = async (patch: Partial<AppSettings>) => {
    const next = await window.vmstack.updateSettings(patch)
    setSettings(next)
  }

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <Sidebar
        activeSection={section}
        onSelectSection={setSection}
        runningCount={runningCount}
        wisp={wisp}
        isMac={window.vmstack.platform === 'darwin'}
      />

      {section === 'machines' && (
        <>
          <MachineList
            vms={vms}
            selectedId={selectedVmId}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            onSelect={setSelectedVmId}
            onCreateClick={() => setCreateOpen(true)}
            onStart={(id) => void window.vmstack.startVm(id)}
            onStop={(id) => void window.vmstack.stopVm(id)}
            searchInputRef={searchInputRef}
          />

          {selectedVm ? (
            <MachineDetail
              vm={selectedVm}
              wispStats={wisp?.perVm[selectedVm.id]}
              onStart={(id) => void window.vmstack.startVm(id)}
              onStop={(id) => void window.vmstack.stopVm(id)}
              onRestart={(id) => void window.vmstack.restartVm(id)}
              onUpdate={handleUpdateVm}
              onDelete={(id) => window.vmstack.deleteVm(id)}
              onClone={handleClone}
              onResetDisk={(id) => window.vmstack.resetVmDisk(id)}
              onSetNetworkEnabled={async (id, enabled) => {
                await window.vmstack.setVmNetworkEnabled(id, enabled)
              }}
            />
          ) : (
            <main className="flex flex-1 flex-col items-center justify-center p-8 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[#7C86E8]">
                <Terminal className="h-6 w-6" />
              </div>
              <h2 className="mt-4 text-[15px] font-semibold">No Machine Selected</h2>
              <p className="mt-1 max-w-xs text-[12.5px] text-[var(--text-muted)]">
                Spin up a lightweight Linux VM in under a second with Unkernel and embedded Wisp
                networking.
              </p>
              <Button
                variant="primary"
                size="md"
                className="mt-4"
                onClick={() => setCreateOpen(true)}
              >
                <Plus className="h-4 w-4" />
                New Machine
              </Button>
            </main>
          )}
        </>
      )}

      {section === 'images' && <ImagesView />}
      {section === 'network' && <NetworkView wisp={wisp} vms={vms} />}
      {section === 'settings' && settings && (
        <SettingsView settings={settings} onUpdate={handleUpdateSettings} />
      )}

      <CreateVmModal
        open={createOpen}
        onOpenChange={setCreateOpen}
        onSubmit={handleCreate}
        defaultMemoryMiB={settings?.defaultMemoryMiB ?? 1024}
        defaultCpus={settings?.defaultCpus ?? 2}
      />
    </div>
  )
}
