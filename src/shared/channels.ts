export const IPC_CHANNELS = {
  // VM lifecycle & CRUD
  VM_LIST: 'vm:list',
  VM_CREATE: 'vm:create',
  VM_UPDATE: 'vm:update',
  VM_DELETE: 'vm:delete',
  VM_START: 'vm:start',
  VM_STOP: 'vm:stop',
  VM_RESTART: 'vm:restart',
  VM_CLONE: 'vm:clone',
  VM_RESET_DISK: 'vm:reset-disk',

  // Terminal, Display & logs
  TERMINAL_ATTACH: 'terminal:attach',
  TERMINAL_WRITE: 'terminal:write',
  TERMINAL_RESIZE: 'terminal:resize',
  TERMINAL_DATA: 'terminal:data',
  DISPLAY_SUBSCRIBE: 'display:subscribe',
  DISPLAY_RESIZE: 'display:resize',
  DISPLAY_INPUT: 'display:input',
  DISPLAY_FRAME: 'display:frame',
  DISPLAY_INACTIVE: 'display:inactive',
  VM_LOGS_GET: 'vm:logs-get',
  VM_LOGS_CLEAR: 'vm:logs-clear',
  VM_LOG_EVENT: 'vm:log-event',
  VM_STATE_CHANGED: 'vm:state-changed',

  // Wisp proxy
  WISP_STATUS: 'wisp:status',
  WISP_TELEMETRY: 'wisp:telemetry',
  WISP_SET_VM_NETWORK: 'wisp:set-vm-network',

  // Distros
  DISTRO_LIST: 'distro:list',
  DISTRO_DOWNLOAD: 'distro:download',
  DISTRO_DELETE: 'distro:delete',
  DISTRO_PROGRESS: 'distro:progress',

  // Settings & native dialogs
  SETTINGS_GET: 'settings:get',
  SETTINGS_UPDATE: 'settings:update',
  DIALOG_SELECT_FOLDER: 'dialog:select-folder',
  SHELL_REVEAL_PATH: 'shell:reveal-path',
  SHELL_OPEN_EXTERNAL: 'shell:open-external',
  UI_SELECT_VM: 'ui:select-vm'
} as const
