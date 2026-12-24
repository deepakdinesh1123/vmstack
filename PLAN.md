# VMStack Implementation Plan

An **OrbStack-like** cross-platform desktop application built with **Electron**, **Unkernel** (a real Linux kernel compiled to WebAssembly), and an **embedded Wisp proxy**, running identically across **macOS, Windows, and Linux** with zero hardware hypervisor dependencies.

---

## 1. Goals & Architecture Overview

### Core Capabilities
- **Sub-second Linux VMs on any OS:** Boot real Linux environments (Alpine, Debian, Base/BusyBox, or custom `.erofs` images) using [`unkernel`](https://github.com/pithings/unkernel) (Wasm Linux kernel + `kwemu` AArch64 CPU with Wasm JIT) without requiring KVM, Hyper-V, WSL2, or Virtualization.framework.
- **Embedded Wisp Proxy:** Run a local, token-authenticated [`@mercuryworkshop/wisp-js`](https://github.com/MercuryWorkshop/wisp-js) server on `127.0.0.1` so every VM gets full TCP/UDP networking (`curl`, `apk`, `apt`, `git`), live connection telemetry, per-VM offline toggles, and optional domain filtering—without TUN/TAP drivers or elevated privileges.
- **OrbStack-Inspired Desktop UX:** Clean, fast, native-feeling master-detail UI with an embedded `xterm.js` terminal, host folder mounts, port forwarding, distro image management, and a background system tray / menu bar controller.
- **Cross-Platform Packaging:** First-class builds for macOS (`.dmg`), Windows (NSIS `.exe`), and Linux (`.AppImage`, `.deb`).

### System Architecture

```text
┌─────────────────────────────────────────────────────────────────────────┐
│ Electron Renderer (React + TypeScript + Tailwind + xterm.js)            │
│  • OrbStack-style 3-pane UI  • Embedded Terminal  • Wisp Inspector      │
│  • Distro Manager            • Port Forwarding    • Mounts & Settings   │
└───────────────────────────────▲─────────────────────────────────────────┘
                                │ Typed IPC (preload contextBridge)
┌───────────────────────────────▼─────────────────────────────────────────┐
│ Electron Main Process (Single-Instance Locked)                          │
│  • VM Manager (lifecycle, persisted store, disk management, distros,    │
│    per-VM terminal output ring buffer)                                  │
│  • System Tray / Menu Bar (keeps VMs alive when window is closed)       │
│  • Embedded Wisp Proxy Server (127.0.0.1:<port>/wisp, token-protected)  │
│  • Optional Local CLI IPC Server (Unix domain socket / named pipe)      │
└───────▲─────────────────────────────────────────▲───────────────────────┘
        │ MessagePort / IPC                       │ ws://127.0.0.1:<port>/wisp/<vmId>?token=...
┌───────▼──────────────────┐             ┌────────▼───────────────────────┐
│ UtilityProcess (VM #1)   │             │ UtilityProcess (VM #2)         │
│  • unkernel instance     │             │  • unkernel instance           │
│  • wispBackend() net     │             │  • wispBackend() net           │
│  • Persistent overlay    │             │  • Persistent overlay          │
│  • Host port forwarder   │             │  • Host port forwarder         │
└──────────────────────────┘             └────────────────────────────────┘
```

### Architectural Rules for Implementation
1. **One `utilityProcess` per VM:** Never run `unkernel` inside the Electron Main process or Renderer window. Each VM runs in its own `utilityProcess.fork(...)` worker for memory/crash isolation, native host filesystem access, in-worker host port forwarding, and background persistence when the UI window closes.
2. **WebAssembly JSPI Support:** `unkernel` requires WebAssembly JSPI (`WebAssembly.Suspending`). Pin a recent Electron release whose bundled Node/V8 supports JSPI natively, verify `typeof WebAssembly.Suspending === 'function'` at worker startup, and only pass `execArgv: ['--js-flags="--experimental-wasm-jspi"']` if the runtime requires the flag.
3. **Loopback-Only, Authenticated Wisp Proxy:**
   - Bind the Wisp server strictly to `127.0.0.1` (avoids LAN exposure and Windows Defender Firewall prompts).
   - Generate a random per-session secret token on app startup (`crypto.randomUUID()`). Validate it via URL query parameter (`?token=<secret>`) on WebSocket `upgrade` (standard `WebSocket` clients cannot set custom HTTP headers). Verify `unkernel`'s `wispBackend` preserves query strings during upgrade.
   - Track per-VM bandwidth/connection telemetry by wrapping the upgraded `net.Socket` per VM session (`/wisp/<vmId>?token=<secret>`), and inspect `@mercuryworkshop/wisp-js/server` `options` for hostname filtering and `allow_private_ips` / `allow_loopback_ips` defaults.
4. **`pnpm` + `electron-builder` Compatibility:**
   - Include a root `.npmrc` with `node-linker=hoisted` so `electron-builder` resolves dependencies and `asarUnpack` globs cleanly (default `pnpm` isolated symlinks break packaging).
   - Configure `asarUnpack` for `unkernel` (`.wasm` modules, worker entrypoints, and any native assets) so packaged apps load them reliably from disk.
5. **Cross-Platform App Data Paths:** Store all state under `app.getPath('userData')`:
   - `store.json` — VM configurations and app settings
   - `distros/` — Cached read-only distro images (`alpine`, `debian`, custom `.erofs`)
   - `vms/<vm-id>/` — Persistent overlay disk and boot logs
6. **Electron Security & Single-Instance Lifecycle:**
   - Enforce `app.requestSingleInstanceLock()` in `src/main/index.ts` and focus the existing window on `second-instance` to prevent duplicate Wisp servers or corrupted VM disks/store files.
   - Configure every `BrowserWindow` with `contextIsolation: true`, `nodeIntegration: false`, and `sandbox: true`.
7. **Terminal Scrollback Persistence:** Maintain a bounded per-VM output ring buffer (e.g., 128 KB) in `vmManager.ts` and replay it whenever `TerminalTab` mounts/attaches, so switching machines or reopening the window from the system tray never shows a blank terminal.

---

## 2. OrbStack-Inspired Design Specification

The UI should feel calm, fast, high-density, and native—mirroring OrbStack's desktop design language rather than a generic web dashboard.

### Visual System & Theming
- **Adaptive Light & Dark Modes** (default to system theme, overridable in Settings):
  - **Dark Mode (primary aesthetic):**
    - Window / canvas background: `#161618`
    - Sidebar / secondary surface: `#1C1C1E`
    - Elevated cards / modals / inputs: `#242428`
    - Subtle hairline borders: `rgba(255, 255, 255, 0.08)`
    - Primary text: `#F4F4F5` | Secondary text: `#A1A1AA` | Muted text: `#71717A`
  - **Light Mode:**
    - Window / canvas background: `#FFFFFF`
    - Sidebar surface: `#F4F4F6`
    - Elevated cards / inputs: `#FAFAFB`
    - Subtle hairline borders: `rgba(0, 0, 0, 0.08)`
    - Primary text: `#18181B` | Secondary text: `#52525B` | Muted text: `#71717A`
- **Accent & Semantic Colors:**
  - Primary accent (active nav, primary buttons, focus rings): Indigo `#5E6AD2` (hover `#6D78E0`)
  - Status indicators (8px circular dot with subtle glow when active):
    - Running: Emerald `#22C55E`
    - Starting / Downloading: Amber `#F59E0B` (pulsing)
    - Stopped: Neutral `#71717A`
    - Error: Red `#EF4444`
- **Typography:**
  - UI Chrome: System native font stack (`-apple-system, BlinkMacSystemFont, "Segoe UI", Inter, sans-serif`), crisp `13px` base size with tight tracking on headings.
  - Code / Terminal / Metrics: Monospace (`"SF Mono", "JetBrains Mono", "Cascadia Code", Menlo, monospace`) with `tabular-nums` for RAM, CPU, ports, and byte counters.
- **Window Chrome:**
  - macOS: `titleBarStyle: 'hiddenInset'`, traffic-light inset padding in the top-left of the sidebar, draggable titlebar regions (`-webkit-app-region: drag`).
  - Windows & Linux: Clean compact custom titlebar or native frame with matching dark/light background (`backgroundColor` matched to theme to avoid white flash on launch).

### Layout Structure (Three-Pane Master-Detail)

```text
┌──────────────┬─────────────────────┬──────────────────────────────────────┐
│ Navigation   │ Machines       [+]  │ [Icon] alpine-dev   ● Running  [⏹][↻]│
│              │ [🔍 Filter...     ] │ ──────────────────────────────────── │
│ ● Machines 2 │                     │ Terminal | Info | Mounts | Ports|Log │
│ ○ Images     │ [A] alpine-dev    ● │ ──────────────────────────────────── │
│ ○ Network    │     Alpine • 1.0 GB │                                      │
│              │                     │ alpine-dev:~# uname -a               │
│              │ [D] debian-lab    ○ │ Linux unkernel 7.x aarch64 GNU/Linux │
│              │     Debian • 2.0 GB │ alpine-dev:~# apk update             │
│              │                     │ ...                                  │
│ ──────────── │                     │                                      │
│ Wisp ● :49152│                     │                                      │
│ ⚙ Settings   │                     │                                      │
└──────────────┴─────────────────────┴──────────────────────────────────────┘
```

1. **Left Navigation Rail (`200px` fixed):**
   - App title/logo at top (below macOS traffic lights).
   - Nav items with subtle rounded-md pill highlights:
     - **Machines** (shows badge with count of running VMs)
     - **Images** (cached distros & downloads)
     - **Network** (embedded Wisp proxy status, active TCP/UDP streams, global port forwards)
   - Bottom-pinned footer:
     - Live **Wisp Proxy** mini-status pill (green dot + port / active streams count)
     - **Settings** nav item
2. **Middle List Pane (`250px` fixed when viewing Machines):**
   - Header with section title and `+` (New Machine) icon button.
   - Compact filter/search input (`⌘K` / `Ctrl+K` shortcut).
   - Scrollable VM rows displaying:
     - Distro badge/icon (Alpine, Debian, Base/Linux)
     - Machine name + secondary metadata (`Alpine • 1 GB`)
     - Status dot on the right; hovering reveals quick **Start/Stop** button.
   - Clean empty state with a prominent **"Create Machine"** CTA when no VMs exist.
3. **Right Detail Workspace (fluid):**
   - **Header Bar (`56px`):** Distro icon, editable/copyable machine name, live status pill, quick specs (`1 GB RAM • 2 vCPU`), and primary action buttons (`Start` / `Stop`, `Restart`, overflow menu with `Clone`, `Reset Disk`, `Delete`).
   - **Segmented Tab Bar:**
     - **Terminal:** Full-bleed `xterm.js` canvas with comfortable inner padding (`12px`), automatic resize (`FitAddon`), WebGL/Canvas rendering, and right-click/shortcut copy-paste. When the VM is stopped, display a clean centered overlay with a **"Start Machine"** button.
     - **Info:** Key-value specification table (Distro, Architecture `aarch64`, Memory, vCPUs, Storage Path with "Reveal" action, Created At) + editable resource sliders/inputs (applied on next restart).
     - **Mounts:** Table of Host Path → Guest Path mappings with native folder picker, read-only toggle, and remove action.
     - **Ports & Network:**
       - Per-VM networking toggle (Online via Wisp / Offline).
       - Port forwarding rules (`Host Port` → `Guest Port`) with clickable `http://localhost:<port>` links.
       - Live table of active Wisp TCP/UDP streams originating from this VM.
     - **Logs:** Monospace scrollable kernel boot & serial logs with Copy / Clear buttons.
4. **New Machine Modal:**
   - Clean, minimal modal inspired by OrbStack's create dialog:
     - **Name** (auto-suggested, e.g., `alpine-1`, validated slug)
     - **Distro selector cards** (`Alpine`, `Debian`, `Base (BusyBox)`, or `Custom .erofs`) showing cached vs. download size
     - **Resources** (Memory preset pills: `512 MB`, `1 GB`, `2 GB`, `4 GB` + vCPU count)
     - **Optional Host Mount** (quick folder picker)
     - **Create & Start** primary button
5. **System Tray / Menu Bar Menu:**
   - Lists all VMs with status dot and submenu (`Open Terminal`, `Start` / `Stop`).
   - Shows Wisp Proxy status (`Running on 127.0.0.1:<port>`).
   - `Open VMStack` and `Quit VMStack` (cleanly shuts down all running VMs before exit).

---

## 3. Tech Stack

| Layer | Package / Tool | Notes |
| :--- | :--- | :--- |
| Package Manager | `pnpm` | Standard workspace package manager (`pnpm-lock.yaml`) |
| Runtime | `electron` | Latest stable with Node/V8 JSPI support |
| Build Tooling | `electron-vite`, `vite`, `typescript` | Separate main / preload / worker / renderer targets |
| UI Framework | `react`, `react-dom`, `tailwindcss`, `shadcn/ui`, `lucide-react` | `shadcn/ui` (Radix UI primitives + Tailwind) themed to match OrbStack tokens |
| Terminal | `@xterm/xterm`, `@xterm/addon-fit`, `@xterm/addon-webgl` | Fast native-feeling terminal emulator |
| VM Engine | `unkernel` | Real Linux kernel in Wasm + `fetchDistro()` + `wispBackend()` |
| Wisp Proxy | `@mercuryworkshop/wisp-js` | Embedded Wisp server (`@mercuryworkshop/wisp-js/server`) |
| Packaging | `electron-builder` | macOS `.dmg`, Windows NSIS `.exe`, Linux `.AppImage`/`.deb` |

---

## 4. Repository Structure

```text
vmstack/
├── .npmrc                           # node-linker=hoisted for electron-builder + asarUnpack
├── PLAN.md
├── package.json
├── tsconfig.json
├── electron.vite.config.ts
├── electron-builder.yml
├── src/
│   ├── shared/
│   │   ├── types.ts                 # VM configs, Wisp telemetry, IPC request/response types
│   │   └── channels.ts              # Typed IPC channel name constants
│   ├── main/
│   │   ├── index.ts                 # Single-instance lock, BrowserWindow, tray, graceful shutdown
│   │   ├── ipc.ts                   # Register IPC handlers & push events to renderer
│   │   ├── tray.ts                  # System tray / menu bar builder & dynamic updates
│   │   ├── wisp/
│   │   │   ├── proxyServer.ts       # Embedded @mercuryworkshop/wisp-js server + query token auth
│   │   │   └── telemetry.ts         # Socket-level per-VM connection & bandwidth tracking
│   │   └── vm/
│   │       ├── store.ts             # JSON persistence for VM configs & app settings
│   │       ├── distroManager.ts     # Distro catalog, cached paths, download progress
│   │       ├── vmManager.ts         # Spawns/stops utilityProcesses, ring buffers, lifecycle
│   │       ├── vmWorker.ts          # UtilityProcess entrypoint running unkernel + port forwarder
│   │       └── portForwarder.ts     # Helper used inside vmWorker.ts for 127.0.0.1:<port> ↔ guest
│   ├── preload/
│   │   └── index.ts                 # contextBridge exposing typed window.vmstack API
│   └── renderer/
│       ├── index.html
│       ├── main.tsx
│       ├── styles/
│       │   └── globals.css          # Theme tokens (dark/light), scrollbars, drag regions
│       ├── hooks/
│       │   ├── useVms.ts            # VM list & live status subscription
│       │   └── useWisp.ts           # Wisp proxy status & stream telemetry subscription
│       ├── components/
│       │   ├── ui/                  # shadcn/ui primitives styled with OrbStack tokens
│       │   ├── Sidebar.tsx          # Left navigation rail + Wisp status footer
│       │   ├── MachineList.tsx      # Middle pane list + search filter + quick actions
│       │   ├── MachineDetail.tsx    # Right pane header + segmented tabs
│       │   ├── TerminalTab.tsx      # xterm.js integration with IPC streaming & resize
│       │   ├── InfoTab.tsx          # Specs, resource editor, storage location
│       │   ├── MountsTab.tsx        # Host-to-guest folder mounts manager
│       │   ├── PortsNetworkTab.tsx  # Port forwards + per-VM Wisp streams + offline toggle
│       │   ├── LogsTab.tsx          # Kernel & serial log viewer
│       │   ├── CreateVmModal.tsx    # OrbStack-style New Machine dialog
│       │   ├── ImagesView.tsx       # Cached distros & download/delete controls
│       │   ├── NetworkView.tsx      # Global Wisp proxy dashboard & active streams
│       │   └── SettingsView.tsx     # Theme, Wisp port, default RAM/vCPU, cache dir
│       └── App.tsx
```

---

## 5. Phased Implementation Checklist

Follow each phase in order. Complete and verify all criteria in a phase before moving to the next.

### Phase 1: Project Scaffold & Vertical Slice (MVP)
- [ ] Create root `.npmrc` with `node-linker=hoisted`, then initialize the project with `pnpm` (`pnpm init`), `electron-vite`, React, TypeScript, Tailwind CSS, `shadcn/ui` (Radix primitives for Dialog, Tabs, DropdownMenu, Switch, Tooltip, ScrollArea, Input, Button), `lucide-react`, `@xterm/xterm`, `@xterm/addon-fit`, `unkernel`, and `@mercuryworkshop/wisp-js`.
- [ ] Inspect the installed `node_modules/unkernel` (`*.d.ts`) and `node_modules/@mercuryworkshop/wisp-js` type definitions/options to confirm exact signatures for `createKernel` (e.g., `mem` vs `memoryMiB`, `cpus`, `openDisk`, `mount`, `forward`), `wispBackend`, and `wisp-js/server` options before writing worker/proxy code.
- [ ] Configure `electron.vite.config.ts` so `src/main/vm/vmWorker.ts` builds as a standalone Node entrypoint loadable by `utilityProcess.fork()`.
- [ ] Implement `src/shared/types.ts` and `src/shared/channels.ts` with strongly typed IPC contracts.
- [ ] Implement `src/main/index.ts` with `app.requestSingleInstanceLock()` and hardened `BrowserWindow` `webPreferences` (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`).
- [ ] Implement `src/main/wisp/proxyServer.ts`:
  - Start an HTTP server bound to `127.0.0.1` on an available port (`0` by default or configured port).
  - Validate the per-session query token (`?token=<secret>`) on WebSocket `upgrade` before routing to `@mercuryworkshop/wisp-js/server`.
  - Expose `getConnectionInfo()` returning `{ url, port, token, running }`.
- [ ] Implement `src/main/vm/vmWorker.ts`:
  - Verify JSPI availability (`typeof WebAssembly.Suspending === 'function'`), receive VM config + Wisp URL/token over `process.parentPort`, and boot `unkernel` via `createKernel(...)` using the installed SDK's exact `wispBackend` signature.
  - Forward `vm.onOutput` bytes to parent, accept `write` / `resize` / `stop` messages, and report `exited` events cleanly.
- [ ] Implement minimal `src/main/vm/vmManager.ts` (including a 128 KB per-VM terminal output ring buffer replayed on attach), `src/main/ipc.ts`, and `src/preload/index.ts`.
- [ ] Build the initial OrbStack-styled 3-pane shell (`Sidebar`, `MachineList`, `MachineDetail`, `TerminalTab`) with `xterm.js`.
- **Verification:**
  - App launches in dev mode with OrbStack dark/light theme and single-instance lock active.
  - Clicking **Start** on a default Alpine VM boots in ~1s and renders an interactive Linux prompt in `TerminalTab` (scrollback persists across tab switches).
  - Running `apk update` or `curl -I https://example.com` inside the VM succeeds via the embedded Wisp proxy.

### Phase 2: Multi-VM Management, Distros, Persistence & Mounts
- [ ] Implement `src/main/vm/store.ts` to persist VM definitions and app settings in `app.getPath('userData')/store.json`.
- [ ] Implement `src/main/vm/distroManager.ts` to list available distros (`alpine`, `debian`, `base`), cache downloaded images in `app.getPath('userData')/distros/`, emit download progress events, and support removing cached images.
- [ ] Build `CreateVmModal.tsx` with name validation, distro cards, RAM/vCPU presets, and optional host mount selection.
- [ ] Enable per-VM persistent storage (`vms/<id>/`) so files and installed packages survive VM restarts.
- [ ] Implement `MountsTab.tsx` + native folder picker (`dialog.showOpenDialog`) and pass host mounts into `vmWorker.ts`.
- [ ] Implement `InfoTab.tsx` (view/edit RAM, vCPUs, storage path, reveal in Finder/Explorer) and `LogsTab.tsx`.
- [ ] Support running multiple concurrent VMs simultaneously and switching between their live terminals without losing scrollback (buffer recent terminal output per VM in memory).
- **Verification:**
  - Can create two VMs (e.g., `alpine-1` and `debian-1`), run both concurrently, switch tabs seamlessly, install a package in one, restart it, and confirm the installed package persists.
  - Mounting a host directory makes host files visible inside the guest.

### Phase 3: Networking, Wisp Observability & OrbStack Polish
- [ ] Implement `src/main/wisp/telemetry.ts` to tag Wisp sessions by VM ID (`/wisp/<vmId>?token=<secret>`) and wrap each upgraded `net.Socket` to emit live connection state and byte throughput counters per VM.
- [ ] Implement per-VM network controls: Online/Offline toggle (reject/terminate upgrades for offline VMs in `proxyServer.ts`) and configurable Wisp server hostname/IP filtering options (`allow_private_ips` / `allow_loopback_ips` / allowlist or blocklist).
- [ ] Implement `src/main/vm/portForwarder.ts` (invoked directly inside `vmWorker.ts` to avoid TCP-over-IPC overhead) and `PortsNetworkTab.tsx` so guest services can be exposed on `127.0.0.1:<hostPort>` with clickable links.
- [ ] Build `ImagesView.tsx`, `NetworkView.tsx` (global Wisp proxy dashboard), and `SettingsView.tsx` (theme selector, Wisp port override, default VM resources, cache cleanup).
- [ ] Implement `src/main/tray.ts`:
  - Keep app running in background when window is closed (configurable in Settings).
  - Dynamically update tray menu with running VMs (`Open Terminal`, `Start`/`Stop`), Wisp status, and `Quit VMStack`.
  - Gracefully power off all running VMs and close the Wisp server on app quit.
- [ ] Add keyboard shortcuts (`⌘K` / `Ctrl+K` filter machines, `⌘N` / `Ctrl+N` new machine, `⌘,` / `Ctrl+,` settings) and VM actions (`Clone`, `Reset Disk`, `Delete` with confirmation).
- **Verification:**
  - Closing the window leaves VMs running and accessible from the tray/menu bar.
  - `NetworkView` displays live Wisp proxy streams and throughput while downloading packages inside a VM.
  - Toggling a VM to Offline immediately blocks outbound Wisp connections for that VM only.

### Phase 4: Cross-Platform Packaging & Optional Companion CLI
- [ ] Configure `electron-builder.yml`:
  - `asarUnpack` for `unkernel` Wasm assets and worker files.
  - macOS: `dmg` + `zip` (`arm64`, `x64`), proper app icon & dark/light tray template icon.
  - Windows: `nsis` (`x64`, `arm64`), `.ico` icon.
  - Linux: `AppImage` + `deb` (`x64`, `arm64`), desktop entry metadata.
- [ ] Test packaged build end-to-end (cold start, distro download, VM boot, Wisp networking, clean quit).
- [ ] *(Optional)* Add a companion `vmstack` CLI communicating with the running Electron app over a Unix domain socket (macOS/Linux) or Windows Named Pipe (`vmstack list`, `vmstack start <name>`, `vmstack stop <name>`, `vmstack shell <name>`).
- **Verification:**
  - Packaged binary launches without missing `.wasm` or worker errors, boots a VM, and routes traffic through the embedded Wisp proxy.
