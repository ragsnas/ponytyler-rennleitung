#!/usr/bin/env bash
# One-time setup ON THE RASPBERRY PI: installs the systemd units that let the
# UI's "Update" page install a new offline bundle and reboot the Pi.
#
#   sudo ./install-update-service.sh <stack-dir>
#
# <stack-dir> is the folder that holds docker-compose.prod.yml and .env (the
# folder load-offline-bundle.sh runs from). The backend container mounts
# <stack-dir>/updates, see docker-compose.prod.yml.

set -euo pipefail
# bash 5.2 treats '&' specially in ${var//a/b} replacements; paths may contain it.
shopt -u patsub_replacement 2>/dev/null || true

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SYSTEMD_DIR="${SYSTEMD_DIR:-/etc/systemd/system}"
UNITS=(ponytyler-update.path ponytyler-update-reboot.service ponytyler-update-install.service)

if [ $# -ne 1 ]; then
  echo "Usage: sudo $0 <stack-dir>" >&2
  exit 2
fi
if [ ! -d "$1" ]; then
  echo "Stack directory not found: $1" >&2
  exit 1
fi
if [ "$(id -u)" -ne 0 ] && [ -z "${ALLOW_NON_ROOT:-}" ]; then
  echo "This script must run as root (use sudo)." >&2
  exit 1
fi

STACK_DIR="$(cd "$1" && pwd)"
mkdir -p "${STACK_DIR}/updates"

for unit in "${UNITS[@]}"; do
  content="$(cat "${DIR}/${unit}")"
  printf '%s\n' "${content//@STACK_DIR@/${STACK_DIR}}" > "${SYSTEMD_DIR}/${unit}"
done

systemctl daemon-reload
systemctl enable --now ponytyler-update.path
systemctl enable ponytyler-update-install.service

echo "Update service installed. Updates can now be uploaded on the UI's Update page."
