# Núcleo clásico (heredado)

> **Aviso:** este núcleo C++ ya **no es el que usa KooNES**. La aplicación
> carga FCEUmm (libretro) desde `vendor/nes/fceumm.js` + `fceumm.wasm`.
> Este directorio se conserva como referencia y para poder compilar el
> núcleo clásico (`build-core-legacy.bat` / `build-core-legacy.sh`), pero
> no se incluye en la ruta de ejecución.

Código C++ del núcleo original de KooNES, basado en
[cluade-famicom-emu](https://github.com/GOROman/cluade-famicom-emu) de
GOROman (licencia MIT, incluida en `LICENSE`).

## Mappers del núcleo clásico

- 0: NROM
- 1: MMC1
- 2: UxROM
- 3: CNROM
- 4: MMC3
- 5: MMC5 (banca PRG/CHR, multiplicador, IRQ y ExRAM; audio MMC5 sin mezclar)
- 7: AxROM
- 9: MMC2 (añadido en esta copia para *Mike Tyson's Punch-Out!!*)
- 18: Jaleco SS88006
- 19: Namco 163 (banca y IRQ; audio N163 sin mezclar)
- 23/25: Konami VRC2/VRC4
- 24/26: Konami VRC6, con sus tres canales de audio de expansión
- 32: Irem G-101
- 48: Taito TC0690
- 69: Sunsoft FME-7 (audio 5B sin mezclar)
- 71: Camerica/Codemasters
- 148: Tengen/Sachen GNROM-like

`cartridge.cpp` contiene todos los mappers y el selector de iNES. El
núcleo compilado de este directorio se escribiría en `vendor/nes/nes.js`
y `vendor/nes/nes.wasm`, que la aplicación ya no carga.

## Compilar el núcleo clásico

Se necesita [Emscripten](https://emscripten.org/docs/getting_started/downloads.html)
con `em++` disponible. Con el SDK activado (`emsdk_env.bat` /
`source emsdk_env.sh`):

```bat
build-core-legacy.bat
```

o, en Unix:

```bash
./build-core-legacy.sh
```

La compilación de referencia se hizo con Emscripten 7.0.5:

```bash
em++ -O3 -std=c++17 \
  core/cpu.cpp core/ppu.cpp core/apu.cpp core/cartridge.cpp core/nes.cpp \
  -o vendor/nes/nes.js \
  -sMODULARIZE=1 \
  -sEXPORT_NAME=createNesModule \
  -sALLOW_MEMORY_GROWTH=1 \
  -sEXPORTED_RUNTIME_METHODS=HEAPU8,HEAPU32,HEAPF32 \
  -sENVIRONMENT=web \
  --no-entry
```

El núcleo clásico incluye estado de guardado para MMC2 y VRC6. El audio de
expansión VRC6 se mezcla con el APU 2A03 a través de `expansionGain()`.
