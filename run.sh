#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
export NEXT_TELEMETRY_DISABLED=1
# A local checkout also works on machines with a read-only home directory.
if [[ ! -w "$HOME" ]]; then
  export UV_CACHE_DIR="${UV_CACHE_DIR:-$PWD/.cache/uv}"
  export npm_config_cache="${npm_config_cache:-$PWD/.cache/npm}"
fi

install_backend() {
  local ready=.venv/.ready
  if [[ -x .venv/bin/python && "$ready" -nt backend/requirements.txt && "$ready" -nt backend/requirements-dev.txt ]]; then
    return
  fi
  if command -v uv >/dev/null; then
    [[ -x .venv/bin/python ]] || uv venv --python "${PYTHON:-python3}" .venv
    uv pip install --python .venv/bin/python -r backend/requirements-dev.txt
  else
    "${PYTHON:-python3}" -m venv .venv
    .venv/bin/python -m pip install -r backend/requirements-dev.txt
  fi
  touch "$ready"
}

install_frontend() {
  local ready=frontend/node_modules/.ready
  if [[ ! -x frontend/node_modules/.bin/next || ! "$ready" -nt frontend/package-lock.json || ! "$ready" -nt frontend/package.json ]]; then
    (cd frontend && npm ci --no-fund --no-audit)
    touch "$ready"
  fi
}

case "${1:-dev}" in
  dev) install_backend; install_frontend; exec .venv/bin/python scripts/dev.py ;;
  install) install_backend; install_frontend ;;
  eval) install_backend; cd backend; exec ../.venv/bin/python -m app.evaluate ;;
  *) echo "Usage: ./run.sh [dev|install|eval]" >&2; exit 2 ;;
esac
