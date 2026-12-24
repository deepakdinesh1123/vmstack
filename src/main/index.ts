import electron, { type BrowserWindow } from 'electron'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'
import { IPC_CHANNELS } from '../shared/channels'
import { registerIpcHandlers } from './ipc'
import { TrayController } from './tray'
import { DistroManager } from './vm/distroManager'
import { VmStore } from './vm/store'
import { VmManager, type WorkerHandle } from './vm/vmManager'
import { EmbeddedWispProxy } from './wisp/proxyServer'

const { app, BrowserWindow: ElectronBrowserWindow, nativeTheme, utilityProcess } = electron
const currentDir = dirname(fileURLToPath(import.meta.url))

// Enforce single-instance lock to protect store.json, VM disks, and Wisp port
const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  console.log('[vmstack] Another instance is already running (check your system tray / menu bar); focusing it and exiting.')
  app.quit()
}

let mainWindow: BrowserWindow | null = null
let isQuitting = false

const wispProxy = new EmbeddedWispProxy()
let store: VmStore
let distroManager: DistroManager
let vmManager: VmManager
let trayController: TrayController | null = null
let disposeIpc: (() => void) | null = null

function createWindow(): BrowserWindow {
  const isDark = nativeTheme.shouldUseDarkColors
  const win = new ElectronBrowserWindow({
    width: 1180,
    height: 760,
    minWidth: 860,
    minHeight: 560,
    show: false,
    backgroundColor: isDark ? '#161618' : '#FFFFFF',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    trafficLightPosition: process.platform === 'darwin' ? { x: 14, y: 14 } : undefined,
    webPreferences: {
      preload: join(currentDir, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  win.once('ready-to-show', () => {
    win.show()
  })

  // Harden renderer navigation: deny popups and unexpected external navigations
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (event, url) => {
    const devUrl = process.env.ELECTRON_RENDERER_URL
    if (devUrl && url.startsWith(devUrl)) return
    if (url.startsWith('file://')) return
    event.preventDefault()
  })

  win.on('close', (event) => {
    // In dev mode (ELECTRON_RENDERER_URL set), closing the window quits cleanly so `pnpm dev`
    // doesn't leave a hidden tray instance blocking the next `pnpm dev` run.
    const isDev = Boolean(process.env.ELECTRON_RENDERER_URL)
    if (!isQuitting && !isDev && store.getSettings().keepRunningInTray) {
      event.preventDefault()
      win.hide()
    }
  })

  win.on('closed', () => {
    mainWindow = null
  })

  if (process.env.ELECTRON_RENDERER_URL) {
    void win.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    void win.loadFile(join(currentDir, '../renderer/index.html'))
  }

  return win
}

function showOrCreateWindow(selectVmId?: string): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    mainWindow = createWindow()
    if (selectVmId) {
      mainWindow.webContents.once('did-finish-load', () => {
        mainWindow?.webContents.send(IPC_CHANNELS.UI_SELECT_VM, selectVmId)
      })
    }
  } else {
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.show()
    mainWindow.focus()
    if (selectVmId) {
      mainWindow.webContents.send(IPC_CHANNELS.UI_SELECT_VM, selectVmId)
    }
  }
}

function spawnVmWorker(): WorkerHandle {
  const workerPath = join(currentDir, 'vmWorker.js')
  const needsJspiFlag =
    typeof (WebAssembly as unknown as { Suspending?: unknown }).Suspending !== 'function'
  const execArgv = needsJspiFlag ? ['--js-flags="--experimental-wasm-jspi"'] : []

  const child = utilityProcess.fork(workerPath, [], {
    serviceName: 'vmstack-unkernel-worker',
    execArgv
  })

  return child as unknown as WorkerHandle
}

app.on('second-instance', () => {
  showOrCreateWindow()
})

app.whenReady().then(async () => {
  const userDataDir = app.getPath('userData')
  store = new VmStore(userDataDir)
  distroManager = new DistroManager(userDataDir, () => store.getSettings().distroRegistryUrl)

  const settings = store.getSettings()
  await wispProxy.start({
    port: settings.wispPort,
    allowPrivateIps: settings.wispAllowPrivateIps,
    allowLoopbackIps: settings.wispAllowLoopbackIps,
    hostnameBlacklist: settings.wispHostnameBlacklist
  })

  vmManager = new VmManager({
    userDataDir,
    store,
    wispProxy,
    spawnWorker: () => spawnVmWorker()
  })

  // Seed a starter Base Linux machine on first launch for instant OrbStack-like onboarding
  if (store.listVms().length === 0) {
    vmManager.createVm({
      name: 'linux-base',
      distro: 'base',
      memoryMiB: 512,
      cpus: 1,
      networkEnabled: true
    })
  }

  trayController = new TrayController({
    vmManager,
    wispProxy,
    onShowWindow: (selectVmId) => showOrCreateWindow(selectVmId),
    onQuit: () => {
      isQuitting = true
      app.quit()
    }
  })
  trayController.init()

  disposeIpc = registerIpcHandlers({
    getMainWindow: () => mainWindow,
    vmManager,
    wispProxy,
    distroManager,
    store,
    onTrayUpdate: () => trayController?.updateMenu()
  })

  mainWindow = createWindow()

  // Auto-start any VMs flagged with autoStart
  for (const vm of store.listVms()) {
    if (vm.autoStart) {
      void vmManager.startVm(vm.id).catch(() => {})
    }
  }

  app.on('activate', () => {
    showOrCreateWindow()
  })
})

app.on('window-all-closed', () => {
  const isDev = Boolean(process.env.ELECTRON_RENDERER_URL)
  if (isDev || (!store?.getSettings().keepRunningInTray && process.platform !== 'darwin')) {
    app.quit()
  }
})

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    isQuitting = true
    app.quit()
  })
}

app.on('before-quit', async (event) => {
  if (isQuitting) return
  event.preventDefault()
  isQuitting = true
  try {
    disposeIpc?.()
    await vmManager?.stopAll()
    await wispProxy.stop()
    trayController?.destroy()
  } finally {
    app.quit()
  }
})
