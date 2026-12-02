#!/usr/bin/env bash
# Tests for start_dev.sh. A stub `docker` on the PATH records its calls.
# Usage: scripts/start_dev.test.sh

set -uo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SCRIPT="${ROOT_DIR}/start_dev.sh"
WORK_DIR="$(mktemp -d)"
trap 'rm -rf "${WORK_DIR}"' EXIT

FAILURES=0
CASES=0

# Creates a stub docker; $1 = exit code of `docker info` (daemon reachable?)
make_stub() {
  mkdir -p "${WORK_DIR}/bin"
  : > "${WORK_DIR}/calls"
  cat > "${WORK_DIR}/bin/docker" <<EOF
#!/usr/bin/env bash
echo "\$*" >> "${WORK_DIR}/calls"
[ "\$1" = "info" ] && exit ${1:-0}
exit 0
EOF
  chmod +x "${WORK_DIR}/bin/docker"
}

run_script() {
  PATH="${WORK_DIR}/bin:${PATH}" bash "${SCRIPT}" "$@" > "${WORK_DIR}/out" 2>&1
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

CURRENT="builds and starts the dev stack from the repo's docker-compose.yml"
make_stub 0; run_script --detach
check calls_contain "compose -f ${ROOT_DIR}/docker-compose.yml up --build -d"
check test "${STATUS}" -eq 0

CURRENT="works from any directory"
make_stub 0; (cd "${WORK_DIR}" && PATH="${WORK_DIR}/bin:${PATH}" bash "${SCRIPT}" --detach > "${WORK_DIR}/out" 2>&1)
check calls_contain "compose -f ${ROOT_DIR}/docker-compose.yml up --build -d"

CURRENT="prints the dev URLs"
make_stub 0; run_script --detach
check output_contains "http://localhost:4200"
check output_contains "http://localhost:3000"

CURRENT="follows the logs by default"
make_stub 0; run_script
check calls_contain "compose -f ${ROOT_DIR}/docker-compose.yml logs -f"

CURRENT="does not follow the logs with --detach"
make_stub 0; run_script --detach
check calls_dont_contain "logs"

CURRENT="fails with a hint when the docker daemon is not reachable"
make_stub 1; run_script --detach
check test "${STATUS}" -ne 0
check output_contains "Docker"
check calls_dont_contain "up"

CURRENT="rejects unknown options"
make_stub 0; run_script --bogus
check test "${STATUS}" -eq 2
check calls_dont_contain "up"

if [ "${FAILURES}" -ne 0 ]; then
  echo "${FAILURES} of ${CASES} checks failed"
  exit 1
fi
echo "All ${CASES} checks passed"
