#!/usr/bin/env bash
set -euo pipefail

# Builds an Unkernel-compatible kwroot EROFS image from distros/recipes.json.
# Usage: ./scripts/build-distro-image.sh <distro-id> <output-dir> [terminal|desktop]
# Requires: jq, curl, tar, xz-utils, erofs-utils (mkfs.erofs), sha256sum
# For desktop variant on x86_64 hosts: qemu-user-static

DISTRO_ID="${1:?Usage: $0 <distro-id> <output-dir> [terminal|desktop]}"
OUT_DIR="${2:?Usage: $0 <distro-id> <output-dir> [terminal|desktop]}"
VARIANT="${3:-terminal}"
RECIPES_FILE="${RECIPES_FILE:-distros/recipes.json}"

if [[ "$VARIANT" != "terminal" && "$VARIANT" != "desktop" ]]; then
  echo "Invalid variant: $VARIANT (must be 'terminal' or 'desktop')" >&2
  exit 1
fi

mkdir -p "$OUT_DIR"

RECIPE="$(jq -cer --arg id "$DISTRO_ID" '.distros[] | select(.id == $id)' "$RECIPES_FILE")"
NAME="$(echo "$RECIPE" | jq -r '.name')"
DESCRIPTION="$(echo "$RECIPE" | jq -r '.description')"
BADGE="$(echo "$RECIPE" | jq -r '.badge // ""')"
SHELL_BIN="$(echo "$RECIPE" | jq -r '.shell // "/bin/bash"')"
SOURCE_KIND="$(echo "$RECIPE" | jq -r '.source.kind')"

IMAGE_ID="$DISTRO_ID"
DISPLAY_NAME="$NAME"
if [[ "$VARIANT" == "desktop" ]]; then
  IMAGE_ID="${DISTRO_ID}-desktop"
  DISPLAY_NAME="${NAME} (Desktop)"
fi

WORK_DIR="$(mktemp -d)"
ROOTFS="$WORK_DIR/rootfs"
cleanup() {
  sudo umount -lf "$ROOTFS/dev/pts" 2>/dev/null || true
  sudo umount -lf "$ROOTFS/dev" 2>/dev/null || true
  sudo umount -lf "$ROOTFS/proc" 2>/dev/null || true
  sudo umount -lf "$ROOTFS/sys" 2>/dev/null || true
  sudo rm -rf "$WORK_DIR"
}
trap cleanup EXIT
mkdir -p "$ROOTFS"

echo "==> Building distro: $DISPLAY_NAME ($IMAGE_ID, variant=$VARIANT)"

DOWNLOAD_URL=""
if [[ "$SOURCE_KIND" == "lxc" ]]; then
  LXC_DISTRO="$(echo "$RECIPE" | jq -r '.source.distro')"
  LXC_RELEASE="$(echo "$RECIPE" | jq -r '.source.release')"
  LXC_ARCH="$(echo "$RECIPE" | jq -r '.source.arch // "arm64"')"

  echo "Resolving LXC image for ${LXC_DISTRO}/${LXC_RELEASE}/${LXC_ARCH}..."
  if [[ "$LXC_RELEASE" == "latest" ]]; then
    LXC_PATH="$(curl -fsSL https://images.linuxcontainers.org/meta/1.0/index-system \
      | awk -F';' -v d="$LXC_DISTRO" -v a="$LXC_ARCH" \
        'tolower($1)==tolower(d) && tolower($3)==tolower(a) && tolower($4)=="default" { print $2 ";" $5 ";" $6 }' \
      | sort -t';' -k1,1Vr -k2,2r | head -n 1 | cut -d';' -f3 || true)"
  else
    LXC_PATH="$(curl -fsSL https://images.linuxcontainers.org/meta/1.0/index-system \
      | awk -F';' -v d="$LXC_DISTRO" -v r="$LXC_RELEASE" -v a="$LXC_ARCH" \
        'tolower($1)==tolower(d) && tolower($2)==tolower(r) && tolower($3)==tolower(a) && tolower($4)=="default" { print $5 ";" $6 }' \
      | sort -r | head -n 1 | cut -d';' -f2 || true)"
  fi

  if [[ -n "$LXC_PATH" ]]; then
    DOWNLOAD_URL="https://images.linuxcontainers.org${LXC_PATH%/}/rootfs.tar.xz"
  else
    FALLBACKS="$(echo "$RECIPE" | jq -r '.source.fallbackUrls[]?')"
    for url in $FALLBACKS; do
      if curl -fsIL "$url" >/dev/null 2>&1; then
        DOWNLOAD_URL="$url"
        break
      fi
    done
  fi
