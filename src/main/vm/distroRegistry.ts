import { createHash } from 'crypto'
import {
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  renameSync,
  rmSync,
  statSync
} from 'fs'
import { join } from 'path'
import { fetchDistro } from 'unkernel/node'
import type { RemoteDistroEntry, RemoteDistroManifest } from '../../shared/types'

const DISTRO_ID_RE = /^[a-z0-9][a-z0-9-]{0,31}$/

export function assertValidDistroId(id: string): void {
  if (!DISTRO_ID_RE.test(id)) {
    throw new Error(`Invalid distro ID "${id}": must match ${DISTRO_ID_RE.source}`)
  }
}

export function assertSafeHttpUrl(rawUrl: string): URL {
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    throw new Error(`Invalid URL: "${rawUrl}"`)
  }

  if (parsed.protocol === 'https:') {
    return parsed
  }

  if (
    parsed.protocol === 'http:' &&
    (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost' || parsed.hostname === '::1')
  ) {
    return parsed
  }

  throw new Error(`Blocked insecure or unsupported URL scheme: "${rawUrl}" (HTTPS required)`)
}

export async function fetchRemoteManifest(registryUrl: string): Promise<RemoteDistroManifest> {
  assertSafeHttpUrl(registryUrl)
  const res = await fetch(registryUrl, { redirect: 'follow' })
  if (!res.ok) {
    throw new Error(`Failed to fetch distro manifest (${res.status}) from ${registryUrl}`)
  }
  const parsed = (await res.json()) as Partial<RemoteDistroManifest>
  if (!parsed || !Array.isArray(parsed.distros)) {
    throw new Error(`Invalid distros.json manifest format at ${registryUrl}`)
  }

  const safeDistros: RemoteDistroEntry[] = []
  for (const entry of parsed.distros) {
    if (!entry || typeof entry.id !== 'string' || typeof entry.url !== 'string') continue
    if (!DISTRO_ID_RE.test(entry.id)) continue
    try {
      assertSafeHttpUrl(entry.url)
    } catch {
      continue
    }
    safeDistros.push(entry)
  }

  return {
    version: parsed.version ?? 1,
    updatedAt: parsed.updatedAt,
    distros: safeDistros
  }
}

async function computeFileSha256(filePath: string): Promise<string> {
  return await new Promise<string>((resolve, reject) => {
    const hash = createHash('sha256')
    const stream = createReadStream(filePath)
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('end', () => resolve(hash.digest('hex').toLowerCase()))
    stream.on('error', reject)
  })
}

export async function downloadVerifiedErofs(
  url: string,
  destPath: string,
  expectedSha256?: string,
  onProgress?: (percent: number) => void,
  maxRetries = 5
): Promise<string> {
  assertSafeHttpUrl(url)
  const tmpPath = `${destPath}.tmp`
  let lastPercent = -1
  let lastError: unknown

  const emitProgress = (pct: number) => {
    const clamped = Math.min(100, Math.max(0, pct))
    if (clamped !== lastPercent) {
      lastPercent = clamped
      onProgress?.(clamped)
    }
  }

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    const existingBytes = existsSync(tmpPath) ? statSync(tmpPath).size : 0
    const headers: Record<string, string> = {}
    if (existingBytes > 0) {
      headers.Range = `bytes=${existingBytes}-`
    }

    try {
      const res = await fetch(url, { redirect: 'follow', headers })

      // 416 means our tmp file is already at or past EOF
      if (res.status !== 416) {
        if (!res.ok || !res.body) {
          throw new Error(`Failed to download image (${res.status}) from ${url}`)
        }

        const isResume = res.status === 206 && existingBytes > 0
        const startOffset = isResume ? existingBytes : 0
        const contentLength = Number(res.headers.get('content-length') ?? 0)
        const total = contentLength > 0 ? startOffset + contentLength : 0
        let loaded = startOffset

        const out = createWriteStream(tmpPath, { flags: isResume ? 'a' : 'w' })
        const reader = res.body.getReader()

        try {
          while (true) {
            const { done, value } = await reader.read()
            if (done) break
            if (value) {
              const buf = Buffer.from(value)
              loaded += buf.byteLength
              if (!out.write(buf)) {
                await new Promise<void>((resolve) => out.once('drain', resolve))
              }
              if (total > 0) {
                emitProgress(Math.round((loaded / total) * 100))
              }
            }
          }

          await new Promise<void>((resolve, reject) => {
            out.end(() => resolve())
            out.once('error', reject)
          })
        } catch (streamErr) {
          out.destroy()
          throw streamErr
        }
      }

      if (expectedSha256) {
        const actual = await computeFileSha256(tmpPath)
        if (actual !== expectedSha256.toLowerCase()) {
          rmSync(tmpPath, { force: true })
          throw new Error(
            `SHA256 checksum mismatch for ${url} (expected ${expectedSha256}, got ${actual})`
          )
        }
      }

      renameSync(tmpPath, destPath)
      emitProgress(100)
      return destPath
    } catch (err) {
      lastError = err
      const isChecksumError = err instanceof Error && /checksum|sha256/i.test(err.message)
      if (isChecksumError || attempt === maxRetries) {
        rmSync(tmpPath, { force: true })
        throw err
      }
      // Exponential backoff before resuming via HTTP Range
      await new Promise((r) => setTimeout(r, Math.min(4000, 500 * attempt)))
    }
  }

  throw lastError instanceof Error ? lastError : new Error(String(lastError))
}

