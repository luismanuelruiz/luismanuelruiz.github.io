# FCEUmm (libretro) — procedencia

Código fuente de [libretro/libretro-fceumm](https://github.com/libretro/libretro-fceumm),
copiado en `third_party/fceumm/src` para que KooNES se pueda recompilar sin red.

- Commit: `fb919fb6fa881aaa6279b765d480220579e5c606`
- Licencia: GNU GPL v2 (ver `Copying` en esta carpeta).
- Build: `build-core.bat` / `build-core.sh` en la raíz del proyecto.
- Puente con la API de KooNES: `core-libretro/koones_libretro.c`.

El binario `vendor/nes/fceumm.js` + `vendor/nes/fceumm.wasm` es una obra
derivada de FCEUmm y se distribuye bajo GPLv2. La aplicación KooNES
(HTML, CSS y JavaScript propios) sigue bajo licencia MIT.

No se ha modificado el código de FCEUmm; el puente y los ajustes de build
están en `core-libretro/` y `build-core-libretro.py`.
