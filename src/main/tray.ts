import electron, { type Tray as ElectronTray } from 'electron'
import type { VmManager } from './vm/vmManager'
import type { EmbeddedWispProxy } from './wisp/proxyServer'

const { Menu, Tray, nativeImage } = electron

// Minimal 16x16 PNG icon (simple monochrome geometric cube) for cross-platform tray
const TRAY_ICON_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAWElEQVQ4T2NkoBAwUqifYdQAhtEwYGRkZGBkZGRg+P//PwMDAwPD///MzMwMDNgA0g0g5ABM8zA1gGwDMDWALANINgBbAxhJNgBXAyj2AEYSDaDYA2QZAAAu6w4R6y4X4AAAAABJRU5ErkJggg=='

export interface TrayControllerOptions {
  vmManager: VmManager
  wispProxy: EmbeddedWispProxy
  onShowWindow: (selectVmId?: string) => void
  onQuit: () => void
}

export class TrayController {
  private tray: ElectronTray | null = null
  private readonly opts: TrayControllerOptions

  constructor(opts: TrayControllerOptions) {
    this.opts = opts
  }

  init(): void {
    const icon = nativeImage.createFromDataURL(TRAY_ICON_DATA_URL)
    if (process.platform === 'darwin') {
      icon.setTemplateImage(true)
    }
    this.tray = new Tray(icon)
    this.tray.setToolTip('VMStack')
    this.tray.on('double-click', () => this.opts.onShowWindow())
    this.updateMenu()
  }

  updateMenu(): void {
    if (!this.tray) return

    const vms = this.opts.vmManager.listVms()
    const wisp = this.opts.wispProxy.getTelemetry()
    const runningCount = vms.filter((v) => v.runtime.status === 'running').length

    const vmItems: Electron.MenuItemConstructorOptions[] =
      vms.length === 0
        ? [{ label: 'No machines yet', enabled: false }]
        : vms.map((vm) => {
            const isRunning = vm.runtime.status === 'running'
            const dot = isRunning ? '●' : '○'
            return {
              label: `${dot} ${vm.name} (${vm.distro})`,
              submenu: [
                {
                  label: 'Open Terminal',
                  click: () => this.opts.onShowWindow(vm.id)
                },
                {
                  label: isRunning ? 'Stop Machine' : 'Start Machine',
                  click: () => {
                    if (isRunning) {
                      void this.opts.vmManager.stopVm(vm.id)
                    } else {
                      void this.opts.vmManager.startVm(vm.id)
                    }
                  }
                }
              ]
            }
          })

    const template: Electron.MenuItemConstructorOptions[] = [
      { label: `VMStack (${runningCount} running)`, enabled: false },
      {
        label: wisp.running
          ? `Wisp Proxy: 127.0.0.1:${wisp.port}`
          : 'Wisp Proxy: Stopped',
        enabled: false
      },
      { type: 'separator' },
      ...vmItems,
      { type: 'separator' },
      { label: 'Open VMStack', click: () => this.opts.onShowWindow() },
      { label: 'Quit VMStack', click: () => this.opts.onQuit() }
    ]

    this.tray.setContextMenu(Menu.buildFromTemplate(template))
  }

  destroy(): void {
    this.tray?.destroy()
    this.tray = null
  }
}
