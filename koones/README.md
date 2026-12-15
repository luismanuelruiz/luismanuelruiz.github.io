# KooNES

**Tu consola de 8 bits, en el navegador.**

KooNES es un emulador de NES que carga tus ROMs `.nes` de forma local, las ejecuta con WebAssembly y no envía ningún archivo a un servidor. La interfaz está en español y está pensada para escritorio, tablet y móvil.

> **KooNES no incluye ROMs.** Usa únicamente copias que tengas derecho a utilizar.

## Qué incluye

- Núcleo de emulación [FCEUmm (libretro)](https://github.com/libretro/libretro-fceumm) compilado a WebAssembly. FCEUmm es GPLv2; el código propio de KooNES sigue siendo MIT.
- CPU 6502, PPU, APU y audio de expansión (VRC6, VRC7, MMC5, Namco 163, Sunsoft 5B) con la precisión de FCEUmm.
- Todos los mappers de la colección (0–5, 7, 9, 18, 19, 23–26, 32, 48, 69, 71 y 148) y muchos otros soportados por FCEUmm.
- Carga de ROM con botón o arrastrando el archivo a la página.
- **Biblioteca de juegos**: descarga la colección Best NES Games (134 juegos, ZIP de 16 MB) desde archive.org y elige uno de la lista; también puedes abrir cualquier ZIP local.
- **Modo sin conexión**: un service worker guarda la aplicación y el núcleo WASM, y la colección se conserva en IndexedDB para jugar en un avión o sin datos.
- Teclado, mando USB/Bluetooth (Gamepad API) y controles táctiles.
- Remapeo de botones del mando y vibración opcional con prueba, desde **Ajustes → Mando**.
- Pausa, reinicio, captura de pantalla, pantalla completa, volumen y filtro CRT.
- Guardado automático de SRAM con batería y guardado/carga de estados en `localStorage`.
- Mejora progresiva: `<dialog>` con cierre nativo, View Transitions, `@starting-style`, `oklch()`, container queries, `prefers-reduced-motion` y `prefers-contrast`.

## Cómo ejecutarlo

Necesitas Node.js 18 o superior. No hay dependencias que instalar.

```bash
npm start
```

Abre [http://localhost:5173](http://localhost:5173) en el navegador.

También puedes ejecutar el servidor directamente:

```bash
node serve.mjs
```

El servidor solo sirve archivos estáticos del proyecto. No sube, procesa ni almacena ROMs.

### Abrir en el móvil

1. Conecta el móvil a la **misma Wi-Fi** que el ordenador.
2. Ejecuta `npm start`. El servidor imprime una dirección como `http://192.168.1.216:5173/`.
3. Abre esa dirección en el navegador del móvil.
4. Si no carga, permite Node.js en el **firewall de Windows** para redes privadas.

En el móvil aparecen automáticamente los controles táctiles (cruceta, A, B, Start y Select). El diseño se adapta a pantallas de 320 px en adelante y mantiene el nombre del juego y los controles visibles.

> El service worker y la instalación como PWA necesitan **HTTPS** o `localhost`. Por `http://192.168...` la app funciona, pero el modo sin conexión no se activa en el móvil. Para jugar offline en el teléfono, publica KooNES con HTTPS.

## Compilar el núcleo

El WASM ya está incluido en `vendor/nes/`. Para recompilarlo hace falta
[Emscripten](https://emscripten.org/docs/getting_started/downloads.html)
con `emcc` en el `PATH` y Python 3:

```bat
call C:\ruta\emsdk\emsdk_env.bat
build-core.bat
```

```bash
source /ruta/emsdk/emsdk_env.sh
./build-core.sh
```

`build-core.bat` y `build-core.sh` ejecutan `build-core-libretro.py`, que
compila el código de `third_party/fceumm/src` junto con el puente
`core-libretro/koones_libretro.c` y escribe `vendor/nes/fceumm.js` +
`vendor/nes/fceumm.wasm`. La primera compilación tarda unos minutos porque
FCEUmm tiene cientos de archivos; las siguientes reaprovechan `.build/`.

El núcleo C++ original está en `core/` como referencia heredada y se puede
compilar con `build-core-legacy.bat` / `build-core-legacy.sh`, pero la
aplicación ya no lo carga.

## Cómo jugar

1. Pulsa **Cargar ROM .nes** (o arrastra el archivo a la zona de carga).
2. Espera a que aparezca la pantalla del juego.
3. Juega con el teclado, un mando USB o los controles táctiles.

## Biblioteca y colección ZIP

Pulsa **Biblioteca** en la cabecera o **Explorar** en la portada. Desde ahí puedes:

- **Descargar la colección Best NES Games** (134 juegos, ~16 MB) desde archive.org. El servidor local de KooNES hace de proxy para evitar el bloqueo CORS de archive.org y transmite el ZIP al navegador; no lo guarda en disco.
- **Abrir un ZIP local** que ya tengas descargado. El ZIP se lee en el navegador, se indexa y se extrae cada ROM bajo demanda.
- **Buscar** por título o categoría y elegir un juego de la lista. Las categorías del ZIP (Adventure, Mega Man, Super Mario, etc.) se conservan.

La colección se guarda automáticamente en el almacenamiento local del navegador (IndexedDB) para sobrevivir a recargas y funcionar sin conexión. Puedes borrar esa copia desde el panel de la biblioteca. El botón **Ver origen** abre el archivo original en archive.org para descargarlo manualmente.

> KooNES no aloja ni distribuye ROMs. La colección es un archivo de terceros alojado en archive.org; úsala solo si tienes derecho a ello.

### Si usas otro servidor estático

El endpoint `/api/collection` solo existe en `serve.mjs`. Si publicas la carpeta en un host estático, la descarga automática no estará disponible; descarga el ZIP desde el enlace de origen y usa **Abrir ZIP**. La biblioteca y la extracción local funcionan igual, y el ZIP que abras también se guardará para usarlo sin conexión.

## Jugar sin conexión (avión, metro, sin datos)

KooNES está preparado para funcionar como una aplicación offline:

1. Abre la app una vez con conexión.
2. Entra en **Biblioteca** y pulsa **Descargar colección** (o abre tu ZIP). Al terminar, verás **Copia guardada. Podrás jugar sin conexión.**
3. Cuando quieras jugar sin red, vuelve a abrir la misma dirección. El service worker sirve la interfaz y el núcleo desde la caché, y la colección se carga desde IndexedDB.
4. Elige un juego de la biblioteca o carga un `.nes` local con **Cargar ROM**.

También puedes instalar la app desde el menú del navegador (**Instalar KooNES** / **Añadir a pantalla de inicio**) para abrirla como una app independiente.

Notas:

- La primera descarga de la colección necesita internet; después ya no.
- El service worker solo se activa en **HTTPS** o en **localhost**. Si abres la app desde otro dispositivo con `http://IP:5173`, podrás jugar con la colección descargada mientras el servidor esté encendido, pero el modo offline del navegador no se activará.
- En un servidor local (`npm start`), el servidor debe seguir ejecutándose. La copia de la colección y las ROMs funcionan sin internet.
- Si abres el proyecto con `file://`, el service worker no puede activarse. Usa `npm start` o la versión publicada.
- Para liberar espacio, abre **Biblioteca → Colección cargada** y pulsa **Borrar** en la tarjeta de copia sin conexión.
- Si actualizas los archivos de la app, sube `CACHE_NAME` en `sw.js` para invalidar la caché anterior.

### Teclado

| NES | Tecla |
| --- | --- |
| Cruceta | Flechas |
| B | `Z` |
| A | `X` |
| Start | `Enter` |
| Select | `Mayús` |
| Pausa / reanudar | `Espacio` |
| Reiniciar | `R` |
| Pantalla completa | `F` |
| Silenciar | `M` |

### Mando

Se detecta automáticamente cualquier mando compatible con la Gamepad API. La distribución estándar mapea A al botón derecho/superior, B al inferior/izquierdo, Start, Select y la cruceta.

**Dos jugadores:** conecta dos mandos. El primero controla al **Jugador 1** y el segundo al **Jugador 2**. En *Super Mario Bros.* elige **2 PLAYER GAME** para jugar por turnos; si quieres jugar a la vez, usa **Super Mario Bros. - Two Player** de la biblioteca. La asignación de botones se aplica a ambos mandos.

En **Ajustes → Mando** puedes:

- Ver y cambiar la asignación de **A, B, Select, Start y las cuatro direcciones**. Pulsa **Cambiar** y después el botón del mando que quieras usar.
- Activar o desactivar el **stick izquierdo** como cruceta adicional.
- Activar **vibración al pulsar** A, B, Start o Select, y probarla con **Probar vibración**.
- Restablecer la asignación predeterminada.
- Si tu mando sale como **Jugador 2** (el navegador lo lista después de otro mando o de una entrada fantasma), pulsa **Intercambiar jugadores** para pasarlo a **Jugador 1**. La elección se recuerda entre sesiones, y un único mando conectado siempre es el Jugador 1.

La configuración se guarda en `localStorage` y se mantiene entre sesiones. La NES original no tenía vibración: KooNES ofrece un pulso corto de confirmación, no una emulación de force feedback basada en el juego.

### Móvil

Los controles táctiles aparecen en pantallas táctiles y en ventanas estrechas. La cruceta permite deslizar el dedo entre direcciones y los botones A/B admiten pulsaciones simultáneas.

## Compatibilidad de ROMs

KooNES acepta imágenes iNES y NES 2.0 de hasta 4 MB con cabecera `NES\x1A`. El núcleo FCEUmm cubre los mappers de la colección (0–5, 7, 9, 18, 19, 23–26, 32, 48, 69, 71 y 148) y muchos más, además del audio de expansión de VRC6, VRC7, MMC5, Namco 163 y Sunsoft 5B. Los juegos de la biblioteca probados (incluidos Pizza Pop!, Perman, Micro Machines y Tetris Tengen) arrancan correctamente.

Si un juego usa SRAM con batería, se guarda automáticamente cada cinco segundos y al salir de la página. El estado completo de la partida se puede guardar y recuperar desde **Ajustes → Partida**.

## Buenas prácticas web modernas

La interfaz se apoya en la plataforma en lugar de recrearla con JavaScript:

- HTML semántico con `header`, `main`, `footer`, landmarks, un solo `h1` por vista y una `dl` real para la tabla de teclas.
- `<dialog>` nativo para ayuda y ajustes, con foco atrapado, cierre con `Esc`, `closedby="any"` cuando está disponible y botones de cierre visibles.
- View Transitions para conectar la consola del inicio con la pantalla del juego; si el navegador no las soporta o el usuario prefiere movimiento reducido, el cambio es instantáneo y el foco se mueve igualmente a la nueva vista.
- Entrada y salida de diálogos con `@starting-style`, `transition-behavior: allow-discrete` y `overlay`, con una salida más corta en `prefers-reduced-motion`.
- Tokens en `oklch()`, tipografía fluida con `clamp()`, container queries para la ilustración de la consola, propiedades lógicas y `text-wrap: balance/pretty`.
- `color-scheme`, `accent-color`, `prefers-contrast`, `prefers-reduced-transparency` y objetivos táctiles de al menos 48 px.
- JavaScript con detección de capacidades, listeners en lugar de atributos `on*`, `textContent` para datos de archivos y regiones `role="status"` para anuncios accesibles.
- AudioWorklet como primera opción y `ScriptProcessorNode` como fallback responsable si el worklet no está disponible a tiempo.
- Manifest e iconos para instalar la app, y un service worker con precache del shell y del núcleo para arrancar sin conexión.

## Privacidad

- La ROM se lee con `File.arrayBuffer()` en tu navegador.
- El emulador no incluye analítica ni llamadas a servicios externos.
- Las partidas y preferencias se guardan en `localStorage` de tu navegador.
- La descarga de la colección solo ocurre cuando pulsas **Descargar colección**. El servidor local la retransmite desde archive.org y el navegador la guarda en IndexedDB para uso sin conexión; no se escribe en el disco del proyecto.
- El service worker guarda una copia de la interfaz y del núcleo en la caché del navegador para abrir la app sin red.
- La opción de desarrollo `?rom=<URL>` solo se usa si tú la añades a la URL.

## Estructura

```text
index.html              Interfaz en español
styles.css              Diseño, tokens, responsive y movimiento reducido
app.js                  Carga de ROM, audio, entrada, guardado, biblioteca y bucle
library.js              Lector ZIP + extracción bajo demanda con DecompressionStream
offline.js              Colección persistida en IndexedDB para uso sin conexión
sw.js                   Service worker: shell y núcleo en caché
serve.mjs               Servidor estático local y proxy de la colección
core-libretro/          Puente entre la API nes_* y el núcleo libretro
third_party/fceumm/     Código fuente de FCEUmm (GPLv2) y su procedencia
build-core-libretro.py  Compilación del puente + FCEUmm a WebAssembly
build-core.bat/.sh      Atajos para recompilar el núcleo FCEUmm
core/                   Núcleo C++ clásico, conservado como referencia
vendor/nes/fceumm.js    Núcleo FCEUmm compilado (GPLv2)
vendor/nes/fceumm.wasm  CPU, PPU, APU y mappers empaquetados
vendor/nes/audio-worklet.js
```

## Detalles técnicos

- El canvas interno es de `256 × 240` y se escala con `image-rendering: pixelated`; el contenedor mantiene la relación 4:3.
- El bucle consume ciclos de CPU según el tiempo transcurrido, con un límite para evitar saltos tras una pestaña en segundo plano.
- El audio se entrega al `AudioWorklet` en bloques intercalados L/R y tiene un fallback a `ScriptProcessorNode` en contextos no seguros.
- La interfaz usa `document.startViewTransition()` para conectar la pantalla de la consola del inicio con la pantalla del juego, con un fallback instantáneo si el navegador no lo soporta.
- Los diálogos usan `<dialog>` nativo, foco atrapado y cierre con `Esc`; los botones tienen nombres accesibles y estados `aria-pressed`.
- La biblioteca lee el directorio central del ZIP una sola vez y extrae cada ROM bajo demanda con `DecompressionStream('deflate-raw')`, sin cargar las 134 ROMs descomprimidas a la vez.
- La colección se descarga con `fetch`, se sigue el progreso con `ReadableStream` y se puede cancelar con `AbortController`.
- `sw.js` precachea el shell y el núcleo WASM; las navegaciones usan red primero y caché como respaldo. La colección no se cachea en el service worker para no duplicar 16 MB: se guarda en IndexedDB desde `offline.js` y se restaura al arrancar.
- El puente `core-libretro/koones_libretro.c` implementa la API `nes_*` que usa `app.js` sobre las funciones libretro de FCEUmm (`retro_init`, `retro_load_game`, `retro_run`, `retro_serialize`…). Así el resto de la aplicación no depende del núcleo concreto.
- FCEUmm lee el ROM desde memoria a través de `RETRO_ENVIRONMENT_GET_GAME_INFO_EXT`; el puente mantiene el buffer y los datos de `SRAM` y estados.
- El audio de FCEUmm se entrega a 44,1 kHz (o a la frecuencia del `AudioContext`) en enteros de 16 bits y el puente lo convierte a flotante estéreo para el `AudioWorklet`.
- El cargador de ROM valida la cabecera y calcula el CRC32 para separar las partidas guardadas por contenido, no por nombre de archivo.

## Créditos y licencia

- Núcleo de emulación: [FCEUmm (libretro)](https://github.com/libretro/libretro-fceumm), bajo GNU GPL v2. El código fuente está en [`third_party/fceumm/`](third_party/fceumm/) y la licencia en [`third_party/fceumm/Copying`](third_party/fceumm/Copying). El WASM de `vendor/nes/fceumm.wasm` es una obra derivada y se distribuye bajo GPLv2.
- Núcleo C++ clásico: [cluade-famicom-emu](https://github.com/GOROman/cluade-famicom-emu) de GOROman, MIT. Se conserva en [`core/`](core/) como referencia heredada y no forma parte de la aplicación.
- Tipografía: [Space Grotesk](https://fonts.google.com/specimen/Space+Grotesk), SIL Open Font License.
- El código propio de KooNES se publica bajo licencia MIT. Consulta [`LICENSE`](LICENSE).

Gracias a la comunidad de emulación de NES por mantener viva la documentación del hardware.
