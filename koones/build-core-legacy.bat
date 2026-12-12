@echo off
setlocal
cd /d "%~dp0"

echo Aviso: compilando el nucleo CLASICO (heredado). La app usa FCEUmm.
echo Para recompilar FCEUmm usa build-core.bat.

where em++ >nul 2>nul
if errorlevel 1 (
  echo No se encontro em++.
  echo Activa Emscripten primero, por ejemplo:
  echo   call C:\ruta\emsdk\emsdk_env.bat
  exit /b 1
)

em++ -O3 -std=c++17 core\cpu.cpp core\ppu.cpp core\apu.cpp core\cartridge.cpp core\nes.cpp ^
  -o vendor\nes\nes.js ^
  -sMODULARIZE=1 ^
  -sEXPORT_NAME=createNesModule ^
  -sALLOW_MEMORY_GROWTH=1 ^
  -sEXPORTED_RUNTIME_METHODS=HEAPU8,HEAPU32,HEAPF32 ^
  -sENVIRONMENT=web ^
  --no-entry

if errorlevel 1 exit /b 1
echo Nucleo clasico compilado en vendor\nes\nes.js y vendor\nes\nes.wasm
echo Recuerda: la aplicacion carga vendor\nes\fceumm.js, no este nucleo.
