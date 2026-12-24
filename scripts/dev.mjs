import { spawn } from 'child_process'
import { join } from 'path'

// Electron-based IDEs (VS Code, Antigravity, Cursor) inject ELECTRON_RUN_AS_NODE=1
// into integrated terminals, which forces Electron into headless Node mode and
// causes `electron-vite dev` to exit immediately. Strip it cross-platform.
const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE

const bin = join(
  process.cwd(),
  'node_modules',
  '.bin',
  process.platform === 'win32' ? 'electron-vite.cmd' : 'electron-vite'
)

const child = spawn(bin, ['dev', ...process.argv.slice(2)], {
  stdio: 'inherit',
  env,
  shell: process.platform === 'win32'
})

child.on('exit', (code) => {
  process.exit(code ?? 0)
})
