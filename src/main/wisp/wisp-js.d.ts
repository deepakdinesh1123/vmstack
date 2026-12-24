declare module '@mercuryworkshop/wisp-js/server' {
  import type { IncomingMessage } from 'http'
  import type { Duplex } from 'stream'

  export const server: {
    routeRequest: (
      request: IncomingMessage,
      socket: Duplex,
      head: Buffer,
      connOptions?: Record<string, unknown>
    ) => void
    options: {
      hostname_blacklist: RegExp[] | null
      hostname_whitelist: RegExp[] | null
      port_blacklist: number[] | null
      port_whitelist: number[] | null
      allow_direct_ip: boolean
      allow_private_ips: boolean
      allow_loopback_ips: boolean
      allow_udp_streams: boolean
      allow_tcp_streams: boolean
      wisp_version: number
      [key: string]: unknown
    }
  }
}
