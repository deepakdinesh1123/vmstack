import { createHash } from 'crypto'
import { createServer, type Server } from 'http'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DistroManager } from '../src/main/vm/distroManager'
import {
  downloadVerifiedErofs,
  fetchRemoteManifest
} from '../src/main/vm/distroRegistry'

function sha256Hex(buf: Buffer): string {
  return createHash('sha256').update(buf).digest('hex')
}

describe('Pre-built Distro Registry & DistroManager', () => {
  let tempDir: string
  let server: Server | null = null
  let baseUrl = ''

  const archBytes = Buffer.from('FAKE_EROFS_ARCH_IMAGE_BYTES_1234567890')
  const nixBytes = Buffer.from('FAKE_EROFS_NIXOS_IMAGE_BYTES_ABCDEF')
  const archSha = sha256Hex(archBytes)
  const nixSha = sha256Hex(nixBytes)
  let flakyAttempt = 0

  beforeEach(async () => {
    tempDir = mkdtempSync(join(tmpdir(), 'vmstack-registry-test-'))

    server = createServer((req, res) => {
      if (req.url === '/distros.json') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(
          JSON.stringify({
            version: 1,
            updatedAt: '2026-12-24T00:00:00Z',
            distros: [
              {
                id: 'arch',
                name: 'Arch Linux',
                description: 'Rolling-release Arch Linux (aarch64)',
                badge: 'Ar',
                file: 'arch.erofs',
                url: `${baseUrl}/arch.erofs`,
                sha256: archSha,
                size: archBytes.length
              },
              {
                id: 'nixos',
                name: 'NixOS',
                description: 'Declarative NixOS (aarch64)',
                badge: 'Nx',
                file: 'nixos.erofs',
                url: `${baseUrl}/nixos.erofs`,
                sha256: nixSha,
                size: nixBytes.length
              }
            ]
          })
        )
        return
      }
      if (req.url === '/arch.erofs') {
        res.writeHead(200, { 'Content-Length': String(archBytes.length) })
        res.end(archBytes)
        return
      }
      if (req.url === '/nixos.erofs') {
        res.writeHead(200, { 'Content-Length': String(nixBytes.length) })
        res.end(nixBytes)
        return
      }
      if (req.url === '/corrupt.erofs') {
        const bad = Buffer.from('CORRUPTED_BYTES')
        res.writeHead(200, { 'Content-Length': String(bad.length) })
        res.end(bad)
        return
      }
      if (req.url === '/flaky.erofs') {
        flakyAttempt += 1
        const range = req.headers.range
        if (flakyAttempt === 1 && !range) {
          // Send first half then abruptly destroy socket to simulate CDN termination
          const half = Math.floor(archBytes.length / 2)
          res.writeHead(200, { 'Content-Length': String(archBytes.length) })
          res.write(archBytes.subarray(0, half))
          setTimeout(() => res.socket?.destroy(), 10)
          return
        }
        if (range && range.startsWith('bytes=')) {
          const start = Number(range.replace('bytes=', '').split('-')[0])
          const rest = archBytes.subarray(start)
          res.writeHead(206, {
            'Content-Length': String(rest.length),
            'Content-Range': `bytes ${start}-${archBytes.length - 1}/${archBytes.length}`
          })
          res.end(rest)
          return
        }
        res.writeHead(200, { 'Content-Length': String(archBytes.length) })
        res.end(archBytes)
        return
      }
      res.writeHead(404)
      res.end('Not Found')
    })

    const port = await new Promise<number>((resolve) => {
      server!.listen(0, '127.0.0.1', () => {
        const addr = server!.address()
        resolve(typeof addr === 'object' && addr ? addr.port : 0)
      })
    })
    baseUrl = `http://127.0.0.1:${port}`
  })

  afterEach(async () => {
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()))
      server = null
    }
    rmSync(tempDir, { recursive: true, force: true })
  })

  it('fetches and parses remote distros.json manifest', async () => {
    const manifest = await fetchRemoteManifest(`${baseUrl}/distros.json`)
    expect(manifest.version).toBe(1)
    expect(manifest.distros.map((d) => d.id)).toEqual(['arch', 'nixos'])
  })

  it('downloads pre-built .erofs image, verifies SHA-256, and reports progress', async () => {
    const dest = join(tempDir, 'arch.erofs')
    const progress: number[] = []

    await downloadVerifiedErofs(`${baseUrl}/arch.erofs`, dest, archSha, (pct) => progress.push(pct))

    expect(existsSync(dest)).toBe(true)
    expect(readFileSync(dest).equals(archBytes)).toBe(true)
    expect(progress[progress.length - 1]).toBe(100)
  })

  it('rejects and removes corrupted downloads when SHA-256 does not match', async () => {
    const dest = join(tempDir, 'corrupt.erofs')
    await expect(
      downloadVerifiedErofs(`${baseUrl}/corrupt.erofs`, dest, archSha)
    ).rejects.toThrow(/checksum|sha256/i)
    expect(existsSync(dest)).toBe(false)
  })

  it('automatically resumes via HTTP Range when a download stream terminates mid-transfer', async () => {
    flakyAttempt = 0
    const dest = join(tempDir, 'flaky.erofs')
    const progress: number[] = []

    await downloadVerifiedErofs(`${baseUrl}/flaky.erofs`, dest, archSha, (pct) => progress.push(pct))

    expect(flakyAttempt).toBe(2)
    expect(existsSync(dest)).toBe(true)
    expect(readFileSync(dest).equals(archBytes)).toBe(true)
    // Progress should be deduplicated (no consecutive duplicate percentages)
    for (let i = 1; i < progress.length; i++) {
      expect(progress[i]).not.toBe(progress[i - 1])
    }
    expect(progress[progress.length - 1]).toBe(100)
  })

  it('dynamically discovers newly published distros (like nixos) from distros.json and downloads them cleanly', async () => {
    const dm = new DistroManager(tempDir, () => `${baseUrl}/distros.json`)
    const list = await dm.listDistros()

    // Built-in unkernel distros + remote distros from distros.json (including dynamically added nixos!)
    expect(list.some((d) => d.id === 'alpine')).toBe(true)
    expect(list.some((d) => d.id === 'debian')).toBe(true)
    expect(list.some((d) => d.id === 'base')).toBe(true)
    expect(list.some((d) => d.id === 'arch')).toBe(true)
    expect(list.some((d) => d.id === 'nixos')).toBe(true)

    const nixPath = await dm.downloadDistro('nixos')
    expect(nixPath).toBe(join(dm.cacheDir, 'nixos.erofs'))
    expect(existsSync(nixPath!)).toBe(true)

    const afterList = await dm.listDistros()
    const nixEntry = afterList.find((d) => d.id === 'nixos')
    expect(nixEntry?.cached).toBe(true)
    expect(nixEntry?.sizeBytes).toBe(nixBytes.length)

    dm.deleteCachedDistro('nixos')
    const afterDelete = await dm.listDistros()
    expect(afterDelete.find((d) => d.id === 'nixos')?.cached).toBe(false)
  })
})
