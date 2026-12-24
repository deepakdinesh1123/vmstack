import type { Duplex } from 'stream'
import type { WispVmStats } from '../../shared/types'

interface TrackedSocket {
  vmId: string
  socket: Duplex
}

export class WispTelemetry {
  private readonly perVm = new Map<string, WispVmStats>()
  private readonly socketsByVm = new Map<string, Set<Duplex>>()
  private readonly tracked = new Set<TrackedSocket>()
  private readonly listeners = new Set<() => void>()

  onChange(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener()
    }
  }

  private ensureVm(vmId: string): WispVmStats {
    let stats = this.perVm.get(vmId)
    if (!stats) {
      stats = {
        vmId,
        connected: false,
        activeSockets: 0,
        bytesRx: 0,
        bytesTx: 0
      }
      this.perVm.set(vmId, stats)
    }
    return stats
  }

  trackSocket(vmId: string, socket: Duplex): void {
    const stats = this.ensureVm(vmId)
    let set = this.socketsByVm.get(vmId)
    if (!set) {
      set = new Set()
      this.socketsByVm.set(vmId, set)
    }
    set.add(socket)

    const entry: TrackedSocket = { vmId, socket }
    this.tracked.add(entry)

    stats.activeSockets = set.size
    stats.connected = set.size > 0
    stats.lastActivityAt = new Date().toISOString()

    // Track incoming bytes (client -> proxy)
    socket.on('data', (chunk: Buffer | string) => {
      const len = typeof chunk === 'string' ? Buffer.byteLength(chunk) : chunk.length
      stats.bytesRx += len
      stats.lastActivityAt = new Date().toISOString()
      this.emit()
    })

    // Wrap write to track outgoing bytes (proxy -> client)
    const origWrite = socket.write.bind(socket)
    socket.write = ((chunk: unknown, ...rest: unknown[]) => {
      if (typeof chunk === 'string') {
        stats.bytesTx += Buffer.byteLength(chunk)
        stats.lastActivityAt = new Date().toISOString()
      } else if (Buffer.isBuffer(chunk) || chunk instanceof Uint8Array) {
        stats.bytesTx += chunk.byteLength
        stats.lastActivityAt = new Date().toISOString()
      }
      return (origWrite as (...args: unknown[]) => boolean)(chunk, ...rest)
    }) as Duplex['write']

    const cleanup = () => {
      if (!this.tracked.has(entry)) return
      this.tracked.delete(entry)
      const vmSet = this.socketsByVm.get(vmId)
      if (vmSet) {
        vmSet.delete(socket)
        stats.activeSockets = vmSet.size
        stats.connected = vmSet.size > 0
      }
      this.emit()
    }

    socket.once('close', cleanup)
    socket.once('error', cleanup)
    this.emit()
  }

  disconnectVm(vmId: string): void {
    const set = this.socketsByVm.get(vmId)
    if (!set) return
    for (const sock of Array.from(set)) {
      sock.destroy()
    }
  }

  disconnectAll(): void {
    for (const entry of Array.from(this.tracked)) {
      entry.socket.destroy()
    }
    this.tracked.clear()
    this.socketsByVm.clear()
    for (const stats of this.perVm.values()) {
      stats.activeSockets = 0
      stats.connected = false
    }
    this.emit()
  }

  getSnapshot(): {
    totalActiveSockets: number
    totalBytesRx: number
    totalBytesTx: number
    perVm: Record<string, WispVmStats>
  } {
    let totalActiveSockets = 0
    let totalBytesRx = 0
    let totalBytesTx = 0
    const perVm: Record<string, WispVmStats> = {}

    for (const [vmId, stats] of this.perVm.entries()) {
      totalActiveSockets += stats.activeSockets
      totalBytesRx += stats.bytesRx
      totalBytesTx += stats.bytesTx
      perVm[vmId] = { ...stats }
    }

    return { totalActiveSockets, totalBytesRx, totalBytesTx, perVm }
  }
}
