#!/usr/bin/env bash
# Start the local docker dev setup (docker-compose.yml: backend, frontend,
# PostgreSQL) and follow its logs. See DOCKER.md.
#
# Usage: ./start_dev.sh [--detach]
#   --detach, -d   start the stack and return, without following the logs
#
# Ctrl+C only stops following the logs; the containers keep running.
# Stop them with: docker compose down

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
COMPOSE_FILE="${ROOT_DIR}/docker-compose.yml"

FOLLOW_LOGS=true
case "${1:-}" in
  "") ;;
  --detach|-d) FOLLOW_LOGS=false ;;
  *) echo "Unknown option '$1' (usage: ./start_dev.sh [--detach])" >&2; exit 2 ;;
esac

if ! docker info > /dev/null 2>&1; then
  echo "Docker is not installed or its daemon is not running." >&2
  exit 1
fi

echo "==> Building and starting the dev stack"
docker compose -f "${COMPOSE_FILE}" up --build -d

cat <<'EOF'

Dev stack is starting (the first start takes a while: npm install, prisma db push):
  Frontend:     http://localhost:4200
  Backend API:  http://localhost:3000
  MQTT broker:  mqtt://localhost:3001
  PostgreSQL:   localhost:5432
EOF

if [ "${FOLLOW_LOGS}" = true ]; then
  echo
  echo "==> Following logs (Ctrl+C stops following, containers keep running)"
  docker compose -f "${COMPOSE_FILE}" logs -f
fi
