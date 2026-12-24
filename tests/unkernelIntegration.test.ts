import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, describe, expect, it } from 'vitest'
import { createKernel, nodeFs, wispBackend } from 'unkernel/node'
import { EmbeddedWispProxy } from '../src/main/wisp/proxyServer'

describe('Unkernel + EmbeddedWispProxy integration', () => {
  let proxy: EmbeddedWispProxy | null = null
  let tempDir: string | null = null

  afterEach(async () => {
    if (proxy) {
      await proxy.stop()
      proxy = null
    }
    if (tempDir) {
      rmSync(tempDir, { recursive: true, force: true })
      tempDir = null
    }
  })

  it('boots a real Wasm Linux kernel connected to EmbeddedWispProxy and mounts a host folder at /mnt/host', async () => {
    tempDir = mkdtempSync(join(tmpdir(), 'vmstack-mount-test-'))
    writeFileSync(join(tempDir, 'hello.txt'), 'HELLO_FROM_HOST_9P', 'utf8')

    proxy = new EmbeddedWispProxy()
    await proxy.start({ port: 0 })

    const wispUrl = proxy.getVmWispUrl('integration-vm')
    const vm = await createKernel({
      memoryMiB: 256,
      cpus: 1,
      net: wispBackend(wispUrl),
      mounts: {
        '/mnt/host': { fs: nodeFs(tempDir), readOnly: false }
      }
    })

    // exec() waits for kwtty and mounts to complete automatically
    const res = await vm.exec('sh', ['-c', 'uname -a && cat /mnt/host/hello.txt'])
    expect(res.exitCode).toBe(0)
    expect(res.stdout).toContain('Linux')
    expect(res.stdout).toContain('HELLO_FROM_HOST_9P')

    // Also verify live dynamic mounting on an already-running VM (Mounts tab behavior)
    writeFileSync(join(tempDir, 'live.txt'), 'LIVE_MOUNT_OK', 'utf8')
    const liveMount = await vm.mount('/mnt/shared', nodeFs(tempDir), { readOnly: false })
    expect(liveMount.mounted).toBe(true)

    const liveRes = await vm.exec('sh', ['-c', 'ls /mnt && cat /mnt/shared/live.txt'])
    expect(liveRes.exitCode).toBe(0)
    expect(liveRes.stdout).toContain('shared')
    expect(liveRes.stdout).toContain('LIVE_MOUNT_OK')

    await liveMount.unmount()
    await vm.stop()
  })
})
