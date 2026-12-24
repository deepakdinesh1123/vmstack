import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'fs'
import { join } from 'path'
import type { DistroInfo, RemoteDistroEntry } from '../../shared/types'
import { fetchRemoteManifest, resolveDistroImage } from './distroRegistry'

const BUILTIN_CATALOG: Array<Pick<DistroInfo, 'id' | 'name' | 'description' | 'badge' | 'source'>> = [
  {
    id: 'alpine',
    name: 'Alpine Linux',
    description: 'Lightweight musl + BusyBox distribution with apk package manager',
    badge: 'A',
    source: 'unkernel'
  },
  {
    id: 'debian',
    name: 'Debian',
    description: 'Full Debian aarch64 userland with apt package manager and glibc',
    badge: 'D',
    source: 'unkernel'
  },
  {
    id: 'base',
    name: 'Base (BusyBox)',
    description: 'Built-in zero-download initramfs shell bundled with Unkernel',
    badge: 'L',
    source: 'bundled'
  }
]

export class DistroManager {
  readonly cacheDir: string
  private readonly getRegistryUrl: () => string
  private readonly activeDownloads = new Map<string, number>()
  private cachedManifest: RemoteDistroEntry[] = []

  constructor(userDataDir: string, getRegistryUrl: () => string = () => '') {
    this.cacheDir = join(userDataDir, 'distros')
    this.getRegistryUrl = getRegistryUrl
    mkdirSync(this.cacheDir, { recursive: true })
  }

  private findCachedFile(distroId: string): { path: string; sizeBytes: number } | undefined {
    if (!existsSync(this.cacheDir)) return undefined

    const walk = (dir: string): { path: string; sizeBytes: number } | undefined => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name)
        if (entry.isDirectory()) {
          const nested = walk(full)
          if (nested) return nested
        } else if (
          entry.name.startsWith(`${distroId}.`) &&
          (entry.name.endsWith('.erofs') || entry.name.endsWith('.ext4'))
        ) {
          const st = statSync(full)
          return { path: full, sizeBytes: st.size }
        }
      }
      return undefined
    }

    return walk(this.cacheDir)
  }

  async listDistros(): Promise<DistroInfo[]> {
    const registryUrl = this.getRegistryUrl().trim()
    if (registryUrl) {
      try {
        const manifest = await fetchRemoteManifest(registryUrl)
        this.cachedManifest = manifest.distros
      } catch {
        // Offline or unreachable: keep previously fetched manifest entries if any
      }
    }

    const result: DistroInfo[] = []
    const seen = new Set<string>()

    // 1. Native Unkernel & bundled distros
    for (const item of BUILTIN_CATALOG) {
      seen.add(item.id)
      if (item.id === 'base') {
        result.push({ ...item, cached: true, sizeBytes: 0 })
        continue
      }
      const found = this.findCachedFile(item.id)
      const progress = this.activeDownloads.get(item.id)
      result.push({
        ...item,
        cached: Boolean(found),
        sizeBytes: found?.sizeBytes,
        cachePath: found?.path,
        downloading: progress !== undefined,
        downloadProgress: progress
      })
    }

    // 2. Dynamically published distros from GitHub Release distros.json (terminal images for alpha)
    for (const entry of this.cachedManifest) {
      if (entry.variant === 'desktop' || entry.id.endsWith('-desktop')) continue
      if (seen.has(entry.id)) continue
      seen.add(entry.id)
      const found = this.findCachedFile(entry.id)
      const progress = this.activeDownloads.get(entry.id)
      result.push({
        id: entry.id,
        baseDistro: entry.baseDistro,
        variant: entry.variant ?? (entry.id.endsWith('-desktop') ? 'desktop' : 'terminal'),
        name: entry.name,
        description: entry.description,
        badge: entry.badge,
        source: 'registry',
        url: entry.url,
        sha256: entry.sha256,
        cached: Boolean(found),
        sizeBytes: found?.sizeBytes ?? entry.size,
        cachePath: found?.path,
        downloading: progress !== undefined,
        downloadProgress: progress
      })
    }

    // 3. Any locally dropped .erofs files in cacheDir not in manifest
    if (existsSync(this.cacheDir)) {
      for (const file of readdirSync(this.cacheDir, { withFileTypes: true })) {
        if (!file.isFile() || !file.name.endsWith('.erofs')) continue
        const id = file.name.slice(0, -'.erofs'.length)
        if (seen.has(id)) continue
        seen.add(id)
        const full = join(this.cacheDir, file.name)
        const st = statSync(full)
        result.push({
          id,
          name: id.charAt(0).toUpperCase() + id.slice(1),
          description: 'Locally cached EROFS image',
          badge: id.slice(0, 2).toUpperCase(),
          source: 'registry',
          cached: true,
          sizeBytes: st.size,
          cachePath: full
        })
      }
    }

    return result
  }

  async downloadDistro(
    distroId: string,
    onProgress?: (info: { distro: string; percent: number; stage: string }) => void
  ): Promise<string | undefined> {
    if (distroId === 'base') return undefined

    this.activeDownloads.set(distroId, 0)
    try {
      return await resolveDistroImage({
        distroId,
        cacheDir: this.cacheDir,
        registryUrl: this.getRegistryUrl(),
        onProgress: (p) => {
          this.activeDownloads.set(distroId, p.percent)
          onProgress?.(p)
        }
      })
    } finally {
      this.activeDownloads.delete(distroId)
    }
  }

  deleteCachedDistro(distroId: string): void {
    if (distroId === 'base') return
    const found = this.findCachedFile(distroId)
    if (found && existsSync(found.path)) {
      rmSync(found.path, { force: true })
    }
  }
}
