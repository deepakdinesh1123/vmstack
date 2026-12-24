#!/usr/bin/env bash
set -euo pipefail

# Builds a single Unkernel-compatible kwroot EROFS image from distros/recipes.json.
# Usage: ./scripts/build-distro-image.sh <distro-id> <output-dir>
# Requires: jq, curl, tar, xz-utils, erofs-utils (mkfs.erofs), sha256sum

DISTRO_ID="${1:?Usage: $0 <distro-id> <output-dir>}"
OUT_DIR="${2:?Usage: $0 <distro-id> <output-dir>}"
RECIPES_FILE="${RECIPES_FILE:-distros/recipes.json}"

mkdir -p "$OUT_DIR"

RECIPE="$(jq -cer --arg id "$DISTRO_ID" '.distros[] | select(.id == $id)' "$RECIPES_FILE")"
NAME="$(echo "$RECIPE" | jq -r '.name')"
DESCRIPTION="$(echo "$RECIPE" | jq -r '.description')"
BADGE="$(echo "$RECIPE" | jq -r '.badge // ""')"
SHELL_BIN="$(echo "$RECIPE" | jq -r '.shell // "/bin/bash"')"
SOURCE_KIND="$(echo "$RECIPE" | jq -r '.source.kind')"

WORK_DIR="$(mktemp -d)"
trap 'sudo rm -rf "$WORK_DIR"' EXIT
ROOTFS="$WORK_DIR/rootfs"
mkdir -p "$ROOTFS"

echo "==> Building distro: $NAME ($DISTRO_ID)"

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
    # Try fallback URLs if LXC index did not return a match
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

echo "Injecting Unkernel kw-distro and kw-init..."
sudo mkdir -p "$ROOTFS/usr/lib" "$ROOTFS/usr/local/sbin"
printf '%s\n' "$DISTRO_ID" | sudo tee "$ROOTFS/usr/lib/kw-distro" >/dev/null

sudo tee "$ROOTFS/usr/local/sbin/kw-init" >/dev/null <<EOF
#!/bin/sh
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
export TERM=\${TERM:-xterm-256color}
export HOME=/root
[ -x /usr/lib/kw/rc ] && /usr/lib/kw/rc
if [ -x /usr/bin/kwbox ]; then
  /usr/bin/kwbox tty serve &
fi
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

# Run any distro-specific postExtract commands
mapfile -t POST_CMDS < <(echo "$RECIPE" | jq -r '.postExtract[]?')
for cmd in "${POST_CMDS[@]}"; do
  if [[ -n "$cmd" ]]; then
    echo "Running postExtract: $cmd"
    sudo ROOTFS="$ROOTFS" bash -c "$cmd"
  fi
done

OUT_FILE="$OUT_DIR/${DISTRO_ID}.erofs"
echo "Packing EROFS image (label: kwroot) -> $OUT_FILE"
sudo mkfs.erofs -L kwroot -z lz4hc "$OUT_FILE" "$ROOTFS" || sudo mkfs.erofs -L kwroot "$OUT_FILE"
sudo chown "$(id -u):$(id -g)" "$OUT_FILE"

SHA256="$(sha256sum "$OUT_FILE" | awk '{print $1}')"
SIZE="$(stat -c%s "$OUT_FILE")"

# Write per-distro metadata JSON for manifest aggregation
jq -n \
  --arg id "$DISTRO_ID" \
  --arg name "$NAME" \
  --arg description "$DESCRIPTION" \
  --arg badge "$BADGE" \
  --arg file "${DISTRO_ID}.erofs" \
  --arg sha256 "$SHA256" \
  --argjson size "$SIZE" \
  --arg builtAt "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
  '{ id: $id, name: $name, description: $description, badge: $badge, file: $file, sha256: $sha256, size: $size, builtAt: $builtAt }' \
  > "$OUT_DIR/${DISTRO_ID}.meta.json"

echo "==> Built $OUT_FILE ($SIZE bytes, sha256=$SHA256)"
