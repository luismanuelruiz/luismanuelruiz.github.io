#!/usr/bin/env python3
"""Build the FCEUmm libretro core + the KooNES nes_* bridge as one WASM.

Run with Emscripten active (emcc/em++ on PATH).  Output:
  vendor/nes/fceumm.js
  vendor/nes/fceumm.wasm
"""
from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SRC = Path(os.environ.get("FCEUMM_SRC", str(ROOT / "third_party" / "fceumm" / "src")).strip())
OUT = ROOT / "vendor" / "nes"
OBJ = ROOT / ".build" / "fceumm-obj"
SHIM = ROOT / "core-libretro" / "koones_libretro.c"

COMMON = SRC / "drivers" / "libretro" / "libretro-common"

DEFINES = [
    "-D__LIBRETRO__",
    "-DPATH_MAX=1024",
    "-DFCEU_VERSION_NUMERIC=9900",
    "-DFRONTEND_SUPPORTS_RGB888",
    "-DSTATIC_LINKING",
]

INCLUDES = [
    f"-I{SRC / 'drivers' / 'libretro'}",
    f"-I{COMMON / 'include'}",
    f"-I{SRC}",
    f"-I{SRC / 'input'}",
    f"-I{SRC / 'boards'}",
]

CFLAGS = [
    "-O3",
    "-std=gnu11",
    "-fno-strict-aliasing",
    "-Wno-write-strings",
    "-Wno-sign-compare",
    "-Wno-undef",
    "-Wno-missing-prototypes",
    "-Wno-unused-function",
    "-Wno-unused-variable",
] + DEFINES + INCLUDES

ROOT_SOURCES = [
    "cart.c",
    "cheat.c",
    "crc32.c",
    "fceu-endian.c",
    "fceu-memory.c",
    "fceu.c",
    "fds.c",
    "fds_apu.c",
    "file.c",
    "filter.c",
    "general.c",
    "input.c",
    "md5.c",
    "nsf.c",
    "palette.c",
    "ppu.c",
    "sound.c",
    "state.c",
    "video.c",
    "vsuni.c",
    "ines.c",
    "unif.c",
    "x6502.c",
]

DRIVER_SOURCES = [
    SRC / "drivers" / "libretro" / "libretro.c",
    SRC / "drivers" / "libretro" / "libretro_dipswitch.c",
]

COMMON_SOURCES = [
    "compat/compat_posix_string.c",
    "compat/compat_snprintf.c",
    "compat/compat_strcasestr.c",
    "compat/compat_strl.c",
    "compat/fopen_utf8.c",
    "encodings/encoding_utf.c",
    "file/file_path.c",
    "file/file_path_io.c",
    "streams/file_stream.c",
    "streams/file_stream_transforms.c",
    "string/stdstring.c",
    "time/rtime.c",
    "vfs/vfs_implementation.c",
]


def sources() -> list[Path]:
    result: list[Path] = []
    for d in (SRC / "boards", SRC / "input"):
        result.extend(sorted(p for p in d.glob("*.c")))
    result.extend(SRC / name for name in ROOT_SOURCES)
    result.extend(DRIVER_SOURCES)
    result.extend(COMMON / name for name in COMMON_SOURCES)
    result.append(SHIM)
    missing = [str(p) for p in result if not p.exists()]
    if missing:
        sys.exit("Faltan archivos fuente:\n" + "\n".join(missing))
    return result


def run(cmd: list[str]) -> None:
    print(" ".join(str(c) for c in cmd))
    subprocess.run([str(c) for c in cmd], check=True)


def main() -> int:
    if not SRC.exists():
        sys.exit(
            f"No se encuentra el codigo de FCEUmm en {SRC}.\n"
            "Clona libretro/libretro-fceumm en third_party/fceumm o define FCEUMM_SRC."
        )
    if not (ROOT / "vendor" / "nes").exists():
        (ROOT / "vendor" / "nes").mkdir(parents=True)
    OBJ.mkdir(parents=True, exist_ok=True)

    objs: list[Path] = []
    shim_obj: Path | None = None
    for index, src in enumerate(sources()):
        obj = OBJ / f"{index:03d}-{src.stem}.o"
        if src.resolve() == SHIM.resolve():
            shim_obj = obj
        else:
            objs.append(obj)
        if obj.exists() and obj.stat().st_mtime >= src.stat().st_mtime:
            continue
        run(["emcc", *CFLAGS, "-c", src, "-o", obj])

    if shim_obj is None:
        sys.exit("No se encontro el puente core-libretro/koones_libretro.c")

    # Windows caps a command line at ~32k characters and the core has 500+
    # objects, so pack them into a static library in small batches first.
    lib = OBJ / "libfceumm.a"
    if lib.exists():
        lib.unlink()
    batch: list[Path] = []
    for obj in objs:
        batch.append(obj)
        if len(batch) >= 40:
            run(["emar", "q", lib, *batch])
            batch = []
    if batch:
        run(["emar", "q", lib, *batch])
    run(["emar", "s", lib])

    link = [
        "emcc",
        "-O3",
        shim_obj,
        lib,
        "-o",
        OUT / "fceumm.js",
        "-sMODULARIZE=1",
        "-sEXPORT_NAME=createNesModule",
        "-sALLOW_MEMORY_GROWTH=1",
        "-sEXPORTED_RUNTIME_METHODS=HEAPU8,HEAPU32,HEAPF32",
        "-sENVIRONMENT=web",
        "-sASSERTIONS=0",
        "--no-entry",
    ]
    run(link)
    print("Nucleo FCEUmm compilado en vendor/nes/fceumm.js y vendor/nes/fceumm.wasm")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
