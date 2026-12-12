/*
 * KooNES <-> libretro FCEUmm bridge.
 *
 * Exposes the small C API that app.js already uses (nes_*) on top of the
 * FCEUmm libretro core.  The core itself is compiled directly into this
 * WebAssembly module; the callbacks below are the libretro frontend.
 *
 * FCEUmm is GPLv2.  See third_party/fceumm/Copying.
 */
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <stdarg.h>
#include <string.h>

#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#define API EMSCRIPTEN_KEEPALIVE
#else
#define API
#endif

#include "libretro.h"

#ifdef __cplusplus
extern "C" {
#endif

/* x6502 state, only used by the debug getter (window.KooNES.cpu). */
#include "fceu-types.h"
#include "x6502.h"

#define SCREEN_W 256
#define SCREEN_H 240
#define MAX_ROM_BYTES (4 * 1024 * 1024)
#define AUDIO_MAX 32768

static uint8_t  g_romBuf[MAX_ROM_BYTES];
static uint32_t g_framebuffer[SCREEN_W * SCREEN_H];
static float    g_audioL[AUDIO_MAX];
static float    g_audioR[AUDIO_MAX];
static int      g_audioCount = 0;
static int      g_pads[2] = { 0, 0 };
static uint32_t g_frameCount = 0;
static bool     g_initialized = false;
static bool     g_loaded = false;
static bool     g_canDupe = true;
static unsigned g_pixelFormat = RETRO_PIXEL_FORMAT_XRGB8888;
static unsigned g_targetSampleRate = 48000;
static double   g_cycleAcc = 0.0;
static double   g_cyclesPerFrame = 1789773.0 / 60.0988;

static uint8_t *g_saveBuf = NULL;
static size_t   g_saveSize = 0;
static uint8_t *g_stateLoadBuf = NULL;
static size_t   g_stateLoadCap = 0;
static struct retro_game_info_ext g_gameInfoExt;

/* ------------------------------------------------------------------ options */

typedef struct {
   const char *key;
   const char *value;
} option_t;

/* Defaults are the same ones the libretro core option table advertises.
 * Returning a value for every requested key is not required: the core
 * falls back to its own initial value when GET_VARIABLE fails. */
static const option_t g_options[] = {
   { "fceumm_ramstate",          "fill $ff" },
   { "fceumm_ntsc_filter",       "disabled" },
   { "fceumm_palette",           "default"  },
   { "fceumm_sndrate_hint",      "Auto"     },
   { "fceumm_sndquality",        "High"     },
   { "fceumm_sndvolume",         "7"        },
   { "fceumm_region",            "Auto"     },
   { "fceumm_up_down_allowed",   "disabled" },
   { "fceumm_nospritelimit",     "disabled" },
   { "fceumm_overclocking",      "disabled" },
   { "fceumm_turbo_enable",      "none"     },
   { "fceumm_apu_1",             "enabled"  },
   { "fceumm_apu_2",             "enabled"  },
   { "fceumm_apu_3",             "enabled"  },
   { "fceumm_apu_4",             "enabled"  },
   { "fceumm_apu_5",             "enabled"  },
   { "fceumm_swapduty",          "disabled" },
   { "fceumm_hdpacks",           "disabled" },
   { "fceumm_stereo_filter",     "disabled" },
   { "fceumm_audio_filter",      "disabled" },
};

static const char *get_option(const char *key)
{
   size_t i;
   if (!key)
      return NULL;
   for (i = 0; i < sizeof(g_options) / sizeof(g_options[0]); i++) {
      if (strcmp(g_options[i].key, key) == 0)
         return g_options[i].value;
   }
   return NULL;
}

/* ------------------------------------------------------------------ frontend callbacks */

static void core_log(enum retro_log_level level, const char *fmt, ...)
{
   char buf[1024];
   va_list ap;
   va_start(ap, fmt);
   vsnprintf(buf, sizeof(buf), fmt, ap);
   va_end(ap);
#ifdef __EMSCRIPTEN__
   EM_ASM({
      (window.__koonesLog ||= []).push([$0, UTF8ToString($1)]);
      if (window.__koonesLog.length > 200) window.__koonesLog.shift();
   }, (int)level, buf);
#endif
}

static bool env_cb(unsigned cmd, void *data)
{
   switch (cmd)
   {
      case RETRO_ENVIRONMENT_SET_PIXEL_FORMAT:
      {
         unsigned fmt = *(const unsigned *)data;
         if (fmt == RETRO_PIXEL_FORMAT_XRGB8888 || fmt == RETRO_PIXEL_FORMAT_RGB565)
         {
            g_pixelFormat = fmt;
            return true;
         }
         return false;
      }
      case RETRO_ENVIRONMENT_GET_CAN_DUPE:
         *(bool *)data = g_canDupe;
         return true;
      case RETRO_ENVIRONMENT_GET_LOG_INTERFACE:
         ((struct retro_log_callback *)data)->log = core_log;
         return true;
      case RETRO_ENVIRONMENT_GET_VARIABLE:
      {
         struct retro_variable *var = (struct retro_variable *)data;
         const char *value = get_option(var->key);
         var->value = value;
         return value != NULL;
      }
      case RETRO_ENVIRONMENT_GET_VARIABLE_UPDATE:
         *(bool *)data = false;
         return true;
      case RETRO_ENVIRONMENT_SET_SUPPORT_NO_GAME:
         return true;
      case RETRO_ENVIRONMENT_GET_LANGUAGE:
         *(unsigned *)data = RETRO_LANGUAGE_SPANISH;
         return true;
      case RETRO_ENVIRONMENT_SET_PERFORMANCE_LEVEL:
      case RETRO_ENVIRONMENT_SET_INPUT_DESCRIPTORS:
      case RETRO_ENVIRONMENT_SET_CONTROLLER_INFO:
      case RETRO_ENVIRONMENT_SET_MEMORY_MAPS:
      case RETRO_ENVIRONMENT_SET_SYSTEM_AV_INFO:
      case RETRO_ENVIRONMENT_SET_GEOMETRY:
      case RETRO_ENVIRONMENT_SET_CORE_OPTIONS_DISPLAY:
      case RETRO_ENVIRONMENT_SET_CORE_OPTIONS_UPDATE_DISPLAY_CALLBACK:
      case RETRO_ENVIRONMENT_SET_SUPPORT_ACHIEVEMENTS:
      case RETRO_ENVIRONMENT_SET_CONTENT_INFO_OVERRIDE:
         return true;
      case RETRO_ENVIRONMENT_GET_MESSAGE_INTERFACE_VERSION:
         *(unsigned *)data = 1;
         return true;
      case RETRO_ENVIRONMENT_GET_TARGET_SAMPLE_RATE:
         *(unsigned *)data = g_targetSampleRate;
         return g_targetSampleRate != 0;
      case RETRO_ENVIRONMENT_GET_GAME_INFO_EXT:
         /* This FCEUmm revision only reads the ROM buffer through the
          * extended game info callback; classic info->data is ignored. */
         *(const struct retro_game_info_ext **)data = &g_gameInfoExt;
         return true;
      default:
         return false;
   }
}

static void video_cb(const void *data, unsigned width, unsigned height, size_t pitch)
{
   unsigned x, y;
   const uint8_t *src = (const uint8_t *)data;

   if (!src || src == RETRO_HW_FRAME_BUFFER_VALID)
      return;
   if (width > SCREEN_W)
      width = SCREEN_W;
   if (height > SCREEN_H)
      height = SCREEN_H;

   if (g_pixelFormat == RETRO_PIXEL_FORMAT_XRGB8888)
   {
      for (y = 0; y < height; y++)
      {
         const uint32_t *row = (const uint32_t *)(src + (size_t)y * pitch);
         uint32_t *dst = g_framebuffer + (size_t)y * SCREEN_W;
         for (x = 0; x < width; x++)
         {
            uint32_t v = row[x];
            uint32_t r = (v >> 16) & 0xFF;
            uint32_t g = (v >> 8) & 0xFF;
            uint32_t b = v & 0xFF;
            dst[x] = r | (g << 8) | (b << 16) | 0xFF000000u;
         }
      }
   }
   else /* RETRO_PIXEL_FORMAT_RGB565 */
   {
      for (y = 0; y < height; y++)
      {
         const uint16_t *row = (const uint16_t *)(src + (size_t)y * pitch);
         uint32_t *dst = g_framebuffer + (size_t)y * SCREEN_W;
         for (x = 0; x < width; x++)
         {
            uint16_t v = row[x];
            uint32_t r = ((v >> 11) & 0x1F) * 255 / 31;
            uint32_t g = ((v >> 5) & 0x3F) * 255 / 63;
            uint32_t b = (v & 0x1F) * 255 / 31;
            dst[x] = r | (g << 8) | (b << 16) | 0xFF000000u;
         }
      }
   }
}

static void audio_sample_cb(int16_t left, int16_t right)
{
   if (g_audioCount >= AUDIO_MAX)
      return;
   g_audioL[g_audioCount] = (float)left / 32768.0f;
   g_audioR[g_audioCount] = (float)right / 32768.0f;
   g_audioCount++;
}

static size_t audio_batch_cb(const int16_t *data, size_t frames)
{
   size_t i;
   if (!data)
      return 0;
   for (i = 0; i < frames && g_audioCount < AUDIO_MAX; i++)
   {
      g_audioL[g_audioCount] = (float)data[i * 2] / 32768.0f;
      g_audioR[g_audioCount] = (float)data[i * 2 + 1] / 32768.0f;
      g_audioCount++;
   }
   return i;
}

static void input_poll_cb(void)
{
}

static int16_t input_state_cb(unsigned port, unsigned device, unsigned index, unsigned id)
{
   int bits;
   (void)index;
   if (port > 1 || device != RETRO_DEVICE_JOYPAD)
      return 0;
   bits = g_pads[port];
   switch (id)
   {
      case RETRO_DEVICE_ID_JOYPAD_A:      return (bits & 0x01) ? 1 : 0; /* NES A */
      case RETRO_DEVICE_ID_JOYPAD_B:      return (bits & 0x02) ? 1 : 0; /* NES B */
      case RETRO_DEVICE_ID_JOYPAD_SELECT: return (bits & 0x04) ? 1 : 0;
      case RETRO_DEVICE_ID_JOYPAD_START:  return (bits & 0x08) ? 1 : 0;
      case RETRO_DEVICE_ID_JOYPAD_UP:     return (bits & 0x10) ? 1 : 0;
      case RETRO_DEVICE_ID_JOYPAD_DOWN:   return (bits & 0x20) ? 1 : 0;
      case RETRO_DEVICE_ID_JOYPAD_LEFT:   return (bits & 0x40) ? 1 : 0;
      case RETRO_DEVICE_ID_JOYPAD_RIGHT:  return (bits & 0x80) ? 1 : 0;
      default:                            return 0;
   }
}

/* ------------------------------------------------------------------ lifecycle */

static void ensure_core(void)
{
   if (g_initialized)
      return;
   retro_set_environment(env_cb);
   retro_set_video_refresh(video_cb);
   retro_set_audio_sample(audio_sample_cb);
   retro_set_audio_sample_batch(audio_batch_cb);
   retro_set_input_poll(input_poll_cb);
   retro_set_input_state(input_state_cb);
   retro_init();
   g_initialized = true;
}

API void nes_init(double sampleRate)
{
   if (sampleRate >= 8000.0 && sampleRate <= 384000.0)
      g_targetSampleRate = (unsigned)(sampleRate + 0.5);
   ensure_core();
}

API uint8_t *nes_rom_buffer(void)
{
   return g_romBuf;
}

API int nes_load_rom(int size)
{
   struct retro_game_info game;
   struct retro_system_av_info av;

   ensure_core();

   if (size <= 0 || size > MAX_ROM_BYTES)
      return 0;

   if (g_loaded)
   {
      retro_unload_game();
      g_loaded = false;
   }

   memset(g_framebuffer, 0, sizeof(g_framebuffer));
   g_audioCount = 0;
   g_frameCount = 0;
   g_cycleAcc = 0.0;

   memset(&game, 0, sizeof(game));
   game.path = "game.nes";
   game.data = g_romBuf;
   game.size = (size_t)size;

   memset(&g_gameInfoExt, 0, sizeof(g_gameInfoExt));
   g_gameInfoExt.full_path = "game.nes";
   g_gameInfoExt.dir = ".";
   g_gameInfoExt.name = "game";
   g_gameInfoExt.ext = "nes";
   g_gameInfoExt.data = g_romBuf;
   g_gameInfoExt.size = (size_t)size;
   g_gameInfoExt.file_in_archive = false;
   g_gameInfoExt.persistent_data = true;

   if (!retro_load_game(&game))
      return 0;

   g_loaded = true;
   free(g_saveBuf);
   g_saveBuf = NULL;
   g_saveSize = 0;
   free(g_stateLoadBuf);
   g_stateLoadBuf = NULL;
   g_stateLoadCap = 0;

   retro_set_controller_port_device(0, RETRO_DEVICE_JOYPAD);
   retro_set_controller_port_device(1, RETRO_DEVICE_JOYPAD);

   memset(&av, 0, sizeof(av));
   retro_get_system_av_info(&av);
   /* app.js feeds CPU cycles at the NTSC rate regardless of region, so
    * convert its cycle budget into frames using the core's real fps.
    * This also makes PAL/Dendy content play at the correct 50 Hz. */
   if (av.timing.fps > 1.0)
      g_cyclesPerFrame = 1789773.0 / (double)av.timing.fps;
   if (g_cyclesPerFrame < 1000.0 || g_cyclesPerFrame > 100000.0)
      g_cyclesPerFrame = 1789773.0 / 60.0988;

   /* Run the first frame so the front-end has a picture immediately. */
   retro_run();
   g_frameCount++;

   return 1;
}

API void nes_reset(void)
{
   if (!g_loaded)
      return;
   retro_reset();
   g_cycleAcc = 0.0;
}

API void nes_power_on(void)
{
   /* FCEUmm exposes a soft reset through the libretro API.  A real power
    * cycle is emulated by reloading the same image. */
   if (!g_loaded)
      return;
   retro_reset();
   g_cycleAcc = 0.0;
}

API int nes_swap_rom(int size)
{
   return nes_load_rom(size);
}

API void nes_frame(void)
{
   if (!g_loaded)
      return;
   retro_run();
   g_frameCount++;
}

API void nes_run_cycles(int n)
{
   int guard = 0;
   if (!g_loaded || n <= 0)
      return;
   g_cycleAcc += (double)n;
   while (g_cycleAcc >= g_cyclesPerFrame && guard < 32)
   {
      g_cycleAcc -= g_cyclesPerFrame;
      retro_run();
      g_frameCount++;
      guard++;
   }
   if (guard >= 32)
      g_cycleAcc = 0.0;
}

API uint32_t *nes_framebuffer(void)
{
   return g_framebuffer;
}

API void nes_set_buttons(int padIndex, int buttons)
{
   if (padIndex >= 0 && padIndex < 2)
      g_pads[padIndex] = buttons;
}

API float *nes_audio_buffer(void)
{
   return g_audioL;
}

API float *nes_audio_buffer_r(void)
{
   return g_audioR;
}

API int nes_audio_sample_count(void)
{
   return g_audioCount;
}

API void nes_audio_clear(void)
{
   g_audioCount = 0;
}

API uint8_t *nes_sram(void)
{
   return (uint8_t *)retro_get_memory_data(RETRO_MEMORY_SAVE_RAM);
}

API int nes_sram_size(void)
{
   return (int)retro_get_memory_size(RETRO_MEMORY_SAVE_RAM);
}

API int nes_has_battery(void)
{
   return nes_sram_size() > 0 ? 1 : 0;
}

API uint8_t *nes_save_state(void)
{
   size_t size;
   if (!g_loaded)
      return NULL;
   size = retro_serialize_size();
   if (size == 0)
      return NULL;
   if (!g_saveBuf || g_saveSize < size)
   {
      free(g_saveBuf);
      g_saveBuf = (uint8_t *)malloc(size);
      g_saveSize = g_saveBuf ? size : 0;
   }
   if (!g_saveBuf)
      return NULL;
   g_saveSize = size;
   if (!retro_serialize(g_saveBuf, size))
      return NULL;
   return g_saveBuf;
}

API int nes_save_state_size(void)
{
   return (int)g_saveSize;
}

API uint8_t *nes_state_load_buffer(void)
{
   size_t size = g_loaded ? retro_serialize_size() : 0;
   /* Leave room for states written by another core revision: the app
    * caps saved states at 1 MB. */
   if (size < (1u << 20))
      size = 1u << 20;
   if (!g_stateLoadBuf || g_stateLoadCap < size)
   {
      free(g_stateLoadBuf);
      g_stateLoadBuf = (uint8_t *)malloc(size);
      g_stateLoadCap = g_stateLoadBuf ? size : 0;
   }
   return g_stateLoadBuf;
}

API int nes_load_state(int size)
{
   if (!g_loaded || !g_stateLoadBuf || size <= 0)
      return 0;
   return retro_unserialize(g_stateLoadBuf, (size_t)size) ? 1 : 0;
}

static uint8_t g_cpuRegs[12];

API uint8_t *nes_cpu_regs(void)
{
   g_cpuRegs[0] = (uint8_t)(X.PC & 0xFF);
   g_cpuRegs[1] = (uint8_t)(X.PC >> 8);
   g_cpuRegs[2] = X.A;
   g_cpuRegs[3] = X.X;
   g_cpuRegs[4] = X.Y;
   g_cpuRegs[5] = X.S;
   g_cpuRegs[6] = X.P;
   g_cpuRegs[7] = 0;
   g_cpuRegs[8] = (uint8_t)(g_frameCount & 0xFF);
   g_cpuRegs[9] = (uint8_t)((g_frameCount >> 8) & 0xFF);
   g_cpuRegs[10] = (uint8_t)((g_frameCount >> 16) & 0xFF);
   g_cpuRegs[11] = (uint8_t)((g_frameCount >> 24) & 0xFF);
   return g_cpuRegs;
}

/* Compatibility no-ops: the connector-fault probe belonged to the old
 * hand-written core and has no equivalent in FCEUmm. */
API void nes_reset_pins(void) {}
API void nes_set_pin(int pin, int on) { (void)pin; (void)on; }
API int  nes_get_pin(int pin) { (void)pin; return 1; }
API void nes_set_probe(int pin) { (void)pin; }
API uint8_t *nes_probe_buffer(void) { static uint8_t dummy[2048]; return dummy; }
API int nes_probe_level(void) { return 0; }
API int nes_probe_pos(void) { return 0; }
API void nes_set_channel(int ch, int on) { (void)ch; (void)on; }
API uint8_t *nes_chan_buffer(int ch) { static uint8_t dummy[2048]; (void)ch; return dummy; }
API int nes_has_expansion_audio(void) { return 1; }
API uint8_t *nes_ram(void) { return (uint8_t *)retro_get_memory_data(RETRO_MEMORY_SYSTEM_RAM); }
API uint8_t *nes_apu_regs(void) { static uint8_t dummy[0x18]; return dummy; }
API int nes_peek(int addr) { (void)addr; return 0; }
API void nes_poke(int addr, int value) { (void)addr; (void)value; }
API void nes_set_channel_volume(int ch, float v) { (void)ch; (void)v; }
API void nes_set_channel_pan(int ch, float p) { (void)ch; (void)p; }
API uint32_t *nes_render_chr(int palIdx) { (void)palIdx; return NULL; }

#ifdef __cplusplus
}
#endif
