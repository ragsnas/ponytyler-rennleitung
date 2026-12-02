#!/usr/bin/env bash
# Tests for scripts/pi-update/install-update-service.sh. A stub `systemctl` on
# the PATH records its calls; units are written to a temp dir, not /etc.
# Usage: scripts/pi-update.test.sh

set -uo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
UNIT_SRC="${ROOT_DIR}/scripts/pi-update"
SCRIPT="${UNIT_SRC}/install-update-service.sh"
WORK_DIR="$(mktemp -d)"
trap 'rm -rf "${WORK_DIR}"' EXIT

FAILURES=0
CASES=0

STACK_DIR="${WORK_DIR}/stack with space"
SYSTEMD_DIR="${WORK_DIR}/systemd"

setup() {
  rm -rf "${WORK_DIR}/bin" "${STACK_DIR}" "${SYSTEMD_DIR}"
  mkdir -p "${WORK_DIR}/bin" "${STACK_DIR}" "${SYSTEMD_DIR}"
  : > "${WORK_DIR}/calls"
  cat > "${WORK_DIR}/bin/systemctl" <<EOF
#!/usr/bin/env bash
echo "\$*" >> "${WORK_DIR}/calls"
exit 0
EOF
  chmod +x "${WORK_DIR}/bin/systemctl"
}

run_script() {
  PATH="${WORK_DIR}/bin:${PATH}" ALLOW_NON_ROOT=1 SYSTEMD_DIR="${SYSTEMD_DIR}" \
    bash "${SCRIPT}" "$@" > "${WORK_DIR}/out" 2>&1
  STATUS=$?
}

check() {
  CASES=$((CASES + 1))
  if ! "$@"; then
    FAILURES=$((FAILURES + 1))
    echo "FAIL: ${CURRENT}"
  fi
}

calls_contain() { grep -qxF -- "$1" "${WORK_DIR}/calls"; }
calls_dont_contain() { ! grep -qF -- "$1" "${WORK_DIR}/calls"; }
output_contains() { grep -qF -- "$1" "${WORK_DIR}/out"; }
unit_contains() { grep -qF -- "$2" "${SYSTEMD_DIR}/$1"; }
unit_lacks() { ! grep -qF -- "$2" "${SYSTEMD_DIR}/$1"; }

UNITS="ponytyler-update.path ponytyler-update-reboot.service ponytyler-update-install.service"

CURRENT="installs all three units"
setup; run_script "${STACK_DIR}"
check test "${STATUS}" -eq 0
for unit in ${UNITS}; do check test -f "${SYSTEMD_DIR}/${unit}"; done

CURRENT="substitutes the stack dir into every unit (even with spaces)"
for unit in ${UNITS}; do
  check unit_lacks "${unit}" "@STACK_DIR@"
done
check unit_contains ponytyler-update.path "PathExists=${STACK_DIR}/updates/pending/READY"
check unit_contains ponytyler-update-install.service "${STACK_DIR}/updates/pending/install.sh"

CURRENT="install unit only runs after the reboot handshake and after docker"
check unit_contains ponytyler-update-install.service "ConditionPathExists=${STACK_DIR}/updates/pending/REBOOTING"
check unit_contains ponytyler-update-install.service "After=docker.service"
check unit_contains ponytyler-update-install.service "WantedBy=multi-user.target"

CURRENT="reboot unit hands READY over to REBOOTING before rebooting"
check unit_contains ponytyler-update-reboot.service "updates/pending/REBOOTING"
check unit_contains ponytyler-update-reboot.service "systemctl --no-block reboot"

CURRENT="creates the updates dir the backend container mounts"
check test -d "${STACK_DIR}/updates"

CURRENT="reloads systemd and enables the path + install units"
check calls_contain "daemon-reload"
check calls_contain "enable --now ponytyler-update.path"
check calls_contain "enable ponytyler-update-install.service"

CURRENT="is idempotent"
run_script "${STACK_DIR}"
check test "${STATUS}" -eq 0

CURRENT="fails without a stack dir argument"
setup; run_script
check test "${STATUS}" -ne 0
check output_contains "Usage"
check calls_dont_contain "enable"

CURRENT="fails when the stack dir does not exist"
setup; run_script "${WORK_DIR}/missing"
check test "${STATUS}" -ne 0
check calls_dont_contain "enable"

CURRENT="refuses to run as non-root unless told otherwise"
setup
PATH="${WORK_DIR}/bin:${PATH}" SYSTEMD_DIR="${SYSTEMD_DIR}" bash "${SCRIPT}" "${STACK_DIR}" > "${WORK_DIR}/out" 2>&1
STATUS=$?
if [ "$(id -u)" -ne 0 ]; then
  check test "${STATUS}" -ne 0
  check output_contains "root"
fi

if [ "${FAILURES}" -ne 0 ]; then
  echo "${FAILURES} of ${CASES} checks failed"
  exit 1
fi
echo "All ${CASES} checks passed"
