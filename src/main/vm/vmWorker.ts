import { existsSync, mkdirSync } from 'fs'
import { dirname } from 'path'
import {
  createKernel,
  nodeFs,
  wispBackend,
  type KernelInstance,
  type MountsOption
} from 'unkernel/node'
import type {
  MainToWorkerMessage,
  VmConfig,
  VmMount,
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

  send({
    type: 'log',
    line: `Booting "${config.name}" (${config.distro}, ${config.memoryMiB} MiB, ${config.cpus} vCPU)...`
  })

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

  // Build MountsOption so unkernel serves 9p over vsock and mounts automatically once kwtty answers
  const mounts: MountsOption = {}
  for (const mount of config.mounts) {
    if (!existsSync(mount.hostPath)) {
      send({ type: 'log', line: `[mount] Skipping missing host path: ${mount.hostPath}` })
      continue
    }
    mounts[mount.guestPath] = { fs: nodeFs(mount.hostPath), readOnly: mount.readOnly }
    send({
      type: 'log',
      line: `[mount] Configured ${mount.hostPath} -> ${mount.guestPath}${mount.readOnly ? ' (ro)' : ''}`
    })
  }

  kernel = await createKernel({
    distro: distroPath,
    memoryMiB: config.memoryMiB,
    cpus: Math.max(1, config.cpus),
    disks,
    net,
    vsock: true,
    mounts: Object.keys(mounts).length > 0 ? mounts : undefined
  })

  kernel.onOutput((bytes) => {
    const text = decoder.decode(bytes, { stream: true })
    if (text.length > 0) {
      send({ type: 'output', data: text })
    }
  })

  const activePorts = await portForwarder.start(kernel, config.portForwards, (line) =>
    send({ type: 'log', line })
  )

  send({ type: 'started', activePorts })

  void kernel.exited.then(async (res) => {
    await portForwarder.stopAll()
    send({ type: 'exited', code: res.code, kind: res.kind })
    process.exit(0)
  })
}

async function syncMounts(mounts: VmMount[]): Promise<void> {
  if (!kernel) return
  const desiredByPath = new Map(mounts.map((m) => [m.guestPath, m]))

  for (const [guestPath, activeMount] of kernel.mounts.entries()) {
    if (!desiredByPath.has(guestPath)) {
      try {
        await activeMount.unmount({ timeout: 3000 })
        send({ type: 'log', line: `[mount] Unmounted ${guestPath}` })
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        send({ type: 'log', line: `[mount] Failed to unmount ${guestPath}: ${message}` })
      }
    }
  }

  for (const mount of mounts) {
    if (kernel.mounts.has(mount.guestPath)) continue
    if (!existsSync(mount.hostPath)) {
      send({ type: 'log', line: `[mount] Skipping missing host path: ${mount.hostPath}` })
      continue
    }
    try {
      await kernel.mount(mount.guestPath, nodeFs(mount.hostPath), { readOnly: mount.readOnly })
      send({
        type: 'log',
        line: `[mount] Live-mounted ${mount.hostPath} -> ${mount.guestPath}${mount.readOnly ? ' (ro)' : ''}`
      })
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      send({
        type: 'log',
        line: `[mount] Failed to live-mount ${mount.hostPath} -> ${mount.guestPath}: ${message}`
      })
    }
  }
}

async function stopVm(): Promise<void> {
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
    } else if (msg.type === 'mount-sync') {
      void syncMounts(msg.mounts)
    } else if (msg.type === 'stop') {
      void stopVm()
    }
  })

  send({ type: 'ready' })
}
