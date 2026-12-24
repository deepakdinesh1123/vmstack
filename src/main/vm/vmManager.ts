import { EventEmitter } from 'events'
import { existsSync, mkdirSync, rmSync } from 'fs'
import { join } from 'path'
import type {
  CreateVmInput,
  DisplayFrameEvent,
  DisplayInputEvent,
  MainToWorkerMessage,
  TerminalDataEvent,
  UpdateVmInput,
  VmConfig,
  VmLogEvent,
  VmRuntimeState,
  VmView,
  WorkerToMainMessage
} from '../../shared/types'
import type { EmbeddedWispProxy } from '../wisp/proxyServer'
import { TerminalRingBuffer } from './ringBuffer'
import type { VmStore } from './store'

export interface WorkerHandle extends EventEmitter {
  pid?: number
  postMessage: (message: MainToWorkerMessage) => void
  kill: () => boolean
}

export interface VmManagerOptions {
  userDataDir: string
  store: VmStore
  wispProxy: EmbeddedWispProxy
  spawnWorker: (vmId: string) => WorkerHandle
}

const MAX_LOG_LINES = 500

export class VmManager {
  private readonly userDataDir: string
  private readonly store: VmStore
  private readonly wispProxy: EmbeddedWispProxy
  private readonly spawnWorker: (vmId: string) => WorkerHandle

  private readonly workers = new Map<string, WorkerHandle>()
  private readonly runtimeStates = new Map<string, VmRuntimeState>()
  private readonly terminalBuffers = new Map<string, TerminalRingBuffer>()
  private readonly logs = new Map<string, VmLogEvent[]>()

  private readonly terminalListeners = new Set<(ev: TerminalDataEvent) => void>()
  private readonly stateListeners = new Set<(vms: VmView[]) => void>()
  private readonly logListeners = new Set<(ev: VmLogEvent) => void>()
  private readonly displayFrameListeners = new Set<(ev: DisplayFrameEvent) => void>()
  private readonly displayInactiveListeners = new Set<(vmId: string) => void>()

  constructor(opts: VmManagerOptions) {
    this.userDataDir = opts.userDataDir
    this.store = opts.store
    this.wispProxy = opts.wispProxy
    this.spawnWorker = opts.spawnWorker

    // Sync initial networkEnabled state for all saved VMs
    for (const vm of this.store.listVms()) {
      this.wispProxy.setVmNetworkEnabled(vm.id, vm.networkEnabled)
    }
  }

  onTerminalData(listener: (ev: TerminalDataEvent) => void): () => void {
    this.terminalListeners.add(listener)
    return () => this.terminalListeners.delete(listener)
  }

  onStateChanged(listener: (vms: VmView[]) => void): () => void {
    this.stateListeners.add(listener)
    return () => this.stateListeners.delete(listener)
  }

  onLog(listener: (ev: VmLogEvent) => void): () => void {
    this.logListeners.add(listener)
    return () => this.logListeners.delete(listener)
  }

  onDisplayFrame(listener: (ev: DisplayFrameEvent) => void): () => void {
    this.displayFrameListeners.add(listener)
    return () => this.displayFrameListeners.delete(listener)
  }

  onDisplayInactive(listener: (vmId: string) => void): () => void {
    this.displayInactiveListeners.add(listener)
    return () => this.displayInactiveListeners.delete(listener)
  }

  private emitState(): void {
    const snapshot = this.listVms()
    for (const listener of this.stateListeners) {
      listener(snapshot)
    }
  }

  private appendLog(vmId: string, line: string): void {
    const ev: VmLogEvent = { vmId, line, timestamp: new Date().toISOString() }
    let list = this.logs.get(vmId)
    if (!list) {
      list = []
      this.logs.set(vmId, list)
    }
    list.push(ev)
    if (list.length > MAX_LOG_LINES) {
      list.splice(0, list.length - MAX_LOG_LINES)
    }
    for (const listener of this.logListeners) {
      listener(ev)
    }
  }

