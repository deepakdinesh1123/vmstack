import { afterEach, describe, expect, it } from 'vitest'
import { createKernel, wispBackend } from 'unkernel'
import { EmbeddedWispProxy } from '../src/main/wisp/proxyServer'

describe('Unkernel + EmbeddedWispProxy integration', () => {
  let proxy: EmbeddedWispProxy | null = null

  afterEach(async () => {
    if (proxy) {
      await proxy.stop()
      proxy = null
    }
  })

  it('boots a real Wasm Linux kernel connected to EmbeddedWispProxy and executes a shell command', async () => {
    proxy = new EmbeddedWispProxy()
    await proxy.start({ port: 0 })

    const wispUrl = proxy.getVmWispUrl('integration-vm')
    const vm = await createKernel({
      memoryMiB: 256,
      cpus: 1,
      net: wispBackend(wispUrl)
    })

    const decoder = new TextDecoder()
    let output = ''
    const marker = '__VMSTACK_OK__'

    const gotMarker = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Timed out waiting for marker. Output:\n${output}`)), 12000)
      vm.onOutput((bytes) => {
        output += decoder.decode(bytes, { stream: true })
        if (output.includes(marker)) {
          clearTimeout(timer)
          resolve()
        }
      })
    })

    // Wait briefly for init shell prompt then run uname
    await new Promise((r) => setTimeout(r, 800))
    vm.write(`uname -a && echo ${marker}\n`)

    await gotMarker
    expect(output).toContain('Linux')
    expect(output).toContain(marker)

    await vm.stop()
  })
})
