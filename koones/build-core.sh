#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"

if ! command -v emcc >/dev/null 2>&1; then
  echo "No se encontro emcc. Activa Emscripten primero:"
  echo "  source /ruta/emsdk/emsdk_env.sh"
  exit 1
fi

if command -v python3 >/dev/null 2>&1; then
  PYTHON=python3
elif command -v python >/dev/null 2>&1; then
  PYTHON=python
else
  echo "No se encontro Python 3."
  exit 1
fi

"$PYTHON" build-core-libretro.py
