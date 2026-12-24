# VMStack (Alpha)

An **OrbStack-inspired**, cross-platform desktop Linux VM manager powered by **Electron**, **[Unkernel](https://github.com/pithings/unkernel)** (a real Linux kernel compiled to WebAssembly), and an **embedded Wisp proxy**—running identically across **macOS, Windows, and Linux** with zero hardware hypervisor dependencies.

## Features
- **Sub-second Linux VMs without a hypervisor:** Runs a real Linux kernel in WebAssembly (`unkernel`) with `kwemu` AArch64 + Wasm JIT—no KVM, Hyper-V, WSL2, or Virtualization.framework required.
- **Embedded Wisp Proxy:** Loopback-only (`127.0.0.1`), token-authenticated `@mercuryworkshop/wisp-js` server with per-VM online/offline toggles, live RX/TX telemetry, and private/loopback IP policies.
- **OrbStack-Style Desktop UI:** Three-pane master-detail interface (dark & light themes), embedded `xterm.js` terminal with 128 KB scrollback replay, host folder mounts, TCP port forwarding, and system tray / menu bar background mode.
- **Native Graphical Display (`/dev/fb0` + `evdev`):** Built-in **Display** tab renders Linux framebuffer output onto a live canvas with full keyboard, mouse, and scroll input.
- **Pre-built Distro Registry:** Consumes SHA-256 verified `.erofs` images published by the included GitHub Actions workflow (`Ubuntu 24.04`, `Arch Linux`, `Fedora`, `openSUSE Tumbleweed`, `Void Linux`), alongside `Alpine`, `Debian`, and bundled `Base Linux`.

## Quick Start

```bash
pnpm install
pnpm dev
```

## Testing & Verification

```bash
pnpm typecheck
pnpm test
pnpm build
```

## Packaging (macOS / Windows / Linux)

```bash
pnpm package:mac
pnpm package:win
pnpm package:linux
```

## Adding & Publishing New Distros
1. Add a distro entry to `distros/recipes.json`.
2. Trigger **Actions → Build & Publish Distro Images** (`workflow_dispatch`) with `distro: <id>` or `distro: all`.
3. The workflow builds the `kwroot`-labeled `.erofs` image on Ubuntu, merges its SHA-256 metadata into `distros.json`, and publishes it to the `distros-latest` GitHub Release. VMStack discovers new distros automatically.
