import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { assertSafeHttpUrl, assertValidDistroId, resolveDistroImage } from '../src/main/vm/distroRegistry'
import { VmStore } from '../src/main/vm/store'

describe('Security & Input Validation', () => {
  let tempDir: string

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'vmstack-sec-test-'))
  })

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true })
  })

  it('rejects path traversal and malformed distro IDs', async () => {
    expect(() => assertValidDistroId('../etc/passwd')).toThrow(/Invalid distro ID/)
    expect(() => assertValidDistroId('arch/evil')).toThrow(/Invalid distro ID/)
    expect(() => assertValidDistroId('UPPERCASE')).toThrow(/Invalid distro ID/)
    expect(() => assertValidDistroId('arch-linux')).not.toThrow()

    await expect(
      resolveDistroImage({ distroId: '../../etc/passwd', cacheDir: tempDir })
    ).rejects.toThrow(/Invalid distro ID/)
  })

  it('blocks insecure URL schemes and allows HTTPS or loopback HTTP only', () => {
    expect(() => assertSafeHttpUrl('file:///etc/passwd')).toThrow(/Blocked/)
    expect(() => assertSafeHttpUrl('javascript:alert(1)')).toThrow(/Blocked/)
    expect(() => assertSafeHttpUrl('http://evil.example.com/distro.erofs')).toThrow(/Blocked/)
    expect(() => assertSafeHttpUrl('https://github.com/org/repo/releases/download/v1/distros.json')).not.toThrow()
    expect(() => assertSafeHttpUrl('http://127.0.0.1:8080/distros.json')).not.toThrow()
  })

  it('enforces safe bounds on VM memory, CPUs, and port forwards in VmStore', () => {
    const store = new VmStore(tempDir)
    expect(() => store.createVm({ name: 'tiny', distro: 'base', memoryMiB: 16 })).toThrow(/memoryMiB/)
    expect(() => store.createVm({ name: 'huge', distro: 'base', memoryMiB: 999999 })).toThrow(/memoryMiB/)
    expect(() => store.createVm({ name: 'zero-cpu', distro: 'base', cpus: 0 })).toThrow(/cpus/)
    expect(() =>
      store.createVm({
        name: 'priv-port',
        distro: 'base',
        portForwards: [{ hostPort: 80, guestPort: 80, protocol: 'tcp' }]
      })
    ).toThrow(/hostPort/)
  })
})
