import { createServer, type Server, type Socket } from 'net'
import type { KernelInstance } from 'unkernel'
import type { VmPortForward } from '../../shared/types'

export class WorkerPortForwarder {
  private readonly servers = new Map<number, Server>()

  async start(
    vm: KernelInstance,
    forwards: VmPortForward[],
    onLog?: (line: string) => void
  ): Promise<number[]> {
    const activePorts: number[] = []

    for (const rule of forwards) {
      if (this.servers.has(rule.hostPort)) continue

      const server = createServer((clientSocket: Socket) => {
        void this.bridgeConnection(vm, rule.guestPort, clientSocket, onLog)
      })

      try {
        await new Promise<void>((resolve, reject) => {
          server.once('error', reject)
          server.listen(rule.hostPort, '127.0.0.1', () => {
            server.off('error', reject)
            resolve()
          })
        })
        this.servers.set(rule.hostPort, server)
        activePorts.push(rule.hostPort)
        onLog?.(`[port-forward] 127.0.0.1:${rule.hostPort} -> guest:${rule.guestPort}`)
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        onLog?.(`[port-forward] failed to bind 127.0.0.1:${rule.hostPort}: ${message}`)
      }
    }

    return activePorts
  }

  private async bridgeConnection(
    vm: KernelInstance,
    guestPort: number,
    clientSocket: Socket,
    onLog?: (line: string) => void
  ): Promise<void> {
    try {
      const guestSocket = await vm.connect(guestPort)
      const reader = guestSocket.readable.getReader()
      const writer = guestSocket.writable.getWriter()

      clientSocket.on('data', (chunk: Buffer) => {
        void writer.write(new Uint8Array(chunk)).catch(() => {
          clientSocket.destroy()
        })
      })

      clientSocket.on('end', () => {
        void writer.close().catch(() => {})
      })

      clientSocket.on('error', () => {
        void reader.cancel().catch(() => {})
        void writer.abort().catch(() => {})
      })

      try {
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          if (value && !clientSocket.destroyed) {
            clientSocket.write(Buffer.from(value))
          }
        }
      } finally {
        clientSocket.end()
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      onLog?.(`[port-forward] guest:${guestPort} connect error: ${message}`)
      clientSocket.destroy()
    }
  }

  async stopAll(): Promise<void> {
    const closing = Array.from(this.servers.values()).map(
      (srv) =>
        new Promise<void>((resolve) => {
          srv.close(() => resolve())
        })
    )
    this.servers.clear()
    await Promise.all(closing)
  }
}
