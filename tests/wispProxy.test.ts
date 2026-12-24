import { afterEach, describe, expect, it } from 'vitest'
import WebSocket from 'ws'
import { EmbeddedWispProxy } from '../src/main/wisp/proxyServer'

function connectWs(
  url: string,
  headers?: Record<string, string>
): Promise<{ ws?: WebSocket; firstMessage?: Promise<Buffer>; statusCode?: number; error?: Error }> {
  return new Promise((resolve) => {
    const ws = new WebSocket(url, { headers })
    const firstMessage = new Promise<Buffer>((resMsg, rejMsg) => {
      const timer = setTimeout(() => rejMsg(new Error('Timed out waiting for Wisp CONTINUE frame')), 3000)
      ws.once('message', (data) => {
        clearTimeout(timer)
        resMsg(Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer))
      })
    })
    firstMessage.catch(() => {}) // prevent unhandled rejection when upgrade fails
    ws.once('open', () => resolve({ ws, firstMessage }))
    ws.once('unexpected-response', (_req, res) => {
      resolve({ statusCode: res.statusCode })
    })
    ws.once('error', (error) => {
      resolve({ error })
    })
  })
}

describe('EmbeddedWispProxy', () => {
  let proxy: EmbeddedWispProxy | null = null

  afterEach(async () => {
    if (proxy) {
      await proxy.stop()
      proxy = null
    }
  })

  it('starts on loopback 127.0.0.1 with an ephemeral port and session token', async () => {
    proxy = new EmbeddedWispProxy()
    const info = await proxy.start({ port: 0 })

    expect(info.running).toBe(true)
    expect(info.host).toBe('127.0.0.1')
    expect(info.port).toBeGreaterThan(0)
    expect(info.token).toMatch(/^[0-9a-f-]{36}$/i)
    expect(info.baseUrl).toBe(`ws://127.0.0.1:${info.port}`)
  })

  it('rejects WebSocket upgrade requests with missing or invalid tokens', async () => {
    proxy = new EmbeddedWispProxy()
    const info = await proxy.start({ port: 0 })

    const noToken = await connectWs(`${info.baseUrl}/wisp/vm-1/`)
    expect(noToken.statusCode).toBe(401)

    const badToken = await connectWs(`${info.baseUrl}/wisp/vm-1/?token=wrong-token`)
    expect(badToken.statusCode).toBe(401)
  })

  it('accepts authenticated Wisp connections via query token and tracks per-VM telemetry', async () => {
    proxy = new EmbeddedWispProxy()
    const info = await proxy.start({ port: 0 })

    const vmUrl = proxy.getVmWispUrl('vm-alpha')
    expect(vmUrl).toContain(`/wisp/vm-alpha/?token=${info.token}`)

    const { ws, firstMessage, statusCode } = await connectWs(vmUrl)
    expect(statusCode).toBeUndefined()
    expect(ws).toBeDefined()

    // Wisp server sends a CONTINUE packet immediately after handshake
    const firstFrame = await firstMessage!
    // Wisp CONTINUE packet type is 0x03
    expect(firstFrame.length).toBeGreaterThanOrEqual(5)
    expect(firstFrame[0]).toBe(0x03)

    const telemetry = proxy.getTelemetry()
    expect(telemetry.running).toBe(true)
    expect(telemetry.totalActiveSockets).toBe(1)
    expect(telemetry.perVm['vm-alpha']?.connected).toBe(true)
    expect(telemetry.perVm['vm-alpha']?.activeSockets).toBe(1)
    expect(telemetry.perVm['vm-alpha']?.bytesTx).toBeGreaterThan(0)

    ws!.close()
    await new Promise((r) => setTimeout(r, 100))

    const afterClose = proxy.getTelemetry()
    expect(afterClose.totalActiveSockets).toBe(0)
    expect(afterClose.perVm['vm-alpha']?.connected).toBe(false)
  })

  it('accepts authentication via x-vmstack-token header as well', async () => {
    proxy = new EmbeddedWispProxy()
    const info = await proxy.start({ port: 0 })

    const { ws, statusCode } = await connectWs(`${info.baseUrl}/wisp/vm-hdr/`, {
      'x-vmstack-token': info.token
    })
    expect(statusCode).toBeUndefined()
    expect(ws).toBeDefined()
    ws!.close()
  })

  it('blocks new connections and terminates existing sockets when a VM is set offline', async () => {
    proxy = new EmbeddedWispProxy()
    const info = await proxy.start({ port: 0 })

    const { ws } = await connectWs(proxy.getVmWispUrl('vm-net'))
    expect(ws).toBeDefined()

    const closedPromise = new Promise<void>((resolve) => {
      ws!.once('close', () => resolve())
    })

    proxy.setVmNetworkEnabled('vm-net', false)
    await closedPromise

    const retry = await connectWs(`${info.baseUrl}/wisp/vm-net/?token=${info.token}`)
    expect(retry.statusCode).toBe(403)

    // Re-enabling allows connections again
    proxy.setVmNetworkEnabled('vm-net', true)
    const allowed = await connectWs(proxy.getVmWispUrl('vm-net'))
    expect(allowed.ws).toBeDefined()
    allowed.ws!.close()
  })

  it('applies Wisp security options (private/loopback IPs and hostname blacklist)', async () => {
    proxy = new EmbeddedWispProxy()
    await proxy.start({
      port: 0,
      allowPrivateIps: true,
      allowLoopbackIps: false,
      hostnameBlacklist: ['blocked.example.com']
    })

    const telemetry = proxy.getTelemetry()
    expect(telemetry.allowPrivateIps).toBe(true)
    expect(telemetry.allowLoopbackIps).toBe(false)
    expect(telemetry.hostnameBlacklist).toEqual(['blocked.example.com'])
  })
})
