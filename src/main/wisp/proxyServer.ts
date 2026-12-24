import { createServer, type IncomingMessage, type Server } from 'http'
import { randomUUID, timingSafeEqual } from 'crypto'
import type { Duplex } from 'stream'
import { server as wisp } from '@mercuryworkshop/wisp-js/server'
import type { WispConnectionInfo, WispTelemetrySnapshot } from '../../shared/types'
import { WispTelemetry } from './telemetry'

export interface WispProxyStartOptions {
  port?: number
  allowPrivateIps?: boolean
  allowLoopbackIps?: boolean
  hostnameBlacklist?: string[]
}

function safeTokenEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a)
  const bufB = Buffer.from(b)
  if (bufA.length !== bufB.length) return false
  return timingSafeEqual(bufA, bufB)
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export class EmbeddedWispProxy {
  private httpServer: Server | null = null
  private readonly host = '127.0.0.1'
  private port = 0
  private readonly token: string
  private running = false
  private readonly telemetry = new WispTelemetry()
  private readonly offlineVms = new Set<string>()

  private allowPrivateIps = false
  private allowLoopbackIps = false
  private hostnameBlacklist: string[] = []

  constructor(token?: string) {
    this.token = token ?? randomUUID()
  }

  onTelemetryChange(listener: (snapshot: WispTelemetrySnapshot) => void): () => void {
    return this.telemetry.onChange(() => listener(this.getTelemetry()))
  }

  applyOptions(opts: Pick<WispProxyStartOptions, 'allowPrivateIps' | 'allowLoopbackIps' | 'hostnameBlacklist'>): void {
    if (opts.allowPrivateIps !== undefined) {
      this.allowPrivateIps = opts.allowPrivateIps
    }
    if (opts.allowLoopbackIps !== undefined) {
      this.allowLoopbackIps = opts.allowLoopbackIps
    }
    if (opts.hostnameBlacklist !== undefined) {
      this.hostnameBlacklist = [...opts.hostnameBlacklist]
    }

    wisp.options.allow_private_ips = this.allowPrivateIps
    wisp.options.allow_loopback_ips = this.allowLoopbackIps
    wisp.options.hostname_blacklist =
      this.hostnameBlacklist.length > 0
        ? this.hostnameBlacklist.map((h) => new RegExp(`^${escapeRegExp(h)}$`, 'i'))
        : null
  }

  async start(opts: WispProxyStartOptions = {}): Promise<WispConnectionInfo> {
    if (this.running && this.httpServer) {
      return this.getConnectionInfo()
    }

    this.applyOptions({
      allowPrivateIps: opts.allowPrivateIps ?? false,
      allowLoopbackIps: opts.allowLoopbackIps ?? false,
      hostnameBlacklist: opts.hostnameBlacklist ?? []
    })

    const requestedPort = opts.port ?? 0

    this.httpServer = createServer((_req, res) => {
      res.writeHead(426, { 'Content-Type': 'text/plain' })
      res.end('Upgrade Required: Wisp WebSocket endpoint')
    })

    this.httpServer.on('upgrade', (req, socket, head) => {
      this.handleUpgrade(req, socket, head)
    })

    await new Promise<void>((resolve, reject) => {
      const server = this.httpServer!
      server.once('error', reject)
      server.listen(requestedPort, this.host, () => {
        server.off('error', reject)
        const addr = server.address()
        if (addr && typeof addr === 'object') {
          this.port = addr.port
        }
        this.running = true
        resolve()
      })
    })

    return this.getConnectionInfo()
  }

  async stop(): Promise<void> {
    this.telemetry.disconnectAll()
    if (!this.httpServer) {
      this.running = false
      return
    }
    const server = this.httpServer
    this.httpServer = null
    this.running = false
    await new Promise<void>((resolve) => {
      server.close(() => resolve())
    })
  }

  setVmNetworkEnabled(vmId: string, enabled: boolean): void {
    if (enabled) {
      this.offlineVms.delete(vmId)
    } else {
      this.offlineVms.add(vmId)
      this.telemetry.disconnectVm(vmId)
    }
  }

  isVmNetworkEnabled(vmId: string): boolean {
    return !this.offlineVms.has(vmId)
  }

  getConnectionInfo(): WispConnectionInfo {
    return {
      running: this.running,
      host: this.host,
      port: this.port,
      baseUrl: `ws://${this.host}:${this.port}`,
      token: this.token
    }
  }

  getVmWispUrl(vmId: string): string {
    return `ws://${this.host}:${this.port}/wisp/${encodeURIComponent(vmId)}/?token=${encodeURIComponent(this.token)}`
  }

  getTelemetry(): WispTelemetrySnapshot {
    const snap = this.telemetry.getSnapshot()
    return {
      running: this.running,
      host: this.host,
      port: this.port,
      totalActiveSockets: snap.totalActiveSockets,
      totalBytesRx: snap.totalBytesRx,
      totalBytesTx: snap.totalBytesTx,
      allowPrivateIps: this.allowPrivateIps,
      allowLoopbackIps: this.allowLoopbackIps,
      hostnameBlacklist: [...this.hostnameBlacklist],
      perVm: snap.perVm
    }
  }

  private rejectUpgrade(socket: Duplex, statusCode: number, reason: string): void {
    socket.write(`HTTP/1.1 ${statusCode} ${reason}\r\nConnection: close\r\n\r\n`)
    socket.destroy()
  }

  private handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): void {
    const rawUrl = req.url ?? '/'
    let parsed: URL
    try {
      parsed = new URL(rawUrl, `http://${this.host}:${this.port}`)
    } catch {
      this.rejectUpgrade(socket, 400, 'Bad Request')
      return
    }

    if (!parsed.pathname.startsWith('/wisp')) {
      this.rejectUpgrade(socket, 404, 'Not Found')
      return
    }

    const headerToken = req.headers['x-vmstack-token']
    const providedToken =
      parsed.searchParams.get('token') ??
      (typeof headerToken === 'string' ? headerToken : undefined)

    if (!providedToken || !safeTokenEqual(providedToken, this.token)) {
      this.rejectUpgrade(socket, 401, 'Unauthorized')
      return
    }

    // Extract optional vmId from /wisp/<vmId>/
    const segments = parsed.pathname.split('/').filter(Boolean)
    const vmId = segments.length >= 2 ? decodeURIComponent(segments[1]) : 'default'

    if (this.offlineVms.has(vmId)) {
      this.rejectUpgrade(socket, 403, 'Forbidden')
      return
    }

    // Track socket-level telemetry before handing off to wisp-js
    this.telemetry.trackSocket(vmId, socket)

    // IMPORTANT: @mercuryworkshop/wisp-js/server requires req.url to end with "/"
    // to open a Wisp ServerConnection instead of a WSProxyConnection.
    req.url = '/wisp/'
    wisp.routeRequest(req, socket, head)
  }
}
