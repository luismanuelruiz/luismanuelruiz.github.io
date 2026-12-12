@echo off
setlocal
cd /d "%~dp0"

where emcc >nul 2>nul
if errorlevel 1 (
  echo No se encontro emcc.
  echo Activa Emscripten primero, por ejemplo:
  echo   call C:\ruta\emsdk\emsdk_env.bat
  exit /b 1
)

where python >nul 2>nul
if errorlevel 1 (
  echo No se encontro Python. Instala Python 3 y vuelve a intentarlo.
  exit /b 1
)

python build-core-libretro.py
if errorlevel 1 exit /b 1
