import { EventEmitter } from 'events'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createKernel } from 'unkernel/node'
import type { DisplayFrameEvent, MainToWorkerMessage, WorkerToMainMessage } from '../src/shared/types'
import { EmbeddedWispProxy } from '../src/main/wisp/proxyServer'
import { VmStore } from '../src/main/vm/store'
import { VmManager, type WorkerHandle } from '../src/main/vm/vmManager'

class FakeDisplayWorker extends EventEmitter implements WorkerHandle {
  pid = 5151
  sentMessages: MainToWorkerMessage[] = []

  postMessage(msg: MainToWorkerMessage): void {
    this.sentMessages.push(msg)
    if (msg.type === 'start') {
      queueMicrotask(() => {
        this.emit('message', { type: 'started', activePorts: [] } satisfies WorkerToMainMessage)
      })
    } else if (msg.type === 'display-subscribe' && msg.active) {
      queueMicrotask(() => {
        const pixels = new Uint8Array(2 * 2 * 4).fill(255)
        this.emit('message', {
          type: 'display-frame',
          width: 2,
          height: 2,
          data: pixels
        } satisfies WorkerToMainMessage)
      })
    } else if (msg.type === 'stop') {
      queueMicrotask(() => {
        this.emit('exit', 0)
      })
    }
  }

  kill(): boolean {
    this.emit('exit', 0)
    return true
  }
}

describe('VmManager Display & Input', () => {
  let tempDir: string
  let proxy: EmbeddedWispProxy
  let store: VmStore
  let workers: FakeDisplayWorker[]
  let manager: VmManager

  beforeEach(async () => {
    tempDir = mkdtempSync(join(tmpdir(), 'vmstack-disp-test-'))
    proxy = new EmbeddedWispProxy()
    await proxy.start({ port: 0 })
    store = new VmStore(tempDir)
    workers = []
    manager = new VmManager({
      userDataDir: tempDir,
      store,
      wispProxy: proxy,
      spawnWorker: () => {
        const w = new FakeDisplayWorker()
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

  it('forwards display subscribe, resize, evdev input, and RGBA frames between worker and listeners', async () => {
    const vm = manager.createVm({ name: 'gui-vm', distro: 'base' })
    await manager.startVm(vm.id)

    const frames: DisplayFrameEvent[] = []
    manager.onDisplayFrame((ev) => frames.push(ev))

    manager.setDisplaySubscribed(vm.id, true)
    manager.resizeDisplay(vm.id, 1024, 640)
    manager.sendDisplayInput(vm.id, { kind: 'key', code: 'KeyA', down: true })
    manager.sendDisplayInput(vm.id, { kind: 'move', x: 0.5, y: 0.5, dx: 2, dy: -1 })

    await new Promise((r) => setTimeout(r, 20))

    expect(frames).toHaveLength(1)
    expect(frames[0].width).toBe(2)
    expect(frames[0].height).toBe(2)
    expect(frames[0].data).toBeInstanceOf(Uint8Array)

    const worker = workers[0]
    expect(worker.sentMessages).toContainEqual({ type: 'display-subscribe', active: true })
    expect(worker.sentMessages).toContainEqual({ type: 'display-resize', width: 1024, height: 640 })
    expect(worker.sentMessages).toContainEqual({
      type: 'display-input',
      event: { kind: 'key', code: 'KeyA', down: true }
    })
  })
})

describe('Unkernel real framebuffer display integration', () => {
  it('exposes /dev/fb0 and evdev when display option is enabled', async () => {
    const vm = await createKernel({
      memoryMiB: 256,
      cpus: 1,
      display: { width: 320, height: 240, dpi: 96 }
    })

    expect(vm.display).toBeDefined()
    expect(vm.evdev).toBeDefined()
    // When no program has /dev/fb0 open, frame() returns null (zero overhead)
    expect(vm.frame()).toBeNull()

    await vm.stop()
  })
})