  private getRuntime(id: string): VmRuntimeState {
    return (
      this.runtimeStates.get(id) ?? {
        id,
        status: 'stopped',
        activePorts: []
      }
    )
  }

  private setRuntime(id: string, next: VmRuntimeState): void {
    this.runtimeStates.set(id, next)
    this.emitState()
  }

  private getBuffer(id: string): TerminalRingBuffer {
    let buf = this.terminalBuffers.get(id)
    if (!buf) {
      buf = new TerminalRingBuffer(128 * 1024)
      this.terminalBuffers.set(id, buf)
    }
    return buf
  }

  getVmStorageDir(vmId: string): string {
    return join(this.userDataDir, 'vms', vmId)
  }

  listVms(): VmView[] {
    return this.store.listVms().map((cfg) => ({
      ...cfg,
      runtime: this.getRuntime(cfg.id)
    }))
  }

  createVm(input: CreateVmInput): VmView {
    const cfg = this.store.createVm(input)
    this.wispProxy.setVmNetworkEnabled(cfg.id, cfg.networkEnabled)
    this.emitState()
    return { ...cfg, runtime: this.getRuntime(cfg.id) }
  }

  updateVm(id: string, patch: UpdateVmInput): VmView {
    const cfg = this.store.updateVm(id, patch)
    if (patch.networkEnabled !== undefined) {
      this.wispProxy.setVmNetworkEnabled(id, patch.networkEnabled)
    }
    if (patch.mounts !== undefined) {
      this.workers.get(id)?.postMessage({ type: 'mount-sync', mounts: cfg.mounts })
    }
    this.emitState()
    return { ...cfg, runtime: this.getRuntime(id) }
  }

  cloneVm(sourceId: string, newName: string): VmView {
    const cfg = this.store.cloneVm(sourceId, newName)
    this.wispProxy.setVmNetworkEnabled(cfg.id, cfg.networkEnabled)
    this.emitState()
    return { ...cfg, runtime: this.getRuntime(cfg.id) }
  }

  setVmNetworkEnabled(id: string, enabled: boolean): VmView {
    return this.updateVm(id, { networkEnabled: enabled })
  }

  async deleteVm(id: string): Promise<void> {
    if (this.workers.has(id)) {
      await this.stopVm(id)
    }
    this.store.deleteVm(id)
    this.runtimeStates.delete(id)
    this.terminalBuffers.delete(id)
    this.logs.delete(id)
    const dir = this.getVmStorageDir(id)
    if (existsSync(dir)) {
      rmSync(dir, { recursive: true, force: true })
    }
    this.emitState()
  }

  async resetVmDisk(id: string): Promise<void> {
    if (this.workers.has(id)) {
      await this.stopVm(id)
    }
    const dir = this.getVmStorageDir(id)
    if (existsSync(dir)) {
      rmSync(dir, { recursive: true, force: true })
    }
    this.terminalBuffers.get(id)?.clear()
    this.appendLog(id, 'Persistent disk reset.')
  }

