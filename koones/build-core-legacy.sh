#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"

em++ -O3 -std=c++17 \
  core/cpu.cpp core/ppu.cpp core/apu.cpp core/cartridge.cpp core/nes.cpp \
  -o vendor/nes/nes.js \
  -sMODULARIZE=1 \
  -sEXPORT_NAME=createNesModule \
  -sALLOW_MEMORY_GROWTH=1 \
  -sEXPORTED_RUNTIME_METHODS=HEAPU8,HEAPU32,HEAPF32 \
  -sENVIRONMENT=web \
  --no-entry

echo "Núcleo compilado en vendor/nes/nes.js y vendor/nes/nes.wasm"
