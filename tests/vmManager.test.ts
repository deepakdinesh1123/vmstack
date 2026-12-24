import { EventEmitter } from 'events'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { MainToWorkerMessage, WorkerToMainMessage } from '../src/shared/types'
import { EmbeddedWispProxy } from '../src/main/wisp/proxyServer'
import { VmStore } from '../src/main/vm/store'
import { VmManager, type WorkerHandle } from '../src/main/vm/vmManager'

class FakeWorker extends EventEmitter implements WorkerHandle {
  pid = 4242
  sentMessages: MainToWorkerMessage[] = []
  killed = false

  postMessage(msg: MainToWorkerMessage): void {
    this.sentMessages.push(msg)
    if (msg.type === 'start') {
      queueMicrotask(() => {
        this.emit('message', { type: 'started', activePorts: [8080] } satisfies WorkerToMainMessage)
        this.emit('message', { type: 'output', data: 'booted# ' } satisfies WorkerToMainMessage)
      })
    } else if (msg.type === 'write') {
      queueMicrotask(() => {
        this.emit('message', { type: 'output', data: `echo:${msg.data}` } satisfies WorkerToMainMessage)
      })
    } else if (msg.type === 'stop') {
      queueMicrotask(() => {
        this.emit('message', { type: 'exited', code: 0, kind: 'halt' } satisfies WorkerToMainMessage)
        this.emit('exit', 0)
      })
    }
  }

  kill(): boolean {
    this.killed = true
    this.emit('exit', 0)
    return true
  }
}

describe('VmManager', () => {
  let tempDir: string
  let proxy: EmbeddedWispProxy
  let store: VmStore
  let workers: FakeWorker[]
  let manager: VmManager

  beforeEach(async () => {
    tempDir = mkdtempSync(join(tmpdir(), 'vmstack-mgr-test-'))
    proxy = new EmbeddedWispProxy()
    await proxy.start({ port: 0 })
    store = new VmStore(tempDir)
    workers = []
    manager = new VmManager({
      userDataDir: tempDir,
      store,
      wispProxy: proxy,
      spawnWorker: () => {
        const w = new FakeWorker()
        workers.push(w)
        return w
      }
    })
  })

  afterEach(async () => {
    await manager.stopAll()
    await proxy.stop()
    rmSync(tempDir, { recursive: true, force: true })
  })

  it('starts a VM, streams terminal output, replays ring buffer on attach, and stops cleanly', async () => {
    const vm = manager.createVm({ name: 'test-vm', distro: 'base' })
    const outputs: string[] = []
    manager.onTerminalData((ev) => {
      if (ev.vmId === vm.id) outputs.push(ev.data)
    })

    await manager.startVm(vm.id)

    const runningView = manager.listVms().find((v) => v.id === vm.id)!
    expect(runningView.runtime.status).toBe('running')
    expect(runningView.runtime.activePorts).toEqual([8080])

    manager.writeTerminal(vm.id, 'ls\n')
    await new Promise((r) => setTimeout(r, 20))

    expect(outputs.join('')).toContain('booted# ')
    expect(outputs.join('')).toContain('echo:ls\n')

    // Re-attaching replays buffered scrollback
    const replay = manager.attachTerminal(vm.id)
    expect(replay).toContain('booted# ')
    expect(replay).toContain('echo:ls\n')

    await manager.stopVm(vm.id)
    const stoppedView = manager.listVms().find((v) => v.id === vm.id)!
    expect(stoppedView.runtime.status).toBe('stopped')
  })

  it('syncs VM networkEnabled toggle with EmbeddedWispProxy', () => {
    const vm = manager.createVm({ name: 'net-vm', distro: 'base', networkEnabled: true })
    expect(proxy.isVmNetworkEnabled(vm.id)).toBe(true)

    manager.setVmNetworkEnabled(vm.id, false)
    expect(proxy.isVmNetworkEnabled(vm.id)).toBe(false)
    expect(store.getVm(vm.id)?.networkEnabled).toBe(false)
  })

  it('deletes VM storage directory when deleting a VM', async () => {
    const vm = manager.createVm({ name: 'del-vm', distro: 'base' })
    const vmDir = join(tempDir, 'vms', vm.id)
    mkdirSync(vmDir, { recursive: true })
    writeFileSync(join(vmDir, 'data.ext4'), 'dummy')
    expect(existsSync(vmDir)).toBe(true)

    await manager.deleteVm(vm.id)
    expect(existsSync(vmDir)).toBe(false)
    expect(manager.listVms()).toHaveLength(0)
  })
})
