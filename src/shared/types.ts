export type BuiltinDistro =
  | 'alpine'
  | 'debian'
  | 'ubuntu'
  | 'arch'
  | 'fedora'
  | 'opensuse'
  | 'void'
  | 'base'
  | 'custom'

export type VmDistro = BuiltinDistro | (string & {})

export type VmStatus = 'stopped' | 'starting' | 'running' | 'stopping' | 'error'

export interface VmMount {
  id: string
  hostPath: string
  guestPath: string
  readOnly: boolean
}

export interface VmPortForward {
  id: string
  hostPort: number
  guestPort: number
  protocol: 'tcp'
}

export interface VmConfig {
  id: string
  name: string
  distro: VmDistro
  customDistroPath?: string
  memoryMiB: number
  cpus: number
  mounts: VmMount[]
  portForwards: VmPortForward[]
  networkEnabled: boolean
  guiEnabled: boolean
  autoStart: boolean
  createdAt: string
}

export interface VmRuntimeState {
  id: string
  status: VmStatus
  pid?: number
  startedAt?: string
  error?: string
  activePorts: number[]
}

export interface VmView extends VmConfig {
  runtime: VmRuntimeState
}

export interface CreateVmInput {
  name: string
  distro: VmDistro
  customDistroPath?: string
  memoryMiB?: number
  cpus?: number
  mounts?: Omit<VmMount, 'id'>[]
  portForwards?: Omit<VmPortForward, 'id'>[]
  networkEnabled?: boolean
  guiEnabled?: boolean
  autoStart?: boolean
}

export interface UpdateVmInput {
  name?: string
  memoryMiB?: number
  cpus?: number
  mounts?: VmMount[]
  portForwards?: VmPortForward[]
  networkEnabled?: boolean
  guiEnabled?: boolean
  autoStart?: boolean
}

export interface WispConnectionInfo {
  running: boolean
  host: string
  port: number
  baseUrl: string
  token: string
}

export interface WispVmStats {
  vmId: string
  connected: boolean
  activeSockets: number
  bytesRx: number
  bytesTx: number
  lastActivityAt?: string
}

export interface WispTelemetrySnapshot {
  running: boolean
  host: string
  port: number
  totalActiveSockets: number
  totalBytesRx: number
  totalBytesTx: number
  allowPrivateIps: boolean
  allowLoopbackIps: boolean
  hostnameBlacklist: string[]
  perVm: Record<string, WispVmStats>
}

export interface DistroInfo {
  id: string
  baseDistro?: string
  variant?: 'terminal' | 'desktop'
  name: string
  description: string
  badge?: string
  source: 'unkernel' | 'registry' | 'bundled'
  url?: string
  sha256?: string
  cached: boolean
  sizeBytes?: number
  cachePath?: string
  downloading?: boolean
  downloadProgress?: number
}

export interface RemoteDistroEntry {
  id: string
  baseDistro?: string
  variant?: 'terminal' | 'desktop'
  name: string
  description: string
  badge?: string
  file: string
  url: string
  sha256: string
  size: number
  builtAt?: string
}

export interface RemoteDistroManifest {
  version: number
  updatedAt?: string
  distros: RemoteDistroEntry[]
}

export type AppTheme = 'system' | 'dark' | 'light'

export interface AppSettings {
  theme: AppTheme
  wispPort: number // 0 = ephemeral
  wispAllowPrivateIps: boolean
  wispAllowLoopbackIps: boolean
  wispHostnameBlacklist: string[]
  distroRegistryUrl: string
  defaultMemoryMiB: number
  defaultCpus: number
  keepRunningInTray: boolean
}

export interface TerminalDataEvent {
  vmId: string
  data: string
}

export interface VmLogEvent {
  vmId: string
  line: string
  timestamp: string
}

export interface DisplayFrameEvent {
  vmId: string
  width: number
  height: number
  data: Uint8Array
}

export type DisplayInputEvent =
  | { kind: 'key'; code: string; down: boolean }
  | { kind: 'move'; x: number; y: number; dx: number; dy: number }
  | { kind: 'button'; button: number; down: boolean }
  | { kind: 'wheel'; clicks: number }
  | { kind: 'releaseAll' }

// Worker ↔ Main process protocol messages
export type WorkerToMainMessage =
  | { type: 'ready' }
  | { type: 'started'; activePorts: number[] }
  | { type: 'output'; data: string }
  | { type: 'log'; line: string }
  | { type: 'ports'; activePorts: number[] }
  | { type: 'display-frame'; width: number; height: number; data: Uint8Array }
  | { type: 'display-inactive' }
  | { type: 'exited'; code: number; kind?: string }
  | { type: 'error'; message: string }

export type MainToWorkerMessage =
  | {
      type: 'start'
      config: VmConfig
      wispUrl: string
      diskPath: string
      distroCacheDir: string
      distroRegistryUrl: string
    }
  | { type: 'write'; data: string }
  | { type: 'resize'; cols: number; rows: number }
  | { type: 'display-subscribe'; active: boolean }
  | { type: 'display-resize'; width: number; height: number }
  | { type: 'display-input'; event: DisplayInputEvent }
  | { type: 'mount-sync'; mounts: VmMount[] }
  | { type: 'stop' }