  async startVm(id: string): Promise<void> {
    const config: VmConfig | undefined = this.store.getVm(id)
    if (!config) {
      throw new Error(`VM "${id}" not found`)
    }

    const current = this.getRuntime(id)
    if (current.status === 'running' || current.status === 'starting') {
      return
    }

    this.wispProxy.setVmNetworkEnabled(id, config.networkEnabled)
    const vmDir = this.getVmStorageDir(id)
    mkdirSync(vmDir, { recursive: true })
    const diskPath = join(vmDir, 'data.ext4')
    const distroCacheDir = join(this.userDataDir, 'distros')

    this.setRuntime(id, { id, status: 'starting', activePorts: [] })
    const worker = this.spawnWorker(id)
    this.workers.set(id, worker)

    const startedPromise = new Promise<void>((resolve, reject) => {
      let settled = false
      const settle = (fn: () => void) => {
        if (!settled) {
          settled = true
          fn()
        }
      }

      worker.on('message', (msg: WorkerToMainMessage) => {
        if (msg.type === 'started') {
          this.setRuntime(id, {
            id,
            status: 'running',
            pid: worker.pid,
            startedAt: new Date().toISOString(),
            activePorts: msg.activePorts
          })
          settle(resolve)
        } else if (msg.type === 'output') {
          this.getBuffer(id).append(msg.data)
          for (const listener of this.terminalListeners) {
            listener({ vmId: id, data: msg.data })
          }
        } else if (msg.type === 'log') {
          this.appendLog(id, msg.line)
        } else if (msg.type === 'ports') {
          const rt = this.getRuntime(id)
          this.setRuntime(id, { ...rt, activePorts: msg.activePorts })
        } else if (msg.type === 'display-frame') {
          for (const listener of this.displayFrameListeners) {
            listener({ vmId: id, width: msg.width, height: msg.height, data: msg.data })
          }
        } else if (msg.type === 'display-inactive') {
          for (const listener of this.displayInactiveListeners) {
            listener(id)
          }
        } else if (msg.type === 'error') {
          this.appendLog(id, `[error] ${msg.message}`)
          this.setRuntime(id, {
            id,
            status: 'error',
            error: msg.message,
            activePorts: []
          })
          settle(() => reject(new Error(msg.message)))
        } else if (msg.type === 'exited') {
          this.appendLog(id, `Machine exited (code=${msg.code}${msg.kind ? `, kind=${msg.kind}` : ''})`)
        }
      })

      worker.once('exit', (code: number) => {
        if (this.workers.get(id) === worker) {
          this.workers.delete(id)
        }
        const rt = this.getRuntime(id)
        if (rt.status !== 'error') {
          this.setRuntime(id, { id, status: 'stopped', activePorts: [] })
        }
        settle(() => {
          if (code === 0) resolve()
          else reject(new Error(`VM worker exited unexpectedly with code ${code}`))
        })
      })
    })

    worker.postMessage({
      type: 'start',
      config,
      wispUrl: this.wispProxy.getVmWispUrl(id),
      diskPath,
      distroCacheDir,
      distroRegistryUrl: this.store.getSettings().distroRegistryUrl
    })

    await startedPromise
  }

  async stopVm(id: string): Promise<void> {
    const worker = this.workers.get(id)
    if (!worker) {
      this.setRuntime(id, { id, status: 'stopped', activePorts: [] })
      return
    }

    this.setRuntime(id, { ...this.getRuntime(id), status: 'stopping' })

    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        worker.kill()
        resolve()
      }, 3500)

      worker.once('exit', () => {
        clearTimeout(timer)
        resolve()
      })

      worker.postMessage({ type: 'stop' })
    })

    this.workers.delete(id)
    this.setRuntime(id, { id, status: 'stopped', activePorts: [] })
  }

  async restartVm(id: string): Promise<void> {
    await this.stopVm(id)
    await this.startVm(id)
  }

  async stopAll(): Promise<void> {
    const runningIds = Array.from(this.workers.keys())
    await Promise.all(runningIds.map((id) => this.stopVm(id)))
  }

  attachTerminal(id: string): string {
    return this.getBuffer(id).getContents()
  }

  writeTerminal(id: string, data: string): void {
    this.workers.get(id)?.postMessage({ type: 'write', data })
  }

  resizeTerminal(id: string, cols: number, rows: number): void {
    this.workers.get(id)?.postMessage({ type: 'resize', cols, rows })
  }

  setDisplaySubscribed(id: string, active: boolean): void {
    this.workers.get(id)?.postMessage({ type: 'display-subscribe', active })
  }

  resizeDisplay(id: string, width: number, height: number): void {
    this.workers.get(id)?.postMessage({ type: 'display-resize', width, height })
  }

  sendDisplayInput(id: string, event: DisplayInputEvent): void {
    this.workers.get(id)?.postMessage({ type: 'display-input', event })
  }

  getLogs(id: string): VmLogEvent[] {
    return [...(this.logs.get(id) ?? [])]
  }

  clearLogs(id: string): void {
    this.logs.set(id, [])
  }
}
