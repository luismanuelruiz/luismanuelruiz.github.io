# Licencias de KooNES

KooNES combina código propio con un núcleo de emulación de terceros.

| Componente | Licencia | Archivo |
| --- | --- | --- |
| Aplicación KooNES (`index.html`, `styles.css`, `app.js`, `library.js`, `serve.mjs`, puente y scripts) | MIT | [`LICENSE`](LICENSE) |
| Núcleo FCEUmm (libretro) y WASM derivado (`vendor/nes/fceumm.wasm`) | GNU GPL v2 | [`third_party/fceumm/Copying`](third_party/fceumm/Copying) |
| Núcleo C++ clásico (heredado, no usado por la app) | MIT | [`core/LICENSE`](core/LICENSE) |
| Tipografía Space Grotesk | SIL Open Font License | [`assets/SpaceGrotesk-OFL.txt`](assets/SpaceGrotesk-OFL.txt) |

El binario `vendor/nes/fceumm.wasm` incorpora FCEUmm y, por tanto, se
distribuye bajo GPLv2. El código fuente correspondiente está en
[`third_party/fceumm/src`](third_party/fceumm/src) y el puente en
[`core-libretro/koones_libretro.c`](core-libretro/koones_libretro.c).
