import { contextBridge, ipcRenderer } from 'electron'
import { IPC_CHANNELS } from '../shared/channels'
import type {
  AppSettings,
  CreateVmInput,
  DisplayFrameEvent,
  DisplayInputEvent,
  DistroInfo,
  TerminalDataEvent,
  UpdateVmInput,
  VmDistro,
  VmLogEvent,
  VmView,
  WispTelemetrySnapshot
} from '../shared/types'

const api = {
  // VM CRUD & Lifecycle
  listVms: (): Promise<VmView[]> => ipcRenderer.invoke(IPC_CHANNELS.VM_LIST),
  createVm: (input: CreateVmInput): Promise<VmView> =>
    ipcRenderer.invoke(IPC_CHANNELS.VM_CREATE, input),
  updateVm: (id: string, patch: UpdateVmInput): Promise<VmView> =>
    ipcRenderer.invoke(IPC_CHANNELS.VM_UPDATE, id, patch),
  deleteVm: (id: string): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.VM_DELETE, id),
  startVm: (id: string): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.VM_START, id),
  stopVm: (id: string): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.VM_STOP, id),
  restartVm: (id: string): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.VM_RESTART, id),
  cloneVm: (sourceId: string, newName: string): Promise<VmView> =>
    ipcRenderer.invoke(IPC_CHANNELS.VM_CLONE, sourceId, newName),
  resetVmDisk: (id: string): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.VM_RESET_DISK, id),

  // Terminal & Logs
  attachTerminal: (id: string): Promise<string> =>
    ipcRenderer.invoke(IPC_CHANNELS.TERMINAL_ATTACH, id),
  writeTerminal: (id: string, data: string): void => {
    ipcRenderer.send(IPC_CHANNELS.TERMINAL_WRITE, id, data)
  },
  resizeTerminal: (id: string, cols: number, rows: number): void => {
    ipcRenderer.send(IPC_CHANNELS.TERMINAL_RESIZE, id, cols, rows)
  },
  subscribeDisplay: (id: string, active: boolean): void => {
    ipcRenderer.send(IPC_CHANNELS.DISPLAY_SUBSCRIBE, id, active)
  },
  resizeDisplay: (id: string, width: number, height: number): void => {
    ipcRenderer.send(IPC_CHANNELS.DISPLAY_RESIZE, id, width, height)
  },
  sendDisplayInput: (id: string, event: DisplayInputEvent): void => {
    ipcRenderer.send(IPC_CHANNELS.DISPLAY_INPUT, id, event)
  },
  onDisplayFrame: (cb: (ev: DisplayFrameEvent) => void): (() => void) => {
    const handler = (_e: Electron.IpcRendererEvent, ev: DisplayFrameEvent) => cb(ev)
    ipcRenderer.on(IPC_CHANNELS.DISPLAY_FRAME, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.DISPLAY_FRAME, handler)
  },
  onDisplayInactive: (cb: (vmId: string) => void): (() => void) => {
    const handler = (_e: Electron.IpcRendererEvent, vmId: string) => cb(vmId)
    ipcRenderer.on(IPC_CHANNELS.DISPLAY_INACTIVE, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.DISPLAY_INACTIVE, handler)
  },
  getLogs: (id: string): Promise<VmLogEvent[]> => ipcRenderer.invoke(IPC_CHANNELS.VM_LOGS_GET, id),
  clearLogs: (id: string): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.VM_LOGS_CLEAR, id),

  // Subscriptions
  onVmStateChanged: (cb: (vms: VmView[]) => void): (() => void) => {
    const handler = (_e: Electron.IpcRendererEvent, vms: VmView[]) => cb(vms)
    ipcRenderer.on(IPC_CHANNELS.VM_STATE_CHANGED, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.VM_STATE_CHANGED, handler)
  },
  onTerminalData: (cb: (ev: TerminalDataEvent) => void): (() => void) => {
    const handler = (_e: Electron.IpcRendererEvent, ev: TerminalDataEvent) => cb(ev)
    ipcRenderer.on(IPC_CHANNELS.TERMINAL_DATA, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.TERMINAL_DATA, handler)
  },
  onVmLog: (cb: (ev: VmLogEvent) => void): (() => void) => {
    const handler = (_e: Electron.IpcRendererEvent, ev: VmLogEvent) => cb(ev)
    ipcRenderer.on(IPC_CHANNELS.VM_LOG_EVENT, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.VM_LOG_EVENT, handler)
  },

  // Wisp Proxy
  getWispStatus: (): Promise<WispTelemetrySnapshot> =>
    ipcRenderer.invoke(IPC_CHANNELS.WISP_STATUS),
  setVmNetworkEnabled: (id: string, enabled: boolean): Promise<VmView> =>
    ipcRenderer.invoke(IPC_CHANNELS.WISP_SET_VM_NETWORK, id, enabled),
  onWispTelemetry: (cb: (snap: WispTelemetrySnapshot) => void): (() => void) => {
    const handler = (_e: Electron.IpcRendererEvent, snap: WispTelemetrySnapshot) => cb(snap)
    ipcRenderer.on(IPC_CHANNELS.WISP_TELEMETRY, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.WISP_TELEMETRY, handler)
  },

  // Distros
  listDistros: (): Promise<DistroInfo[]> => ipcRenderer.invoke(IPC_CHANNELS.DISTRO_LIST),
  downloadDistro: (name: string): Promise<DistroInfo[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.DISTRO_DOWNLOAD, name),
  deleteDistro: (name: string): Promise<DistroInfo[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.DISTRO_DELETE, name),
  onDistroProgress: (
    cb: (p: { distro: string; percent: number; stage: string }) => void
  ): (() => void) => {
    const handler = (
      _e: Electron.IpcRendererEvent,
      p: { distro: string; percent: number; stage: string }
    ) => cb(p)
    ipcRenderer.on(IPC_CHANNELS.DISTRO_PROGRESS, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.DISTRO_PROGRESS, handler)
  },

  // Settings & Native helpers
  getSettings: (): Promise<AppSettings> => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_GET),
  updateSettings: (patch: Partial<AppSettings>): Promise<AppSettings> =>
    ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_UPDATE, patch),
  selectFolder: (): Promise<string | null> => ipcRenderer.invoke(IPC_CHANNELS.DIALOG_SELECT_FOLDER),
  revealPath: (targetPath: string): Promise<void> =>
    ipcRenderer.invoke(IPC_CHANNELS.SHELL_REVEAL_PATH, targetPath),
  openExternal: (url: string): Promise<void> =>
    ipcRenderer.invoke(IPC_CHANNELS.SHELL_OPEN_EXTERNAL, url),
  onSelectVm: (cb: (vmId: string) => void): (() => void) => {
    const handler = (_e: Electron.IpcRendererEvent, vmId: string) => cb(vmId)
    ipcRenderer.on(IPC_CHANNELS.UI_SELECT_VM, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.UI_SELECT_VM, handler)
  },

  platform: process.platform
}

export type VmstackApi = typeof api

contextBridge.exposeInMainWorld('vmstack', api)
