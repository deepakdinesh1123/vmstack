import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { VmStore } from '../src/main/vm/store'

describe('VmStore', () => {
  let tempDir: string

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'vmstack-store-test-'))
  })

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true })
  })

  it('initializes with default settings and empty VM list', () => {
    const store = new VmStore(tempDir)
    expect(store.listVms()).toEqual([])
    const settings = store.getSettings()
    expect(settings.theme).toBe('system')
    expect(settings.wispPort).toBe(0)
    expect(settings.defaultMemoryMiB).toBe(1024)
    expect(settings.keepRunningInTray).toBe(true)
  })

  it('creates, persists, reloads, updates, clones, and deletes VMs', () => {
    const store = new VmStore(tempDir)
    const created = store.createVm({
      name: 'alpine-dev',
      distro: 'alpine',
      memoryMiB: 1024,
      cpus: 2,
      mounts: [{ hostPath: '/tmp', guestPath: '/mnt/tmp', readOnly: false }],
      portForwards: [{ hostPort: 8080, guestPort: 80, protocol: 'tcp' }]
    })

    expect(created.id).toBeTruthy()
    expect(created.name).toBe('alpine-dev')
    expect(created.mounts).toHaveLength(1)
    expect(created.mounts[0].id).toBeTruthy()
    expect(created.portForwards).toHaveLength(1)
    expect(created.networkEnabled).toBe(true)
    expect(created.guiEnabled).toBe(true)

    const cliOnly = store.createVm({ name: 'alpine-cli', distro: 'alpine', guiEnabled: false })
    expect(cliOnly.guiEnabled).toBe(false)
    store.deleteVm(cliOnly.id)

    // Reload from disk in a fresh VmStore instance
    const reloaded = new VmStore(tempDir)
    expect(reloaded.listVms()).toHaveLength(1)
    expect(reloaded.getVm(created.id)?.name).toBe('alpine-dev')

    // Update
    const updated = reloaded.updateVm(created.id, { memoryMiB: 2048, networkEnabled: false })
    expect(updated.memoryMiB).toBe(2048)
    expect(updated.networkEnabled).toBe(false)

    // Clone
    const cloned = reloaded.cloneVm(created.id, 'alpine-dev-2')
    expect(cloned.id).not.toBe(created.id)
    expect(cloned.name).toBe('alpine-dev-2')
    expect(cloned.memoryMiB).toBe(2048)
    expect(reloaded.listVms()).toHaveLength(2)

    // Delete
    reloaded.deleteVm(created.id)
    expect(reloaded.listVms()).toHaveLength(1)
    expect(reloaded.getVm(created.id)).toBeUndefined()
  })

  it('rejects duplicate VM names and invalid empty names', () => {
    const store = new VmStore(tempDir)
    store.createVm({ name: 'dev-box', distro: 'base' })

    expect(() => store.createVm({ name: 'dev-box', distro: 'base' })).toThrow(/already exists/i)
    expect(() => store.createVm({ name: '   ', distro: 'base' })).toThrow(/name/i)
  })

  it('persists updated settings across reloads', () => {
    const store = new VmStore(tempDir)
    store.updateSettings({ theme: 'dark', wispAllowPrivateIps: true, defaultMemoryMiB: 2048 })

    const reloaded = new VmStore(tempDir)
    expect(reloaded.getSettings().theme).toBe('dark')
    expect(reloaded.getSettings().wispAllowPrivateIps).toBe(true)
    expect(reloaded.getSettings().defaultMemoryMiB).toBe(2048)
  })
})
