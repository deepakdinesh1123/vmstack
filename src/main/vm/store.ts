import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'fs'
import { randomUUID } from 'crypto'
import { join } from 'path'
import type { AppSettings, CreateVmInput, UpdateVmInput, VmConfig } from '../../shared/types'

interface StoreSchema {
  version: 1
  settings: AppSettings
  vms: VmConfig[]
}

export const DEFAULT_DISTRO_REGISTRY_URL =
  'https://github.com/deepakdinesh1123/vmstack/releases/download/distros-latest/distros.json'

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'system',
  wispPort: 0,
  wispAllowPrivateIps: false,
  wispAllowLoopbackIps: false,
  wispHostnameBlacklist: [],
  distroRegistryUrl: process.env.VMSTACK_DISTRO_REGISTRY_URL ?? DEFAULT_DISTRO_REGISTRY_URL,
  defaultMemoryMiB: 1024,
  defaultCpus: 2,
  keepRunningInTray: true
}

export class VmStore {
  private readonly filePath: string
  private data: StoreSchema

  constructor(userDataDir: string) {
    mkdirSync(userDataDir, { recursive: true })
    this.filePath = join(userDataDir, 'store.json')
    this.data = this.load()
  }

  private load(): StoreSchema {
    if (!existsSync(this.filePath)) {
      return {
        version: 1,
        settings: { ...DEFAULT_SETTINGS },
        vms: []
      }
    }

    try {
      const raw = readFileSync(this.filePath, 'utf8')
      const parsed = JSON.parse(raw) as Partial<StoreSchema>
      return {
        version: 1,
        settings: { ...DEFAULT_SETTINGS, ...(parsed.settings ?? {}) },
        vms: Array.isArray(parsed.vms)
          ? parsed.vms.map((v) => ({
              ...v,
              guiEnabled: v.guiEnabled ?? v.distro !== 'base'
            }))
          : []
      }
    } catch {
      return {
        version: 1,
        settings: { ...DEFAULT_SETTINGS },
        vms: []
      }
    }
  }

  private save(): void {
    const tmpPath = `${this.filePath}.tmp`
    writeFileSync(tmpPath, JSON.stringify(this.data, null, 2), 'utf8')
    renameSync(tmpPath, this.filePath)
  }

  listVms(): VmConfig[] {
    return this.data.vms.map((v) => structuredClone(v))
  }

  getVm(id: string): VmConfig | undefined {
    const found = this.data.vms.find((v) => v.id === id)
    return found ? structuredClone(found) : undefined
  }

  private validateName(name: string, excludeId?: string): string {
    const trimmed = name.trim()
    if (!trimmed) {
      throw new Error('VM name cannot be empty')
    }
    const conflict = this.data.vms.find(
      (v) => v.name.toLowerCase() === trimmed.toLowerCase() && v.id !== excludeId
    )
    if (conflict) {
      throw new Error(`A machine named "${trimmed}" already exists`)
    }
    return trimmed
  }

  private validateResources(
    memoryMiB: number,
    cpus: number,
    portForwards?: Array<{ hostPort: number; guestPort: number }>
  ): void {
    if (!Number.isInteger(memoryMiB) || memoryMiB < 128 || memoryMiB > 32768) {
      throw new Error('memoryMiB must be an integer between 128 and 32768')
    }
    if (!Number.isInteger(cpus) || cpus < 1 || cpus > 16) {
      throw new Error('cpus must be an integer between 1 and 16')
    }
    for (const rule of portForwards ?? []) {
      if (!Number.isInteger(rule.hostPort) || rule.hostPort < 1024 || rule.hostPort > 65535) {
        throw new Error('hostPort must be an integer between 1024 and 65535')
      }
      if (!Number.isInteger(rule.guestPort) || rule.guestPort < 1 || rule.guestPort > 65535) {
        throw new Error('guestPort must be an integer between 1 and 65535')
      }
    }
  }

  createVm(input: CreateVmInput): VmConfig {
    const name = this.validateName(input.name)
    const memoryMiB = input.memoryMiB ?? this.data.settings.defaultMemoryMiB
    const cpus = input.cpus ?? this.data.settings.defaultCpus
    this.validateResources(memoryMiB, cpus, input.portForwards)

    const vm: VmConfig = {
      id: randomUUID(),
      name,
      distro: input.distro,
      customDistroPath: input.customDistroPath,
      memoryMiB,
      cpus,
      mounts: (input.mounts ?? []).map((m) => ({ ...m, id: randomUUID() })),
      portForwards: (input.portForwards ?? []).map((p) => ({ ...p, id: randomUUID() })),
      networkEnabled: input.networkEnabled ?? true,
      guiEnabled: input.guiEnabled ?? input.distro !== 'base',
      autoStart: input.autoStart ?? false,
      createdAt: new Date().toISOString()
    }

    this.data.vms.push(vm)
    this.save()
    return structuredClone(vm)
  }

  updateVm(id: string, patch: UpdateVmInput): VmConfig {
    const idx = this.data.vms.findIndex((v) => v.id === id)
    if (idx === -1) {
      throw new Error(`VM "${id}" not found`)
    }

    const existing = this.data.vms[idx]
    const nextName = patch.name !== undefined ? this.validateName(patch.name, id) : existing.name
    const nextMem = patch.memoryMiB ?? existing.memoryMiB
    const nextCpus = patch.cpus ?? existing.cpus
    this.validateResources(nextMem, nextCpus, patch.portForwards ?? existing.portForwards)

    const updated: VmConfig = {
      ...existing,
      ...patch,
      name: nextName,
      memoryMiB: nextMem,
      cpus: nextCpus
    }

    this.data.vms[idx] = updated
    this.save()
    return structuredClone(updated)
  }

  cloneVm(sourceId: string, newName: string): VmConfig {
    const source = this.getVm(sourceId)
    if (!source) {
      throw new Error(`VM "${sourceId}" not found`)
    }
    return this.createVm({
      name: newName,
      distro: source.distro,
      customDistroPath: source.customDistroPath,
      memoryMiB: source.memoryMiB,
      cpus: source.cpus,
      mounts: source.mounts.map(({ hostPath, guestPath, readOnly }) => ({
        hostPath,
        guestPath,
        readOnly
      })),
      portForwards: source.portForwards.map(({ hostPort, guestPort, protocol }) => ({
        hostPort,
        guestPort,
        protocol
      })),
      networkEnabled: source.networkEnabled,
      guiEnabled: source.guiEnabled,
      autoStart: false
    })
  }

  deleteVm(id: string): void {
    const next = this.data.vms.filter((v) => v.id !== id)
    if (next.length === this.data.vms.length) {
      throw new Error(`VM "${id}" not found`)
    }
    this.data.vms = next
    this.save()
  }

  getSettings(): AppSettings {
    return structuredClone(this.data.settings)
  }

  updateSettings(patch: Partial<AppSettings>): AppSettings {
    this.data.settings = {
      ...this.data.settings,
      ...patch
    }
    this.save()
    return this.getSettings()
  }
}
