// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AppSettings, VmView, WispTelemetrySnapshot } from '../src/shared/types'
import { App } from '../src/renderer/App'

// Mock xterm.js in jsdom (canvas/DOM measurements aren't implemented in jsdom)
vi.mock('@xterm/xterm', () => {
  class FakeTerminal {
    cols = 80
    rows = 24
    loadAddon() {}
    open() {}
    write() {}
    onData() {
      return { dispose() {} }
    }
    dispose() {}
  }
  return { Terminal: FakeTerminal }
})

vi.mock('@xterm/addon-fit', () => {
  class FakeFitAddon {
    fit() {}
  }
  return { FitAddon: FakeFitAddon }
})

const mockVms: VmView[] = [
  {
    id: 'vm-1',
    name: 'alpine-dev',
    distro: 'alpine',
    memoryMiB: 1024,
    cpus: 2,
    mounts: [],
    portForwards: [],
    networkEnabled: true,
    guiEnabled: true,
    autoStart: false,
    createdAt: '2026-12-23T00:00:00.000Z',
    runtime: { id: 'vm-1', status: 'running', activePorts: [] }
  },
  {
    id: 'vm-2',
    name: 'debian-lab',
    distro: 'debian',
    memoryMiB: 2048,
    cpus: 2,
    mounts: [],
    portForwards: [],
    networkEnabled: true,
    guiEnabled: false,
    autoStart: false,
    createdAt: '2026-12-23T00:00:00.000Z',
    runtime: { id: 'vm-2', status: 'stopped', activePorts: [] }
  }
]

const mockWisp: WispTelemetrySnapshot = {
  running: true,
  host: '127.0.0.1',
  port: 51234,
  totalActiveSockets: 1,
  totalBytesRx: 2048,
  totalBytesTx: 4096,
  allowPrivateIps: false,
  allowLoopbackIps: false,
  hostnameBlacklist: [],
  perVm: {
    'vm-1': {
      vmId: 'vm-1',
      connected: true,
      activeSockets: 1,
      bytesRx: 2048,
      bytesTx: 4096
    }
  }
}

const mockSettings: AppSettings = {
  theme: 'dark',
  wispPort: 0,
  wispAllowPrivateIps: false,
  wispAllowLoopbackIps: false,
  wispHostnameBlacklist: [],
  distroRegistryUrl: '',
  defaultMemoryMiB: 1024,
  defaultCpus: 2,
  keepRunningInTray: true
}

describe('VMStack OrbStack-style UI', () => {
  beforeEach(() => {
    class FakeResizeObserver {
      observe() {}
      disconnect() {}
    }
    globalThis.ResizeObserver = FakeResizeObserver as unknown as typeof ResizeObserver

    window.vmstack = {
      listVms: vi.fn().mockResolvedValue(mockVms),
      createVm: vi.fn().mockResolvedValue(mockVms[0]),
      updateVm: vi.fn().mockResolvedValue(mockVms[0]),
      deleteVm: vi.fn().mockResolvedValue(undefined),
      startVm: vi.fn().mockResolvedValue(undefined),
      stopVm: vi.fn().mockResolvedValue(undefined),
      restartVm: vi.fn().mockResolvedValue(undefined),
      cloneVm: vi.fn().mockResolvedValue(mockVms[0]),
      resetVmDisk: vi.fn().mockResolvedValue(undefined),
      attachTerminal: vi.fn().mockResolvedValue('alpine-dev:~# '),
      writeTerminal: vi.fn(),
      resizeTerminal: vi.fn(),
      subscribeDisplay: vi.fn(),
      resizeDisplay: vi.fn(),
      sendDisplayInput: vi.fn(),
      onDisplayFrame: vi.fn().mockReturnValue(() => {}),
      onDisplayInactive: vi.fn().mockReturnValue(() => {}),
      getLogs: vi.fn().mockResolvedValue([]),
      clearLogs: vi.fn().mockResolvedValue(undefined),
      onVmStateChanged: vi.fn().mockReturnValue(() => {}),
      onTerminalData: vi.fn().mockReturnValue(() => {}),
      onVmLog: vi.fn().mockReturnValue(() => {}),
      getWispStatus: vi.fn().mockResolvedValue(mockWisp),
      setVmNetworkEnabled: vi.fn().mockResolvedValue(mockVms[0]),
      onWispTelemetry: vi.fn().mockReturnValue(() => {}),
      listDistros: vi.fn().mockResolvedValue([]),
      downloadDistro: vi.fn().mockResolvedValue([]),
      deleteDistro: vi.fn().mockResolvedValue([]),
      onDistroProgress: vi.fn().mockReturnValue(() => {}),
      getSettings: vi.fn().mockResolvedValue(mockSettings),
      updateSettings: vi.fn().mockResolvedValue(mockSettings),
      selectFolder: vi.fn().mockResolvedValue(null),
      revealPath: vi.fn().mockResolvedValue(undefined),
      openExternal: vi.fn().mockResolvedValue(undefined),
      onSelectVm: vi.fn().mockReturnValue(() => {}),
      platform: 'darwin'
    }
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('renders the 3-pane OrbStack layout with machines and Wisp status pill', async () => {
    render(<App />)

    await waitFor(() => {
      expect(screen.getAllByText('alpine-dev').length).toBeGreaterThan(0)
    })
    expect(screen.getByText('debian-lab')).toBeInTheDocument()
    expect(screen.getByText(':51234')).toBeInTheDocument()
  })

  it('filters machines in the list pane and navigates to Embedded Wisp Proxy view', async () => {
    render(<App />)

    await waitFor(() => {
      expect(screen.getByText('debian-lab')).toBeInTheDocument()
    })

    const filterInput = screen.getByPlaceholderText('Filter machines...')
    fireEvent.change(filterInput, { target: { value: 'debian' } })
    expect(screen.getByText('debian-lab')).toBeInTheDocument()

    // Navigate to Network (Wisp Proxy) view
    fireEvent.click(screen.getByText('Network'))
    expect(screen.getByText('Embedded Wisp Proxy')).toBeInTheDocument()
    expect(screen.getByText('ws://127.0.0.1:51234/wisp/')).toBeInTheDocument()
  })

  it('switches to the Display tab and subscribes to framebuffer updates', async () => {
    render(<App />)

    await waitFor(() => {
      expect(screen.getByText('Display')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('Display'))
    expect(window.vmstack.subscribeDisplay).toHaveBeenCalledWith('vm-1', true)
    expect(screen.getByLabelText('alpine-dev graphical display')).toBeInTheDocument()
  })

  it('auto-fills Linux mount path from selected host folder in Mounts tab', async () => {
    vi.mocked(window.vmstack.selectFolder).mockResolvedValue('/Users/deepak/Projects/MyApp')
    render(<App />)

    await waitFor(() => {
      expect(screen.getByText('Mounts')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('Mounts'))
    fireEvent.click(screen.getByText('Browse'))

    await waitFor(() => {
      expect(screen.getByDisplayValue('/mnt/myapp')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('Mount Folder'))
    await waitFor(() => {
      expect(window.vmstack.updateVm).toHaveBeenCalledWith(
        'vm-1',
        expect.objectContaining({
          mounts: expect.arrayContaining([
            expect.objectContaining({
              hostPath: '/Users/deepak/Projects/MyApp',
              guestPath: '/mnt/myapp',
              readOnly: false
            })
          ])
        })
      )
    })
  })
})
