#!/usr/bin/env bash
# Build prod images for a Raspberry Pi (linux/arm64) and package everything
# needed to deploy on a Pi with NO internet connection into one folder that
# can be copied onto a USB drive.
#
# Run this on a machine WITH internet access (this repo checkout).
# See DOCKER.md -> "Offline / Raspberry Pi deployment" for the full flow.

set -euo pipefail

PLATFORM="linux/arm64"
BACKEND_IMAGE="ponytyler/backend:prod"
FRONTEND_IMAGE="ponytyler/frontend:prod"
POSTGRES_IMAGE="postgres:15-alpine"

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT_DIR="${ROOT_DIR}/offline-bundle"

echo "==> Ensuring buildx has arm64 emulation available"
docker buildx inspect --bootstrap >/dev/null

echo "==> Building backend image for ${PLATFORM}"
docker buildx build --platform "${PLATFORM}" -t "${BACKEND_IMAGE}" --load \
  -f "${ROOT_DIR}/be/Dockerfile.prod" "${ROOT_DIR}/be"

echo "==> Building frontend image for ${PLATFORM}"
docker buildx build --platform "${PLATFORM}" -t "${FRONTEND_IMAGE}" --load \
  -f "${ROOT_DIR}/ui/rl/Dockerfile.prod" "${ROOT_DIR}/ui/rl"

echo "==> Pulling postgres image for ${PLATFORM}"
docker pull --platform "${PLATFORM}" "${POSTGRES_IMAGE}"

rm -rf "${OUT_DIR}"
mkdir -p "${OUT_DIR}"

echo "==> Saving images to ${OUT_DIR}/images-arm64.tar (this can take a while)"
docker save -o "${OUT_DIR}/images-arm64.tar" \
  "${BACKEND_IMAGE}" "${FRONTEND_IMAGE}" "${POSTGRES_IMAGE}"

echo "==> Copying compose file, env template, load script and update service"
cp "${ROOT_DIR}/docker-compose.prod.yml" "${OUT_DIR}/"
cp "${ROOT_DIR}/.env.example" "${OUT_DIR}/"
cp "${ROOT_DIR}/scripts/load-offline-bundle.sh" "${OUT_DIR}/"
cp "${ROOT_DIR}"/scripts/pi-update/ponytyler-update* "${OUT_DIR}/"
cp "${ROOT_DIR}/scripts/pi-update/install-update-service.sh" "${OUT_DIR}/"
chmod +x "${OUT_DIR}/load-offline-bundle.sh" "${OUT_DIR}/install-update-service.sh"

echo "==> Writing manifest.json (version + checksums, verified by the Update page)"
VERSION="$(git -C "${ROOT_DIR}" describe --tags --always --dirty 2>/dev/null || date +%Y%m%d%H%M)"
IMAGES_SHA="$(sha256sum "${OUT_DIR}/images-arm64.tar" | cut -d' ' -f1)"
COMPOSE_SHA="$(sha256sum "${OUT_DIR}/docker-compose.prod.yml" | cut -d' ' -f1)"
cat > "${OUT_DIR}/manifest.json" <<MANIFEST
{
  "version": "${VERSION}",
  "sha256": {
    "images-arm64.tar": "${IMAGES_SHA}",
    "docker-compose.prod.yml": "${COMPOSE_SHA}"
  }
}
MANIFEST

# Files at the zip's top level, ready to upload on the UI's Update page.
ZIP_FILE="${ROOT_DIR}/ponytyler-update-${VERSION}.zip"
if command -v zip >/dev/null 2>&1; then
  echo "==> Creating ${ZIP_FILE}"
  rm -f "${ZIP_FILE}"
  # -0: the image tar is already compressed; storing is much faster.
  (cd "${OUT_DIR}" && zip -q -0 "${ZIP_FILE}" ./* .env.example)
else
  echo "==> 'zip' not installed, skipping the update zip (zip the folder contents yourself)"
  ZIP_FILE=""
fi

echo
echo "Done. First install: copy the whole '${OUT_DIR}' folder to a USB drive and onto the Pi."
echo "On the Pi, cd into that folder and run: ./load-offline-bundle.sh"
if [ -n "${ZIP_FILE}" ]; then
  echo "Later updates: upload ${ZIP_FILE} on the UI's Update page."
fi
