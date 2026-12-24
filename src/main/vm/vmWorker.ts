import { existsSync, mkdirSync } from 'fs'
import { dirname } from 'path'
import {
  createKernel,
  domButtonToLinux,
  domCodeToLinux,
  nodeFs,
  wispBackend,
  type KernelInstance
} from 'unkernel/node'
import type {
  DisplayInputEvent,
  MainToWorkerMessage,
  VmConfig,
  WorkerToMainMessage
} from '../../shared/types'
import { resolveDistroImage } from './distroRegistry'
import { WorkerPortForwarder } from './portForwarder'

interface ParentPortLike {
  postMessage: (msg: WorkerToMainMessage) => void
  on: (event: 'message', listener: (ev: { data: MainToWorkerMessage }) => void) => void
}

const parentPort = (process as unknown as { parentPort?: ParentPortLike }).parentPort

function send(msg: WorkerToMainMessage): void {
  parentPort?.postMessage(msg)
}

let kernel: KernelInstance | null = null
const portForwarder = new WorkerPortForwarder()
const decoder = new TextDecoder()
let displayTimer: NodeJS.Timeout | null = null
let displayWasActive = false
let frameReuseBuf: Uint8ClampedArray | undefined

function stopDisplayLoop(): void {
  if (displayTimer) {
    clearInterval(displayTimer)
    displayTimer = null
  }
  displayWasActive = false
  frameReuseBuf = undefined
}

function startDisplayLoop(): void {
  if (displayTimer) return
  displayTimer = setInterval(() => {
    if (!kernel) return
    const frame = kernel.frame(frameReuseBuf)
    if (frame) {
      frameReuseBuf = frame.data
      displayWasActive = true
      send({
        type: 'display-frame',
        width: frame.width,
        height: frame.height,
        data: new Uint8Array(frame.data.buffer, frame.data.byteOffset, frame.data.byteLength)
      })
    } else if (displayWasActive) {
      displayWasActive = false
      send({ type: 'display-inactive' })
    }
  }, 33)
}

function handleDisplayInput(ev: DisplayInputEvent): void {
  const evdev = kernel?.evdev
  if (!evdev) return

  if (ev.kind === 'key') {
    const linuxCode = domCodeToLinux(ev.code)
    if (linuxCode !== undefined) {
      evdev.key(linuxCode, ev.down)
    }
  } else if (ev.kind === 'move') {
    if (evdev.tabletOpen) {
      evdev.moveTo(ev.x, ev.y)
    } else if (evdev.mouseOpen) {
      evdev.move(ev.dx, ev.dy)
    }
  } else if (ev.kind === 'button') {
    const btn = domButtonToLinux(ev.button)
    if (btn !== undefined) {
      if (evdev.tabletOpen) {
        evdev.tabletButton(btn, ev.down)
      } else {
        evdev.button(btn, ev.down)
      }
    }
  } else if (ev.kind === 'wheel') {
    if (evdev.tabletOpen) {
      evdev.tabletWheel(ev.clicks)
    } else {
      evdev.wheel(ev.clicks)
    }
  } else if (ev.kind === 'releaseAll') {
    evdev.releaseAll()
  }
}

async function startVm(
  config: VmConfig,
  wispUrl: string,
  diskPath: string,
  distroCacheDir: string,
  distroRegistryUrl: string
): Promise<void> {
  if (typeof (WebAssembly as unknown as { Suspending?: unknown }).Suspending !== 'function') {
    throw new Error('WebAssembly JSPI (WebAssembly.Suspending) is not available in this runtime')
  }

  send({ type: 'log', line: `Booting "${config.name}" (${config.distro}, ${config.memoryMiB} MiB, ${config.cpus} vCPU)...` })

  const distroPath = await resolveDistroImage({
    distroId: config.distro,
    customDistroPath: config.customDistroPath,
    cacheDir: distroCacheDir,
    registryUrl: distroRegistryUrl,
    onProgress: (p) => {
      send({ type: 'log', line: `[${p.distro}] ${p.stage}: ${p.percent}%` })
    }
  })

  mkdirSync(dirname(diskPath), { recursive: true })
  const disks = existsSync(diskPath) ? [{ kind: 'file' as const, path: diskPath }] : undefined

  const net = config.networkEnabled
    ? wispBackend(wispUrl, {
        log: (msg) => send({ type: 'log', line: `[wisp] ${msg}` })
      })
    : undefined

  kernel = await createKernel({
    distro: distroPath,
    memoryMiB: config.memoryMiB,
    cpus: Math.max(1, config.cpus),
    disks,
    net,
    vsock: true,
    display: { width: 1024, height: 640, dpi: 96 }
  })

  kernel.onOutput((bytes) => {
    const text = decoder.decode(bytes, { stream: true })
    if (text.length > 0) {
      send({ type: 'output', data: text })
    }
  })

  // Mount configured host folders
  for (const mount of config.mounts) {
    if (!existsSync(mount.hostPath)) {
      send({ type: 'log', line: `[mount] Skipping missing host path: ${mount.hostPath}` })
      continue
    }
    try {
      await kernel.mount(mount.guestPath, nodeFs(mount.hostPath), { readOnly: mount.readOnly })
      send({
        type: 'log',
        line: `[mount] Mounted ${mount.hostPath} -> ${mount.guestPath}${mount.readOnly ? ' (ro)' : ''}`
      })
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      send({ type: 'log', line: `[mount] Failed ${mount.hostPath} -> ${mount.guestPath}: ${message}` })
    }
  }

  const activePorts = await portForwarder.start(kernel, config.portForwards, (line) =>
    send({ type: 'log', line })
  )

  send({ type: 'started', activePorts })

  void kernel.exited.then(async (res) => {
    stopDisplayLoop()
    await portForwarder.stopAll()
    send({ type: 'exited', code: res.code, kind: res.kind })
    process.exit(0)
  })
}

async function stopVm(): Promise<void> {
  stopDisplayLoop()
  await portForwarder.stopAll()
  if (kernel) {
    const vm = kernel
    kernel = null
    try {
      await vm.sync({ timeout: 2000 })
    } catch {
      // ignore sync timeout on forced stop
    }
    await vm.stop()
  }
  process.exit(0)
}

if (parentPort) {
  parentPort.on('message', (event) => {
    const msg = event.data
    if (msg.type === 'start') {
      void startVm(
        msg.config,
        msg.wispUrl,
        msg.diskPath,
        msg.distroCacheDir,
        msg.distroRegistryUrl
      ).catch((err) => {
        const message = err instanceof Error ? err.message : String(err)
        send({ type: 'error', message })
        process.exit(1)
      })
    } else if (msg.type === 'write') {
      kernel?.write(msg.data)
    } else if (msg.type === 'resize') {
      kernel?.resize(msg.cols, msg.rows)
    } else if (msg.type === 'display-subscribe') {
      if (msg.active) startDisplayLoop()
      else stopDisplayLoop()
    } else if (msg.type === 'display-resize') {
      kernel?.updateDisplaySize({ width: msg.width, height: msg.height, dpi: 96 })
    } else if (msg.type === 'display-input') {
      handleDisplayInput(msg.event)
    } else if (msg.type === 'stop') {
      void stopVm()
    }
  })

  send({ type: 'ready' })
}
