import electron, { type BrowserWindow } from 'electron'
import { IPC_CHANNELS } from '../shared/channels'

const { dialog, ipcMain, shell } = electron
import type {
  AppSettings,
  CreateVmInput,
  DisplayInputEvent,
  UpdateVmInput,
  VmDistro
} from '../shared/types'
import type { DistroManager } from './vm/distroManager'
import type { VmStore } from './vm/store'
import type { VmManager } from './vm/vmManager'
import type { EmbeddedWispProxy } from './wisp/proxyServer'

export interface IpcContext {
  getMainWindow: () => BrowserWindow | null
  vmManager: VmManager
  wispProxy: EmbeddedWispProxy
  distroManager: DistroManager
  store: VmStore
  onTrayUpdate: () => void
}

export function registerIpcHandlers(ctx: IpcContext): () => void {
  const sendToRenderer = (channel: string, payload: unknown) => {
    const win = ctx.getMainWindow()
    if (win && !win.isDestroyed()) {
      win.webContents.send(channel, payload)
    }
  }

  const unsubState = ctx.vmManager.onStateChanged((vms) => {
    sendToRenderer(IPC_CHANNELS.VM_STATE_CHANGED, vms)
    ctx.onTrayUpdate()
  })

  const unsubTerminal = ctx.vmManager.onTerminalData((ev) => {
    sendToRenderer(IPC_CHANNELS.TERMINAL_DATA, ev)
  })

  const unsubLogs = ctx.vmManager.onLog((ev) => {
    sendToRenderer(IPC_CHANNELS.VM_LOG_EVENT, ev)
  })

  const unsubDisplayFrame = ctx.vmManager.onDisplayFrame((ev) => {
    sendToRenderer(IPC_CHANNELS.DISPLAY_FRAME, ev)
  })

  const unsubDisplayInactive = ctx.vmManager.onDisplayInactive((vmId) => {
    sendToRenderer(IPC_CHANNELS.DISPLAY_INACTIVE, vmId)
  })

  let telemetryTimer: NodeJS.Timeout | null = null
  const unsubWisp = ctx.wispProxy.onTelemetryChange(() => {
    if (telemetryTimer) return
    telemetryTimer = setTimeout(() => {
      telemetryTimer = null
      sendToRenderer(IPC_CHANNELS.WISP_TELEMETRY, ctx.wispProxy.getTelemetry())
    }, 250)
  })

  // VM CRUD & Lifecycle
  ipcMain.handle(IPC_CHANNELS.VM_LIST, () => ctx.vmManager.listVms())
  ipcMain.handle(IPC_CHANNELS.VM_CREATE, (_e, input: CreateVmInput) => ctx.vmManager.createVm(input))
  ipcMain.handle(IPC_CHANNELS.VM_UPDATE, (_e, id: string, patch: UpdateVmInput) =>
    ctx.vmManager.updateVm(id, patch)
  )
  ipcMain.handle(IPC_CHANNELS.VM_DELETE, (_e, id: string) => ctx.vmManager.deleteVm(id))
  ipcMain.handle(IPC_CHANNELS.VM_START, (_e, id: string) => ctx.vmManager.startVm(id))
  ipcMain.handle(IPC_CHANNELS.VM_STOP, (_e, id: string) => ctx.vmManager.stopVm(id))
  ipcMain.handle(IPC_CHANNELS.VM_RESTART, (_e, id: string) => ctx.vmManager.restartVm(id))
  ipcMain.handle(IPC_CHANNELS.VM_CLONE, (_e, sourceId: string, newName: string) =>
    ctx.vmManager.cloneVm(sourceId, newName)
  )
  ipcMain.handle(IPC_CHANNELS.VM_RESET_DISK, (_e, id: string) => ctx.vmManager.resetVmDisk(id))

  // Terminal & Logs
  ipcMain.handle(IPC_CHANNELS.TERMINAL_ATTACH, (_e, id: string) => ctx.vmManager.attachTerminal(id))
  ipcMain.on(IPC_CHANNELS.TERMINAL_WRITE, (_e, id: string, data: string) => {
    ctx.vmManager.writeTerminal(id, data)
  })
  ipcMain.on(IPC_CHANNELS.TERMINAL_RESIZE, (_e, id: string, cols: number, rows: number) => {
    ctx.vmManager.resizeTerminal(id, cols, rows)
  })
  ipcMain.on(IPC_CHANNELS.DISPLAY_SUBSCRIBE, (_e, id: string, active: boolean) => {
    ctx.vmManager.setDisplaySubscribed(id, active)
  })
  ipcMain.on(IPC_CHANNELS.DISPLAY_RESIZE, (_e, id: string, width: number, height: number) => {
    ctx.vmManager.resizeDisplay(id, width, height)
  })
  ipcMain.on(IPC_CHANNELS.DISPLAY_INPUT, (_e, id: string, event: DisplayInputEvent) => {
    ctx.vmManager.sendDisplayInput(id, event)
  })
  ipcMain.handle(IPC_CHANNELS.VM_LOGS_GET, (_e, id: string) => ctx.vmManager.getLogs(id))
  ipcMain.handle(IPC_CHANNELS.VM_LOGS_CLEAR, (_e, id: string) => ctx.vmManager.clearLogs(id))

  // Wisp Proxy
  ipcMain.handle(IPC_CHANNELS.WISP_STATUS, () => ctx.wispProxy.getTelemetry())
  ipcMain.handle(IPC_CHANNELS.WISP_SET_VM_NETWORK, (_e, id: string, enabled: boolean) =>
    ctx.vmManager.setVmNetworkEnabled(id, enabled)
  )

  // Distros
  ipcMain.handle(IPC_CHANNELS.DISTRO_LIST, () => ctx.distroManager.listDistros())
  ipcMain.handle(IPC_CHANNELS.DISTRO_DOWNLOAD, async (_e, name: string) => {
    await ctx.distroManager.downloadDistro(name, (progress) => {
      sendToRenderer(IPC_CHANNELS.DISTRO_PROGRESS, progress)
    })
    return ctx.distroManager.listDistros()
  })
  ipcMain.handle(IPC_CHANNELS.DISTRO_DELETE, (_e, name: string) => {
    ctx.distroManager.deleteCachedDistro(name)
    return ctx.distroManager.listDistros()
  })

  // Settings & Dialogs
  ipcMain.handle(IPC_CHANNELS.SETTINGS_GET, () => ctx.store.getSettings())
  ipcMain.handle(IPC_CHANNELS.SETTINGS_UPDATE, (_e, patch: Partial<AppSettings>) => {
    const updated = ctx.store.updateSettings(patch)
    ctx.wispProxy.applyOptions({
      allowPrivateIps: updated.wispAllowPrivateIps,
      allowLoopbackIps: updated.wispAllowLoopbackIps,
      hostnameBlacklist: updated.wispHostnameBlacklist
    })
    sendToRenderer(IPC_CHANNELS.WISP_TELEMETRY, ctx.wispProxy.getTelemetry())
    return updated
  })

  ipcMain.handle(IPC_CHANNELS.DIALOG_SELECT_FOLDER, async () => {
    const win = ctx.getMainWindow()
    const result = win
      ? await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'] })
      : await dialog.showOpenDialog({ properties: ['openDirectory', 'createDirectory'] })
    if (result.canceled || result.filePaths.length === 0) return null
    return result.filePaths[0]
  })

  ipcMain.handle(IPC_CHANNELS.SHELL_REVEAL_PATH, (_e, targetPath: string) => {
    shell.showItemInFolder(targetPath)
  })

  ipcMain.handle(IPC_CHANNELS.SHELL_OPEN_EXTERNAL, (_e, url: string) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      return shell.openExternal(url)
    }
    return Promise.resolve()
  })

  return () => {
    unsubState()
    unsubTerminal()
    unsubLogs()
    unsubDisplayFrame()
    unsubDisplayInactive()
    unsubWisp()
    if (telemetryTimer) clearTimeout(telemetryTimer)
  }
}