elif [[ "$SOURCE_KIND" == "url" ]]; then
  DOWNLOAD_URL="$(echo "$RECIPE" | jq -r '.source.url')"
else
  echo "Unsupported source kind: $SOURCE_KIND" >&2
  exit 1
fi

if [[ -z "$DOWNLOAD_URL" ]]; then
  echo "Failed to resolve download URL for $DISTRO_ID" >&2
  exit 1
fi

TARBALL="$WORK_DIR/rootfs.tar"
if [[ "$DOWNLOAD_URL" == *.tar.xz ]]; then
  TARBALL="$WORK_DIR/rootfs.tar.xz"
elif [[ "$DOWNLOAD_URL" == *.tar.gz || "$DOWNLOAD_URL" == *.tgz ]]; then
  TARBALL="$WORK_DIR/rootfs.tar.gz"
fi

echo "Downloading $DOWNLOAD_URL..."
curl -fsSL -o "$TARBALL" "$DOWNLOAD_URL"

echo "Extracting rootfs..."
if [[ "$TARBALL" == *.tar.xz ]]; then
  sudo tar -xJf "$TARBALL" -C "$ROOTFS"
else
  sudo tar -xzf "$TARBALL" -C "$ROOTFS"
fi

# Run any distro-specific postExtract commands
mapfile -t POST_CMDS < <(echo "$RECIPE" | jq -r '.postExtract[]?')
for cmd in "${POST_CMDS[@]}"; do
  if [[ -n "$cmd" ]]; then
    echo "Running postExtract: $cmd"
    sudo ROOTFS="$ROOTFS" bash -c "$cmd"
  fi
done

# For desktop variant: install Xorg fbdev + libinput + fluxbox + xterm inside aarch64 chroot
if [[ "$VARIANT" == "desktop" ]]; then
  echo "Installing pre-configured Desktop (Xorg fbdev + Fluxbox + xterm) inside rootfs..."
  sudo rm -f "$ROOTFS/etc/resolv.conf"
  printf 'nameserver 1.1.1.1\nnameserver 8.8.8.8\n' | sudo tee "$ROOTFS/etc/resolv.conf" >/dev/null

  DESKTOP_SCRIPT="$(echo "$RECIPE" | jq -r '.desktopSetup // [] | join("\n")')"
  if [[ -n "$DESKTOP_SCRIPT" ]]; then
    sudo mkdir -p "$ROOTFS/dev" "$ROOTFS/dev/pts" "$ROOTFS/proc" "$ROOTFS/sys"
    sudo mount --bind /dev "$ROOTFS/dev"
    sudo mount --bind /dev/pts "$ROOTFS/dev/pts"
    sudo mount -t proc proc "$ROOTFS/proc"
    sudo mount -t sysfs sysfs "$ROOTFS/sys"
    sudo chroot "$ROOTFS" /bin/sh -euxc "$DESKTOP_SCRIPT"
    sudo umount -lf "$ROOTFS/dev/pts" 2>/dev/null || true
    sudo umount -lf "$ROOTFS/dev" 2>/dev/null || true
    sudo umount -lf "$ROOTFS/proc" 2>/dev/null || true
    sudo umount -lf "$ROOTFS/sys" 2>/dev/null || true
  fi

  sudo mkdir -p "$ROOTFS/etc/X11/xorg.conf.d"
  sudo tee "$ROOTFS/etc/X11/xorg.conf.d/10-vmstack-fbdev.conf" >/dev/null <<'EOF_XORG'
Section "ServerFlags"
    Option "AutoAddDevices" "false"
    Option "DontVTSwitch" "true"
EndSection

Section "Device"
    Identifier "VMStack Framebuffer"
    Driver "fbdev"
    Option "fbdev" "/dev/fb0"
EndSection

Section "Screen"
    Identifier "VMStack Screen"
    Device "VMStack Framebuffer"
EndSection

Section "InputDevice"
    Identifier "VMStack Keyboard"
    Driver "libinput"
    Option "Device" "/dev/input/event0"
EndSection