async function fileMatchesSha256(filePath: string, expectedSha256?: string): Promise<boolean> {
  if (!existsSync(filePath)) return false
  if (!expectedSha256) return true
  const actual = await computeFileSha256(filePath)
  return actual === expectedSha256.toLowerCase()
}

export interface ResolveDistroOptions {
  distroId: string
  customDistroPath?: string
  cacheDir: string
  registryUrl?: string
  onProgress?: (info: { distro: string; percent: number; stage: string }) => void
}

export async function resolveDistroImage(opts: ResolveDistroOptions): Promise<string | undefined> {
  const { distroId, customDistroPath, cacheDir, registryUrl, onProgress } = opts

  if (distroId === 'base') {
    return undefined
  }
  if (distroId === 'custom') {
    return customDistroPath
  }

  assertValidDistroId(distroId)
  mkdirSync(cacheDir, { recursive: true })

  // Native Unkernel pre-built distros
  if (distroId === 'alpine' || distroId === 'debian') {
    return await fetchDistro(distroId, {
      cacheDir,
      onProgress: (p) => {
        const percent =
          p.total && p.total > 0 && p.loaded !== undefined
            ? Math.min(100, Math.round((p.loaded / p.total) * 100))
            : p.stage === 'done'
              ? 100
              : 0
        onProgress?.({ distro: distroId, percent, stage: p.stage })
      }
    })
  }

  // Pre-built EROFS image from the VMStack Distro Registry (GitHub Releases distros.json)
  const localPath = join(cacheDir, `${distroId}.erofs`)

  let entry: RemoteDistroEntry | undefined
  if (registryUrl && registryUrl.trim().length > 0) {
    try {
      const manifest = await fetchRemoteManifest(registryUrl.trim())
      entry = manifest.distros.find((d) => d.id === distroId)
    } catch (err) {
      if (existsSync(localPath)) {
        return localPath
      }
      throw err
    }
  }

  if (existsSync(localPath) && (await fileMatchesSha256(localPath, entry?.sha256))) {
    onProgress?.({ distro: distroId, percent: 100, stage: 'done' })
    return localPath
  }

  if (!entry) {
    throw new Error(
      `Distro "${distroId}" is not cached locally and was not found in the configured Distro Registry. ` +
        `Run the "Build & Publish Distro Images" GitHub workflow and verify the Distro Registry URL in Settings.`
    )
  }

  onProgress?.({ distro: distroId, percent: 0, stage: 'download' })
  return await downloadVerifiedErofs(entry.url, localPath, entry.sha256, (percent) => {
    onProgress?.({ distro: distroId, percent, stage: 'download' })
  })
}