Section "InputDevice"
    Identifier "VMStack Mouse"
    Driver "libinput"
    Option "Device" "/dev/input/event1"
EndSection

Section "InputDevice"
    Identifier "VMStack Tablet"
    Driver "libinput"
    Option "Device" "/dev/input/event2"
EndSection

Section "ServerLayout"
    Identifier "VMStack Layout"
    Screen "VMStack Screen"
    InputDevice "VMStack Keyboard" "CoreKeyboard"
    InputDevice "VMStack Tablet" "CorePointer"
    InputDevice "VMStack Mouse" "SendCoreEvents"
EndSection
EOF_XORG
fi

echo "Injecting Unkernel kw-distro and kw-init..."
sudo mkdir -p "$ROOTFS/usr/lib" "$ROOTFS/usr/local/sbin"
printf '%s\n' "$IMAGE_ID" | sudo tee "$ROOTFS/usr/lib/kw-distro" >/dev/null

DESKTOP_AUTOSTART=""
if [[ "$VARIANT" == "desktop" ]]; then
  DESKTOP_AUTOSTART='
export DISPLAY=:0
if [ -c /dev/fb0 ] && command -v Xorg >/dev/null 2>&1; then
  (
    mkdir -p /tmp/.X11-unix /var/log
    chmod 1777 /tmp/.X11-unix
    Xorg :0 -nolisten tcp -noreset -sharevts vt1 >/var/log/xorg.log 2>&1 &
    for _i in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20; do
      [ -S /tmp/.X11-unix/X0 ] && break
      sleep 0.5
    done
    if [ -S /tmp/.X11-unix/X0 ]; then
      if command -v fluxbox >/dev/null 2>&1; then
        fluxbox >/var/log/fluxbox.log 2>&1 &
      fi
      if command -v xterm >/dev/null 2>&1; then
        sleep 0.5
        xterm -fa "DejaVu Sans Mono" -fs 11 >/dev/null 2>&1 &
      fi
    fi
  ) &
fi'
fi

sudo tee "$ROOTFS/usr/local/sbin/kw-init" >/dev/null <<EOF
#!/bin/sh
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
export TERM=\${TERM:-xterm-256color}
export HOME=/root
[ -x /usr/lib/kw/rc ] && /usr/lib/kw/rc
if [ -x /usr/bin/kwbox ]; then
  /usr/bin/kwbox tty serve &
fi
${DESKTOP_AUTOSTART}
TARGET_SHELL="/bin/sh"
if [ -x "$SHELL_BIN" ]; then
  TARGET_SHELL="$SHELL_BIN"
elif [ -x /bin/bash ]; then
  TARGET_SHELL="/bin/bash"
fi
if [ -c /dev/hvc0 ] && command -v setsid >/dev/null 2>&1; then
  exec setsid -c "\$TARGET_SHELL" -l </dev/hvc0 >/dev/hvc0 2>&1
fi
exec "\$TARGET_SHELL" -l
EOF
sudo chmod 0755 "$ROOTFS/usr/local/sbin/kw-init"

OUT_FILE="$OUT_DIR/${IMAGE_ID}.erofs"
echo "Packing EROFS image (label: kwroot) -> $OUT_FILE"
sudo mkfs.erofs -L kwroot -z lz4hc "$OUT_FILE" "$ROOTFS" || sudo mkfs.erofs -L kwroot "$OUT_FILE"
sudo chown "$(id -u):$(id -g)" "$OUT_FILE"

SHA256="$(sha256sum "$OUT_FILE" | awk '{print $1}')"
SIZE="$(stat -c%s "$OUT_FILE")"

jq -n \
  --arg id "$IMAGE_ID" \
  --arg baseDistro "$DISTRO_ID" \
  --arg variant "$VARIANT" \
  --arg name "$DISPLAY_NAME" \
  --arg description "$DESCRIPTION" \
  --arg badge "$BADGE" \
  --arg file "${IMAGE_ID}.erofs" \
  --arg sha256 "$SHA256" \
  --argjson size "$SIZE" \
  --arg builtAt "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
  '{ id: $id, baseDistro: $baseDistro, variant: $variant, name: $name, description: $description, badge: $badge, file: $file, sha256: $sha256, size: $size, builtAt: $builtAt }' \
  > "$OUT_DIR/${IMAGE_ID}.meta.json"

echo "==> Built $OUT_FILE ($SIZE bytes, sha256=$SHA256)"
