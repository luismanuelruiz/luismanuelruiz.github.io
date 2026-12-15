'use strict';

/*
 * KooNES — a small, local-first NES emulator for the browser.
 * The emulation core is FCEUmm (libretro), GPLv2, compiled to WASM
 * through the bridge in core-libretro/.
 */

import { readZipDirectory, extractZipEntry } from './library.js';
import {
  saveOfflineCollection,
  getOfflineCollection,
  deleteOfflineCollection,
} from './offline.js';

const CORE_VERSION = '20261213-fceumm5';
const CORE_SCRIPT = 'vendor/nes/fceumm.js';
const MAX_ROM_BYTES = 4 * 1024 * 1024;
const MAX_COLLECTION_BYTES = 64 * 1024 * 1024;
const COLLECTION_URL = 'https://archive.org/download/best-nes-games/Best%20NES%20Games.zip';
const COLLECTION_PROXY = '/api/collection';
const COLLECTION_LABEL = 'Best NES Games';

const GAMEPAD_STORAGE = 'koones:gamepad';
const GAMEPAD_ACTIONS = [
  { key: 'a', label: 'A' },
  { key: 'b', label: 'B' },
  { key: 'select', label: 'Select' },
  { key: 'start', label: 'Start' },
  { key: 'up', label: 'Arriba' },
  { key: 'down', label: 'Abajo' },
  { key: 'left', label: 'Izquierda' },
  { key: 'right', label: 'Derecha' },
];
const DEFAULT_GAMEPAD_MAPPING = {
  a: [1, 3],
  b: [0, 2],
  select: [8, 4],
  start: [9, 5],
  up: [12],
  down: [13],
  left: [14],
  right: [15],
};
const NES_CLOCK = 1789773;
const SCREEN_W = 256;
const SCREEN_H = 240;
const BASE_TITLE = 'KooNES — Emulador de NES en el navegador';

const STORAGE = {
  volume: 'koones:volume',
  muted: 'koones:muted',
  crt: 'koones:crt',
};

// NES controller bit layout used by the core.
const KEYMAP = {
  KeyX: 1,
  KeyZ: 2,
  ShiftRight: 4,
  ShiftLeft: 4,
  Enter: 8,
  ArrowUp: 16,
  ArrowDown: 32,
  ArrowLeft: 64,
  ArrowRight: 128,
};

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

const els = {
  homeView: $('#home-view'),
  homeTitle: $('#home-title'),
  playerView: $('#player-view'),
  playerTitle: $('#player-title'),
  brandHome: $('#brand-home'),
  openLibrary: $('#open-library'),
  openLibraryCta: $('#open-library-cta'),
  openHelp: $('#open-help'),
  openSettings: $('#open-settings'),

  romForm: $('#rom-form'),
  romInput: $('#rom-input'),
  pickRom: $('#pick-rom'),
  pickRom2: $('#pick-rom-2'),
  resumeSession: $('#resume-session'),
  romStatus: $('#rom-status'),

  romName: $('#rom-name'),
  romMeta: $('#rom-meta'),
  backHome: $('#back-home'),
  pauseGame: $('#pause-game'),
  resetGame: $('#reset-game'),
  captureGame: $('#capture-game'),
  muteGame: $('#mute-game'),
  fullscreenGame: $('#fullscreen-game'),

  screen: $('#screen'),
  stage: $('#stage'),
  stageLoader: $('#stage-loader'),
  stagePaused: $('#stage-paused'),
  resumeGame: $('#resume-game'),

  touchPad: $('#touch-pad'),
  helpDialog: $('#help-dialog'),
  settingsDialog: $('#settings-dialog'),
  libraryDialog: $('#library-dialog'),
  collectionSetup: $('#collection-setup'),
  collectionSetupSummary: $('#collection-setup-summary'),
  downloadCollection: $('#download-collection'),
  openCollectionZip: $('#open-collection-zip'),
  collectionInput: $('#collection-input'),
  collectionProgress: $('#collection-progress'),
  collectionProgressBar: $('#collection-progress-bar'),
  collectionProgressLabel: $('#collection-progress-label'),
  collectionProgressValue: $('#collection-progress-value'),
  collectionStatus: $('#collection-status'),
  collectionFallback: $('#collection-fallback'),
  collectionLink: $('#collection-link'),
  cancelCollection: $('#cancel-collection'),
  offlineCard: $('#offline-card'),
  offlineDetail: $('#offline-detail'),
  offlineLoad: $('#offline-load'),
  offlineDelete: $('#offline-delete'),
  offlineStatus: $('#offline-status'),
  offlineBadge: $('#offline-badge'),
  library: $('#library'),
  gameSearch: $('#game-search'),
  gameCount: $('#game-count'),
  gameSource: $('#game-source'),
  gameList: $('#game-list'),
  volume: $('#volume'),
  volumeValue: $('#volume-value'),
  crtToggle: $('#crt-toggle'),
  saveState: $('#save-state'),
  loadState: $('#load-state'),
  stateHint: $('#state-hint'),
  settingsStatus: $('#settings-status'),
  gamepadStatus: $('#gamepad-status'),
  gamepadMap: $('#gamepad-map'),
  gamepadStick: $('#gamepad-stick'),
  gamepadVibration: $('#gamepad-vibration'),
  gamepadTest: $('#gamepad-test'),
  gamepadReset: $('#gamepad-reset'),
  gamepadSwap: $('#gamepad-swap'),
  gamepadFeedback: $('#gamepad-feedback'),
  toast: $('#toast'),
};

const state = {
  module: null,
  api: null,
  ready: false,
  loading: false,
  running: false,
  powered: false,
  paused: false,
  romLoaded: false,
  romKey: null,
  romInfo: null,
  romName: '',
  keyboardBits: 0,
  touchBits: 0,
  sramTick: 0,
  frameCount: 0,
  acc: 0,
  lastTime: 0,
  loopActive: false,
  toastTimer: 0,
  volume: 1,
  muted: false,
  crt: true,
  resumeAfterDialog: false,
  ctx: null,
  imageData: null,
  touchPointers: new Map(),
  gamepadMapping: Object.fromEntries(
    Object.entries(DEFAULT_GAMEPAD_MAPPING).map(([key, values]) => [key, [...values]]),
  ),
  gamepadStick: true,
  gamepadVibration: false,
  gamepadPreferredId: '',
  gamepadCapture: null,
  gamepadPressed: [[], []],
  gamepadSlots: [null, null],
  gamepadStatusKey: '',
  offline: {
    saved: null,
    saving: false,
  },
  audio: {
    ctx: null,
    node: null,
    gain: null,
    push: null,
    initPromise: null,
    samples: 0,
    lastError: null,
  },
};

const collection = {
  zipBytes: null,
  roms: [],
  loaded: false,
  sourceName: '',
  filter: '',
  downloading: false,
  playing: false,
  abortController: null,
  token: 0,
};

/* ------------------------------------------------------------------ helpers */

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function withTimeout(promise, ms, message) {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (value) => { window.clearTimeout(timer); resolve(value); },
      (error) => { window.clearTimeout(timer); reject(error); },
    );
  });
}

function readPref(key, fallback) {
  try {
    const value = localStorage.getItem(key);
    return value === null ? fallback : value;
  } catch {
    return fallback;
  }
}

function writePrefs() {
  try {
    localStorage.setItem(STORAGE.volume, String(Math.round(state.volume * 100)));
    localStorage.setItem(STORAGE.muted, state.muted ? '1' : '0');
    localStorage.setItem(STORAGE.crt, state.crt ? '1' : '0');
  } catch {
    // Private mode / storage full: preferences are nice-to-have.
  }
}

function formatKB(bytes) {
  const kb = Math.round(bytes / 1024);
  if (kb >= 1024) return `${(kb / 1024).toFixed(1)} MB`;
  return `${kb} KB`;
}

function slugify(value) {
  return value
    .replace(/\.nes$/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'koones';
}

function setStatus(message, tone = '') {
  els.romStatus.textContent = message;
  if (tone) els.romStatus.dataset.tone = tone;
  else delete els.romStatus.dataset.tone;
}

function setDialogStatus(message, tone = '') {
  if (!els.settingsStatus) return;
  els.settingsStatus.textContent = message;
  if (tone) els.settingsStatus.dataset.tone = tone;
  else delete els.settingsStatus.dataset.tone;
}

function toast(message, tone = 'info') {
  els.toast.textContent = message;
  els.toast.dataset.tone = tone;
  els.toast.classList.add('is-visible');
  window.clearTimeout(state.toastTimer);
  state.toastTimer = window.setTimeout(() => {
    els.toast.classList.remove('is-visible');
  }, 3400);
}

function fail(message) {
  setStatus(message, 'error');
  if (els.libraryDialog.open) setCollectionStatus(message, 'error');
  else if (els.settingsDialog.open) setDialogStatus(message, 'error');
  else if (document.body.dataset.view === 'player') toast(message, 'error');
  console.warn('[KooNES]', message);
}

function isPlaying() {
  return state.romLoaded && document.body.dataset.view === 'player';
}

function hasOpenDialog() {
  return Boolean(document.querySelector('dialog[open]'));
}

function isEditableTarget(target) {
  return target instanceof Element
    && Boolean(target.closest('input, textarea, select, [contenteditable="true"]'));
}

function isActivatableTarget(target) {
  return target instanceof Element
    && Boolean(target.closest('button, a, summary, [role="button"]'));
}

/* ------------------------------------------------------------------ CRC32 / base64 / iNES */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

function bytesToBase64(bytes) {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(b64) {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function parseInesHeader(bytes) {
  if (bytes.length < 16) return null;
  if (bytes[0] !== 0x4E || bytes[1] !== 0x45 || bytes[2] !== 0x53 || bytes[3] !== 0x1A) return null;

  const prgBanks = bytes[4];
  const chrBanks = bytes[5];
  const flags6 = bytes[6];
  const flags7 = bytes[7];
  const trainer = Boolean(flags6 & 0x04);
  const mapper = ((flags6 >> 4) | (flags7 & 0xF0)) & 0xFF;
  const expectedSize = 16 + (trainer ? 512 : 0) + prgBanks * 16384 + chrBanks * 8192;

  return {
    mapper,
    prgKB: prgBanks * 16,
    chrKB: chrBanks * 8,
    battery: Boolean(flags6 & 0x02),
    trainer,
    mirroring: (flags6 & 0x01) ? 'vertical' : 'horizontal',
    expectedSize,
  };
}

function validateRom(bytes) {
  if (!(bytes instanceof Uint8Array)) {
    return { ok: false, message: 'No se pudo leer el archivo.' };
  }
  if (bytes.length > MAX_ROM_BYTES) {
    return { ok: false, message: `La ROM ocupa ${formatKB(bytes.length)}; el límite es 4 MB.` };
  }
  if (bytes.length < 16) {
    return { ok: false, message: 'El archivo es demasiado pequeño para ser una ROM de NES.' };
  }

  const info = parseInesHeader(bytes);
  if (!info) {
    return { ok: false, message: 'No parece una ROM de NES: falta la cabecera iNES (NES\\x1A).' };
  }
  if (info.prgKB === 0) {
    return { ok: false, message: 'La ROM no contiene PRG-ROM y no se puede ejecutar.' };
  }
  if (bytes.length < info.expectedSize) {
    return {
      ok: false,
      message: `La ROM parece incompleta: ${formatKB(bytes.length)} de ${formatKB(info.expectedSize)}.`,
    };
  }

  return { ok: true, info };
}

/* ------------------------------------------------------------------ audio */

function makeScriptProcessorFallback(audioCtx, gainNode) {
  const processor = audioCtx.createScriptProcessor(1024, 0, 2);
  const capacity = 16384;
  const ring = new Float32Array(capacity * 2);
  let read = 0;
  let write = 0;
  let available = 0;
  let lastL = 0;
  let lastR = 0;

  processor.onaudioprocess = (event) => {
    const outL = event.outputBuffer.getChannelData(0);
    const outR = event.outputBuffer.getChannelData(1);
    for (let i = 0; i < outL.length; i++) {
      if (available > 0) {
        lastL = ring[read * 2];
        lastR = ring[read * 2 + 1];
        read = (read + 1) % capacity;
        available--;
      }
      outL[i] = lastL;
      outR[i] = lastR;
    }
  };

  processor.connect(gainNode);

  return (samples) => {
    const frames = samples.length >> 1;
    for (let i = 0; i < frames; i++) {
      if (available >= capacity) break;
      ring[write * 2] = samples[i * 2];
      ring[write * 2 + 1] = samples[i * 2 + 1];
      write = (write + 1) % capacity;
      available++;
    }
  };
}

async function initAudio() {
  if (state.audio.ctx) return true;

  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) {
    console.warn('[KooNES] Este navegador no ofrece Web Audio.');
    return false;
  }

  let audioCtx;
  try {
    audioCtx = new AudioCtx({ sampleRate: 44100, latencyHint: 'interactive' });
  } catch {
    audioCtx = new AudioCtx();
  }

  state.audio.ctx = audioCtx;
  state.audio.lastError = null;

  const gain = audioCtx.createGain();
  gain.gain.value = state.muted ? 0 : state.volume;
  gain.connect(audioCtx.destination);
  state.audio.gain = gain;

  try {
    if (!audioCtx.audioWorklet) throw new Error('AudioWorklet no disponible');
    const workletUrl = new URL('vendor/nes/audio-worklet.js', document.baseURI).href;
    await withTimeout(
      audioCtx.audioWorklet.addModule(workletUrl),
      1500,
      'AudioWorklet: tiempo de espera agotado',
    );
    const node = new AudioWorkletNode(audioCtx, 'nes-audio', {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [2],
    });
    node.connect(gain);
    state.audio.node = node;
    state.audio.push = (samples) => node.port.postMessage(samples);
  } catch (error) {
    console.warn('[KooNES] AudioWorklet no disponible; uso el modo compatible.', error);
    state.audio.lastError = error instanceof Error ? error.message : String(error);
    state.audio.push = makeScriptProcessorFallback(audioCtx, gain);
  }

  if (state.api) state.api.init(audioCtx.sampleRate || 44100);

  if (audioCtx.state === 'suspended') {
    try { await audioCtx.resume(); } catch { /* needs a fresh user gesture */ }
  }

  return true;
}

function resetAudioState() {
  const oldContext = state.audio.ctx;
  if (oldContext && oldContext.state !== 'closed') {
    oldContext.close().catch(() => {});
  }
  state.audio.ctx = null;
  state.audio.node = null;
  state.audio.gain = null;
  state.audio.push = null;
  state.audio.initPromise = null;
  state.audio.lastError = null;
}

async function ensureAudio() {
  if (!state.ready) return false;
  if (state.audio.ctx && state.audio.ctx.state === 'closed') resetAudioState();
  if (!state.audio.initPromise && state.audio.ctx && !state.audio.push) resetAudioState();
  if (!state.audio.initPromise) {
    state.audio.initPromise = initAudio().catch((error) => {
      console.warn('[KooNES] No se pudo iniciar el audio.', error);
      state.audio.initPromise = null;
      return false;
    });
  }
  const ok = await state.audio.initPromise;
  if (ok && state.audio.ctx && state.audio.ctx.state === 'suspended') {
    try { await state.audio.ctx.resume(); } catch { /* ignored */ }
  }
  return ok;
}

function updateAudioGain() {
  const { gain, ctx } = state.audio;
  if (!gain || !ctx) return;
  const value = state.muted ? 0 : state.volume;
  if (typeof gain.gain.setTargetAtTime === 'function') {
    gain.gain.setTargetAtTime(value, ctx.currentTime, 0.015);
  } else {
    gain.gain.value = value;
  }
}

function drainAudio() {
  if (!state.api) return;
  const count = state.api.audioCount();
  if (count <= 0) return;

  state.audio.samples += count;

  if (state.audio.push && !state.muted) {
    const left = state.api.audioBuffer() >> 2;
    const right = state.api.audioBufferR() >> 2;
    const heap = state.module.HEAPF32;
    const interleaved = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) {
      interleaved[i * 2] = heap[left + i];
      interleaved[i * 2 + 1] = heap[right + i];
    }
    state.audio.push(interleaved);
  }

  state.api.audioClear();
}

function suspendAudio() {
  if (state.audio.ctx && state.audio.ctx.state === 'running') {
    state.audio.ctx.suspend().catch(() => {});
  }
}

function unlockAudio() {
  if (!state.romLoaded) return;
  if (!state.audio.ctx) {
    ensureAudio();
    return;
  }
  if (!state.paused && state.audio.ctx.state === 'suspended') {
    state.audio.ctx.resume().catch(() => {});
  }
}

/* ------------------------------------------------------------------ preferences / UI */

function updateMuteUI() {
  const effectiveMuted = state.muted || state.volume === 0;
  const use = els.muteGame.querySelector('use');
  els.muteGame.setAttribute('aria-pressed', String(effectiveMuted));
  els.muteGame.setAttribute('aria-label', effectiveMuted ? 'Activar audio' : 'Silenciar audio');
  els.muteGame.title = effectiveMuted ? 'Activar audio (M)' : 'Silenciar (M)';
  if (use) use.setAttribute('href', effectiveMuted ? '#i-volume-off' : '#i-volume');
}

function updateVolumeUI() {
  const percent = Math.round(state.volume * 100);
  els.volume.value = String(percent);
  els.volumeValue.textContent = `${percent} %`;
}

function setVolume(percent, persist = true) {
  state.volume = clamp(Number(percent) || 0, 0, 100) / 100;
  state.muted = state.volume === 0;
  updateVolumeUI();
  updateMuteUI();
  updateAudioGain();
  if (persist) writePrefs();
}

function setMuted(muted, persist = true) {
  state.muted = Boolean(muted);
  if (!state.muted && state.volume === 0) state.volume = 0.7;
  updateVolumeUI();
  updateMuteUI();
  updateAudioGain();
  if (persist) writePrefs();
}

function toggleMute() {
  const effectiveMuted = state.muted || state.volume === 0;
  setMuted(!effectiveMuted);
  if (!state.muted) {
    if (!state.audio.ctx) ensureAudio();
    else state.audio.ctx.resume().catch(() => {});
    toast('Audio activado.', 'success');
  } else {
    toast('Audio silenciado.');
  }
}

function applyPreferences() {
  const storedVolume = Number(readPref(STORAGE.volume, '100'));
  state.volume = Number.isFinite(storedVolume) ? clamp(storedVolume, 0, 100) / 100 : 1;
  state.muted = readPref(STORAGE.muted, '0') === '1' || state.volume === 0;
  state.crt = readPref(STORAGE.crt, '1') !== '0';

  updateVolumeUI();
  updateMuteUI();
  els.crtToggle.checked = state.crt;
  document.body.classList.toggle('crt-off', !state.crt);
}

function refreshSettings() {
  updateVolumeUI();
  els.crtToggle.checked = state.crt;
  setDialogStatus('');
  setGamepadFeedback('');
  renderGamepadMapping();
  refreshGamepadUI();
  updateStateButtons();
}

function updateStateButtons() {
  const hasRom = state.romLoaded && state.ready;
  els.saveState.disabled = !hasRom || state.loading;
  els.loadState.disabled = !hasRom || state.loading || !hasStoredState();
  els.pickRom2.disabled = !state.ready || state.loading;

  if (!hasRom) {
    els.stateHint.textContent = 'Carga una ROM para guardar y recuperar una partida.';
  } else if (hasStoredState()) {
    els.stateHint.textContent = 'Hay una partida guardada para esta ROM en este dispositivo.';
  } else {
    els.stateHint.textContent = 'El guardado con batería es automático. Los estados se guardan en este dispositivo.';
  }
}

/* ------------------------------------------------------------------ state storage */

function stateStorageKey() {
  return state.romKey ? `koones:state:${state.romKey}` : null;
}

function hasStoredState() {
  const key = stateStorageKey();
  if (!key) return false;
  try {
    return localStorage.getItem(key) !== null;
  } catch {
    return false;
  }
}

function saveSram() {
  if (!state.romLoaded || !state.romKey || !state.api || !state.api.hasBattery()) return;
  const size = state.api.sramSize();
  if (!size) return;
  try {
    const ptr = state.api.sram();
    const bytes = state.module.HEAPU8.slice(ptr, ptr + size);
    localStorage.setItem(`koones:sram:${state.romKey}`, bytesToBase64(bytes));
  } catch {
    // Ignore quota and privacy-mode errors.
  }
}

function loadSram() {
  if (!state.romLoaded || !state.romKey || !state.api || !state.api.hasBattery()) return;
  const size = state.api.sramSize();
  if (!size) return;
  try {
    const b64 = localStorage.getItem(`koones:sram:${state.romKey}`);
    if (!b64) return;
    const bytes = base64ToBytes(b64);
    const ptr = state.api.sram();
    const length = Math.min(size, bytes.length);
    state.module.HEAPU8.set(bytes.subarray(0, length), ptr);
    if (length < size) state.module.HEAPU8.fill(0, ptr + length, ptr + size);
    toast('Partida guardada restaurada.', 'success');
  } catch {
    // Corrupt/null storage: just boot with a clean SRAM.
  }
}

function saveState() {
  if (!state.romLoaded) {
    setDialogStatus('Carga una ROM primero.', 'error');
    return;
  }
  const ptr = state.api.saveState();
  const size = ptr ? state.api.saveStateSize() : 0;
  if (!ptr || size <= 0) {
    setDialogStatus('Este juego no permite guardar un estado.', 'error');
    return;
  }
  try {
    const bytes = state.module.HEAPU8.slice(ptr, ptr + size);
    localStorage.setItem(stateStorageKey(), bytesToBase64(bytes));
    setDialogStatus('Partida guardada en este dispositivo.', 'success');
    updateStateButtons();
  } catch {
    setDialogStatus('No hay espacio para guardar la partida.', 'error');
  }
}

function loadState() {
  if (!state.romLoaded) {
    setDialogStatus('Carga una ROM primero.', 'error');
    return;
  }
  let bytes;
  try {
    const b64 = localStorage.getItem(stateStorageKey());
    if (!b64) {
      setDialogStatus('No hay una partida guardada para esta ROM.', 'error');
      return;
    }
    bytes = base64ToBytes(b64);
  } catch {
    setDialogStatus('No se pudo leer la partida guardada.', 'error');
    return;
  }
  if (bytes.length > 1024 * 1024) {
    setDialogStatus('La partida guardada está dañada.', 'error');
    return;
  }
  const ptr = state.api.stateLoadBuffer();
  if (!ptr) {
    setDialogStatus('El emulador no puede restaurar partidas ahora mismo.', 'error');
    return;
  }
  state.module.HEAPU8.set(bytes, ptr);
  const ok = state.api.loadState(bytes.length);
  if (!ok) {
    setDialogStatus('No se pudo restaurar la partida.', 'error');
    return;
  }
  state.acc = 0;
  state.lastTime = performance.now();
  setPaused(false, { silent: true });
  els.settingsDialog.close();
  toast('Partida restaurada.', 'success');
}

/* ------------------------------------------------------------------ view switching */

function showPlayer(show) {
  const update = () => {
    els.homeView.hidden = show;
    els.playerView.hidden = !show;
    document.body.dataset.view = show ? 'player' : 'home';
    els.resumeSession.hidden = show || !state.romLoaded;
  };

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const canTransition = typeof document.startViewTransition === 'function' && !reduceMotion;

  if (!canTransition) {
    update();
    if (show) els.playerTitle.focus({ preventScroll: true });
    else els.homeTitle.focus({ preventScroll: true });
    return;
  }

  try {
    const transition = document.startViewTransition(update);
    transition.finished.finally(() => {
      if (show) els.playerTitle.focus({ preventScroll: true });
      else els.homeTitle.focus({ preventScroll: true });
    });
  } catch {
    update();
    if (show) els.playerTitle.focus({ preventScroll: true });
    else els.homeTitle.focus({ preventScroll: true });
  }
}

function goHome() {
  if (!state.romLoaded) return;
  saveSram();
  state.running = false;
  setPaused(true, { silent: true });
  showPlayer(false);
  suspendAudio();
  setStatus('Partida en pausa. Reanúdala o carga otra ROM.');
  updateStateButtons();
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  requestAnimationFrame(() => {
    if (!els.resumeSession.hidden) els.resumeSession.focus({ preventScroll: true });
    else els.pickRom.focus({ preventScroll: true });
  });
}

function resumeSession() {
  if (!state.romLoaded) return;
  showPlayer(true);
  setPaused(false, { silent: true });
  startLoop();
  ensureAudio();
}

/* ------------------------------------------------------------------ main loop */

function blitFrame() {
  const ptr = state.api.framebuffer();
  if (!ptr) return;
  state.imageData.data.set(state.module.HEAPU8.subarray(ptr, ptr + SCREEN_W * SCREEN_H * 4));
  state.ctx.putImageData(state.imageData, 0, 0);
  state.frameCount++;
}

function loop(now) {
  if (!state.running || state.paused || !state.ready) {
    state.loopActive = false;
    return;
  }

  requestAnimationFrame(loop);

  state.acc += Math.min(now - state.lastTime, 100);
  state.lastTime = now;

  const wantCycles = Math.min((NES_CLOCK * state.acc / 1000) | 0, 240000);
  if (wantCycles < 1) return;

  state.acc -= wantCycles * 1000 / NES_CLOCK;

  try {
    const [pad1Bits, pad2Bits] = pollGamepads();
    state.api.setButtons(0, state.keyboardBits | state.touchBits | pad1Bits);
    state.api.setButtons(1, pad2Bits);
    state.api.runCycles(wantCycles);
    drainAudio();

    if (++state.sramTick >= 300) {
      state.sramTick = 0;
      saveSram();
    }

    blitFrame();
  } catch (error) {
    console.error('[KooNES] El bucle de emulación se detuvo.', error);
    state.running = false;
    state.loopActive = false;
    fail('El emulador se detuvo. Vuelve a cargar la ROM.');
  }
}

function startLoop() {
  if (state.loopActive || !state.running || state.paused || !state.ready) return;
  state.loopActive = true;
  state.lastTime = performance.now();
  state.acc = 0;
  requestAnimationFrame(loop);
}

/* ------------------------------------------------------------------ input */

function cloneDefaultGamepadMapping() {
  return Object.fromEntries(
    Object.entries(DEFAULT_GAMEPAD_MAPPING).map(([key, values]) => [key, [...values]]),
  );
}

function applyGamepadPreferences() {
  state.gamepadMapping = cloneDefaultGamepadMapping();
  state.gamepadStick = true;
  state.gamepadVibration = false;
  state.gamepadPreferredId = '';

  try {
    const raw = localStorage.getItem(GAMEPAD_STORAGE);
    if (!raw) return;
    const parsed = JSON.parse(raw);

    if (parsed && parsed.mapping && typeof parsed.mapping === 'object') {
      for (const { key } of GAMEPAD_ACTIONS) {
        const values = parsed.mapping[key];
        if (!Array.isArray(values)) continue;
        const clean = [...new Set(
          values.filter((value) => Number.isInteger(value) && value >= 0 && value <= 31),
        )];
        if (clean.length) state.gamepadMapping[key] = clean;
      }
    }
    if (parsed && typeof parsed.stick === 'boolean') state.gamepadStick = parsed.stick;
    if (parsed && typeof parsed.vibration === 'boolean') state.gamepadVibration = parsed.vibration;
    if (parsed && typeof parsed.preferred === 'string') state.gamepadPreferredId = parsed.preferred;
  } catch {
    // A corrupt preference falls back to the standard mapping.
  }
}

function saveGamepadPreferences() {
  try {
    localStorage.setItem(GAMEPAD_STORAGE, JSON.stringify({
      mapping: state.gamepadMapping,
      stick: state.gamepadStick,
      vibration: state.gamepadVibration,
      preferred: state.gamepadPreferredId,
    }));
  } catch {
    // Preferences are optional.
  }
}

function gamepadByIndex(index) {
  if (index === null || index === undefined || !navigator.getGamepads) return null;
  const pad = navigator.getGamepads()[index];
  return pad && pad.connected ? pad : null;
}

function gamepadForSlot(slot) {
  return gamepadByIndex(state.gamepadSlots[slot]);
}

function primaryGamepad() {
  return gamepadForSlot(0);
}

function secondaryGamepad() {
  return gamepadForSlot(1);
}

function activeGamepad() {
  return primaryGamepad() || secondaryGamepad();
}

function connectedGamepads() {
  if (!navigator.getGamepads) return [];
  return [...navigator.getGamepads()].filter((pad) => pad && pad.connected);
}

function syncGamepadSlots() {
  const pads = connectedGamepads();

  for (let slot = 0; slot < 2; slot++) {
    const index = state.gamepadSlots[slot];
    if (index !== null && !pads.some((pad) => pad.index === index)) {
      state.gamepadSlots[slot] = null;
      state.gamepadPressed[slot] = [];
    }
  }

  // A single connected pad is always Player 1, even if it was left in slot 2.
  if (pads.length === 1 && state.gamepadSlots[0] === null && state.gamepadSlots[1] === pads[0].index) {
    state.gamepadSlots = [pads[0].index, null];
    state.gamepadPressed = [[], []];
  }

  // A pad the user picked as Player 1 takes the first free slot, whatever
  // order the browser lists it in.
  const preferred = state.gamepadPreferredId
    ? pads.find((pad) => pad.id === state.gamepadPreferredId)
    : null;
  const ordered = preferred && pads.length > 1
    ? [preferred, ...pads.filter((pad) => pad !== preferred)]
    : pads;

  for (const pad of ordered) {
    if (state.gamepadSlots.includes(pad.index)) continue;
    const free = state.gamepadSlots.indexOf(null);
    if (free < 0) break;
    state.gamepadSlots[free] = pad.index;
  }
}

function gamepadBitsFromPad(pad) {
  const mapping = state.gamepadMapping;
  const pressed = (index) => Boolean(pad.buttons[index] && pad.buttons[index].pressed);
  const any = (indices) => Array.isArray(indices) && indices.some(pressed);

  let bits = 0;
  if (any(mapping.a)) bits |= 1;
  if (any(mapping.b)) bits |= 2;
  if (any(mapping.select)) bits |= 4;
  if (any(mapping.start)) bits |= 8;
  if (any(mapping.up)) bits |= 16;
  if (any(mapping.down)) bits |= 32;
  if (any(mapping.left)) bits |= 64;
  if (any(mapping.right)) bits |= 128;

  if (state.gamepadStick && pad.axes) {
    const x = pad.axes[0] ?? 0;
    const y = pad.axes[1] ?? 0;
    if (y < -0.5) bits |= 16;
    if (y > 0.5) bits |= 32;
    if (x < -0.5) bits |= 64;
    if (x > 0.5) bits |= 128;
  }

  return bits;
}

function pollGamepads() {
  syncGamepadSlots();
  const p1 = primaryGamepad();
  const p2 = secondaryGamepad();
  return [
    p1 ? gamepadBitsFromPad(p1) : 0,
    p2 ? gamepadBitsFromPad(p2) : 0,
  ];
}

function gamepadHasVibration(pad) {
  return Boolean(
    pad
    && pad.vibrationActuator
    && typeof pad.vibrationActuator.playEffect === 'function',
  );
}

function vibrationGamepad() {
  const p1 = primaryGamepad();
  if (gamepadHasVibration(p1)) return p1;
  const p2 = secondaryGamepad();
  if (gamepadHasVibration(p2)) return p2;
  return p1 || p2;
}

async function pulseGamepad(duration = 40, strong = 0.45, weak = 0.25, pad = vibrationGamepad()) {
  const actuator = pad && pad.vibrationActuator;
  if (!actuator || typeof actuator.playEffect !== 'function') return false;

  const effects = Array.isArray(actuator.effects) ? actuator.effects : [];
  const effect = effects.includes('dual-rumble') ? 'dual-rumble' : (effects[0] || 'dual-rumble');

  try {
    await actuator.playEffect(effect, {
      startDelay: 0,
      duration,
      weakMagnitude: weak,
      strongMagnitude: strong,
    });
    return true;
  } catch {
    return false;
  }
}

function setGamepadFeedback(message, tone = '') {
  els.gamepadFeedback.textContent = message;
  if (tone) els.gamepadFeedback.dataset.tone = tone;
  else delete els.gamepadFeedback.dataset.tone;
}

function renderGamepadMapping(focusAction = null) {
  els.gamepadMap.replaceChildren();
  const fragment = document.createDocumentFragment();

  for (const action of GAMEPAD_ACTIONS) {
    const row = document.createElement('div');
    row.className = 'gamepad-row';
    if (state.gamepadCapture === action.key) row.classList.add('is-capturing');

    const label = document.createElement('span');
    label.className = 'gamepad-row__label';
    label.textContent = action.label;

    const keys = document.createElement('span');
    keys.className = 'gamepad-row__keys';
    const values = state.gamepadMapping[action.key] || [];

    if (values.length) {
      for (const index of values) {
        const key = document.createElement('kbd');
        key.textContent = `B${index}`;
        key.title = `Botón ${index}`;
        keys.append(key);
      }
    } else {
      const none = document.createElement('span');
      none.className = 'gamepad-row__none';
      none.textContent = 'Sin asignar';
      keys.append(none);
    }

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'button button--ghost button--small gamepad-row__button';
    button.dataset.capture = action.key;
    const capturing = state.gamepadCapture === action.key;
    button.textContent = capturing ? 'Pulsa un botón…' : 'Cambiar';
    button.setAttribute('aria-label', capturing
      ? `Esperando un botón para ${action.label}. Pulsa para cancelar.`
      : `Cambiar la asignación de ${action.label}`);

    row.append(label, keys, button);
    fragment.append(row);
  }

  els.gamepadMap.append(fragment);

  if (focusAction) {
    requestAnimationFrame(() => {
      els.gamepadMap
        .querySelector(`button[data-capture="${focusAction}"]`)
        ?.focus({ preventScroll: true });
    });
  }
}

function refreshGamepadUI() {
  const p1 = primaryGamepad();
  const p2 = secondaryGamepad();
  const canVibrate = gamepadHasVibration(p1) || gamepadHasVibration(p2);

  els.gamepadTest.disabled = !canVibrate;
  els.gamepadSwap.disabled = connectedGamepads().length < 2;
  els.gamepadStick.checked = state.gamepadStick;
  els.gamepadVibration.checked = state.gamepadVibration;

  const statusKey = `${p1 ? p1.id : '-'}|${p2 ? p2.id : '-'}|${canVibrate}`;
  if (statusKey === state.gamepadStatusKey) return;
  state.gamepadStatusKey = statusKey;

  const describe = (pad) => {
    if (!pad) return 'sin mando';
    return `${pad.id.slice(0, 28)}${gamepadHasVibration(pad) ? ' · vibración' : ''}`;
  };

  els.gamepadStatus.textContent = (p1 || p2)
    ? `Jugador 1: ${describe(p1)} · Jugador 2: ${describe(p2)}`
    : 'Conecta uno o dos mandos USB o Bluetooth y pulsa un botón.';
}

function toggleGamepadCapture(actionKey) {
  if (!activeGamepad()) {
    setGamepadFeedback('Conecta al menos un mando y pulsa un botón para poder asignarlo.', 'error');
    return;
  }

  if (state.gamepadCapture === actionKey) {
    state.gamepadCapture = null;
    setGamepadFeedback('');
    renderGamepadMapping(actionKey);
    return;
  }

  state.gamepadCapture = actionKey;
  const action = GAMEPAD_ACTIONS.find((item) => item.key === actionKey);
  setGamepadFeedback(`Pulsa un botón del mando para asignarlo a ${action ? action.label : actionKey}. Vuelve a pulsar “Cambiar” para cancelar.`);
  renderGamepadMapping(actionKey);
}

function assignGamepadButton(actionKey, buttonIndex) {
  const mapping = state.gamepadMapping;

  // A raw button can only belong to one NES control.
  for (const key of Object.keys(mapping)) {
    mapping[key] = mapping[key].filter((value) => value !== buttonIndex);
  }
  mapping[actionKey] = [buttonIndex];

  state.gamepadCapture = null;
  saveGamepadPreferences();
  renderGamepadMapping(actionKey);

  const action = GAMEPAD_ACTIONS.find((item) => item.key === actionKey);
  setGamepadFeedback(`Botón ${buttonIndex} asignado a ${action ? action.label : actionKey}.`, 'success');
  pulseGamepad(80, 0.5, 0.3);
}

let lastGamepadWatch = 0;

function gamepadWatch(now) {
  requestAnimationFrame(gamepadWatch);
  if (now - lastGamepadWatch < 50) return;
  lastGamepadWatch = now;

  syncGamepadSlots();
  const pads = [primaryGamepad(), secondaryGamepad()];
  refreshGamepadUI();

  if (!pads[0] && !pads[1]) {
    state.gamepadPressed = [[], []];
    return;
  }

  const newlyPressed = [[], []];
  for (let slot = 0; slot < 2; slot++) {
    const pad = pads[slot];
    const pressed = pad ? pad.buttons.map((button) => Boolean(button && button.pressed)) : [];
    const previous = state.gamepadPressed[slot] || [];
    newlyPressed[slot] = pressed.map((value, index) => value && !previous[index]);
    state.gamepadPressed[slot] = pressed;
  }

  if (state.gamepadCapture) {
    for (let slot = 0; slot < 2; slot++) {
      const index = newlyPressed[slot].findIndex(Boolean);
      if (index >= 0) {
        assignGamepadButton(state.gamepadCapture, index);
        return;
      }
    }
    return;
  }

  if (
    state.gamepadVibration
    && state.running
    && !state.paused
    && document.body.dataset.view === 'player'
    && !document.querySelector('dialog[open]')
  ) {
    const mapping = state.gamepadMapping;
    const feedbackButtons = [
      ...mapping.a,
      ...mapping.b,
      ...mapping.start,
      ...mapping.select,
    ];
    for (let slot = 0; slot < 2; slot++) {
      if (feedbackButtons.some((index) => newlyPressed[slot][index])) {
        pulseGamepad(30, 0.4, 0.2, pads[slot]);
      }
    }
  }
}

function paintTouchButtons() {
  for (const button of $$('[data-bit]', els.touchPad)) {
    const bit = Number(button.dataset.bit);
    button.classList.toggle('is-pressed', Boolean((state.touchBits & bit) || (state.keyboardBits & bit)));
  }
}

function recomputeTouchBits() {
  let bits = 0;
  for (const value of state.touchPointers.values()) bits |= value;
  state.touchBits = bits;
  paintTouchButtons();
}

function touchBitAt(x, y) {
  const hit = document.elementFromPoint(x, y);
  const button = hit instanceof Element ? hit.closest('[data-bit]') : null;
  return button && els.touchPad.contains(button) ? Number(button.dataset.bit) : 0;
}

function bindTouchControls() {
  els.touchPad.addEventListener('pointerdown', (event) => {
    const target = event.target instanceof Element ? event.target.closest('[data-bit]') : null;
    if (!target) return;
    event.preventDefault();
    if (target.setPointerCapture) {
      try { target.setPointerCapture(event.pointerId); } catch { /* synthetic pointer */ }
    }
    state.touchPointers.set(event.pointerId, Number(target.dataset.bit));
    recomputeTouchBits();
  });

  els.touchPad.addEventListener('pointermove', (event) => {
    if (!state.touchPointers.has(event.pointerId)) return;
    event.preventDefault();
    const bit = touchBitAt(event.clientX, event.clientY);
    if (bit) state.touchPointers.set(event.pointerId, bit);
    else state.touchPointers.delete(event.pointerId);
    recomputeTouchBits();
  });

  const release = (event) => {
    if (!state.touchPointers.has(event.pointerId)) return;
    state.touchPointers.delete(event.pointerId);
    recomputeTouchBits();
  };

  els.touchPad.addEventListener('pointerup', release);
  els.touchPad.addEventListener('pointercancel', release);
  els.touchPad.addEventListener('lostpointercapture', release);

  // Keyboard and screen-reader activation of the on-screen buttons. Pointer
  // taps already go through pointerdown/pointerup, so skip those (detail > 0).
  els.touchPad.addEventListener('click', (event) => {
    if (event.detail !== 0) return;
    const target = event.target instanceof Element ? event.target.closest('[data-bit]') : null;
    if (!target) return;
    const bit = Number(target.dataset.bit);
    state.keyboardBits |= bit;
    paintTouchButtons();
    window.setTimeout(() => {
      state.keyboardBits &= ~bit;
      paintTouchButtons();
    }, 120);
  });
}

function onKeyDown(event) {
  unlockAudio();

  if (!isPlaying() || hasOpenDialog() || isEditableTarget(event.target)) return;

  if (event.code === 'Space') {
    if (isActivatableTarget(event.target)) return;
    event.preventDefault();
    if (!event.repeat) setPaused(!state.paused);
    return;
  }

  if (event.code === 'Enter' && isActivatableTarget(event.target)) return;

  if (event.code === 'KeyR' && !event.repeat) {
    event.preventDefault();
    resetGame();
    return;
  }

  if (event.code === 'KeyF' && !event.repeat) {
    event.preventDefault();
    toggleFullscreen();
    return;
  }

  if (event.code === 'KeyM' && !event.repeat) {
    event.preventDefault();
    toggleMute();
    return;
  }

  const bit = KEYMAP[event.code];
  if (bit) {
    // Keep Shift available for Shift+Tab focus navigation.
    if (event.code !== 'ShiftLeft' && event.code !== 'ShiftRight') event.preventDefault();
    state.keyboardBits |= bit;
    paintTouchButtons();
  }
}

function onKeyUp(event) {
  const bit = KEYMAP[event.code];
  if (!bit) return;
  state.keyboardBits &= ~bit;
  paintTouchButtons();
}

/* ------------------------------------------------------------------ playback actions */

function updatePauseUI() {
  els.stagePaused.hidden = !state.paused;
  els.stage.dataset.state = state.paused ? 'paused' : 'running';
  els.pauseGame.setAttribute('aria-label', state.paused ? 'Reanudar' : 'Pausar');
  els.pauseGame.title = state.paused ? 'Reanudar (Espacio)' : 'Pausar (Espacio)';
  const use = els.pauseGame.querySelector('use');
  if (use) use.setAttribute('href', state.paused ? '#i-play' : '#i-pause');
}

function setPaused(paused, { silent = false } = {}) {
  if (!state.romLoaded) return;

  state.paused = Boolean(paused);
  state.running = !state.paused;
  state.acc = 0;
  state.lastTime = performance.now();
  updatePauseUI();

  if (state.paused) {
    state.keyboardBits = 0;
    state.touchPointers.clear();
    recomputeTouchBits();
    suspendAudio();
    if (!silent) toast('Juego en pausa.');
  } else {
    if (!silent) toast('Continuamos.');
    startLoop();
    ensureAudio();
  }
}

function resetGame() {
  if (!state.romLoaded) return;
  state.api.reset();
  state.acc = 0;
  state.lastTime = performance.now();
  if (state.paused) setPaused(false, { silent: true });
  startLoop();
  toast('Consola reiniciada.', 'success');
}

function captureScreenshot() {
  if (!state.romLoaded) return;
  const canvas = document.createElement('canvas');
  canvas.width = SCREEN_W * 3;
  canvas.height = SCREEN_H * 3;
  const context = canvas.getContext('2d');
  if (!context) {
    toast('No se pudo crear la captura.', 'error');
    return;
  }
  context.imageSmoothingEnabled = false;
  context.drawImage(els.screen, 0, 0, canvas.width, canvas.height);
  canvas.toBlob((blob) => {
    if (!blob) {
      toast('No se pudo guardar la captura.', 'error');
      return;
    }
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `koones-${slugify(state.romName)}.png`;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    toast('Captura guardada.', 'success');
  }, 'image/png');
}

async function toggleFullscreen() {
  try {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
    } else if (typeof els.playerView.requestFullscreen === 'function') {
      await els.playerView.requestFullscreen({ navigationUI: 'hide' });
    } else {
      throw new Error('Fullscreen API no disponible');
    }
  } catch {
    toast('La pantalla completa no está disponible en este navegador.', 'error');
  }
}

function updateFullscreenUI() {
  const active = document.fullscreenElement === els.playerView;
  els.fullscreenGame.setAttribute('aria-pressed', String(active));
  els.fullscreenGame.setAttribute('aria-label', active ? 'Salir de pantalla completa' : 'Pantalla completa');
  els.fullscreenGame.title = active ? 'Salir de pantalla completa (F)' : 'Pantalla completa (F)';
  const use = els.fullscreenGame.querySelector('use');
  if (use) use.setAttribute('href', active ? '#i-minimize' : '#i-maximize');
}

/* ------------------------------------------------------------------ ROM loading */

async function loadGlue() {
  if (typeof window.createNesModule === 'function') return window.createNesModule;

  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    const scriptUrl = new URL(CORE_SCRIPT, document.baseURI);
    scriptUrl.searchParams.set('v', CORE_VERSION);
    script.src = scriptUrl.href;
    script.async = true;
    script.onload = () => {
      if (typeof window.createNesModule === 'function') resolve(window.createNesModule);
      else reject(new Error('El núcleo no expuso createNesModule.'));
    };
    script.onerror = () => reject(new Error('No se pudo cargar el núcleo WebAssembly.'));
    document.head.append(script);
  });
}

async function initEmulator() {
  if (state.ready) return;
  const createNesModule = await loadGlue();
  const module = await createNesModule({
    locateFile: (path) => {
      const fileUrl = new URL(`vendor/nes/${path}`, document.baseURI);
      fileUrl.searchParams.set('v', CORE_VERSION);
      return fileUrl.href;
    },
  });

  state.module = module;
  state.api = {
    init: module._nes_init,
    romBuffer: module._nes_rom_buffer,
    loadRom: module._nes_load_rom,
    reset: module._nes_reset,
    powerOn: module._nes_power_on,
    frame: module._nes_frame,
    runCycles: module._nes_run_cycles,
    framebuffer: module._nes_framebuffer,
    setButtons: module._nes_set_buttons,
    audioBuffer: module._nes_audio_buffer,
    audioBufferR: module._nes_audio_buffer_r,
    audioCount: module._nes_audio_sample_count,
    audioClear: module._nes_audio_clear,
    resetPins: module._nes_reset_pins,
    sram: module._nes_sram,
    sramSize: module._nes_sram_size,
    hasBattery: module._nes_has_battery,
    saveState: module._nes_save_state,
    saveStateSize: module._nes_save_state_size,
    stateLoadBuffer: module._nes_state_load_buffer,
    loadState: module._nes_load_state,
    cpuRegs: module._nes_cpu_regs,
  };

  state.api.init(44100);
  state.api.resetPins();

  const gl = els.screen.getContext('2d', { alpha: false, desynchronized: true });
  if (!gl) throw new Error('Canvas 2D no disponible');
  state.ctx = gl;
  state.imageData = gl.createImageData(SCREEN_W, SCREEN_H);
  state.ready = true;

  els.pickRom.disabled = false;
  els.pickRom2.disabled = false;
  setStatus('Listo. Carga tu ROM .nes para empezar.', 'success');
  updateStateButtons();
}

async function bootRom(bytes, name, { source = 'file' } = {}) {
  if (!state.ready) {
    fail('El emulador aún se está preparando. Inténtalo de nuevo en un segundo.');
    return false;
  }
  if (state.loading) return false;

  const validation = validateRom(bytes);
  if (!validation.ok) {
    fail(validation.message);
    return false;
  }

  state.loading = true;
  setBusy(true);
  setStatus('Cargando ROM…');

  try {
    await new Promise((resolve) => requestAnimationFrame(() => resolve()));

    // Keep the previous cartridge's battery save before swapping.
    saveSram();

    const ptr = state.api.romBuffer();
    state.module.HEAPU8.set(bytes, ptr);
    // Start the audio context first: FCEUmm picks its output sample rate
    // while loading the ROM, and it must match the Web Audio context.
    await ensureAudio();
    const ok = state.api.loadRom(bytes.length);

    if (!ok) {
      teardownAfterLoadFailure(
        `No se pudo cargar la ROM (mapper ${validation.info.mapper}). Prueba con otro archivo.`,
      );
      return false;
    }

    const info = validation.info;
    state.romLoaded = true;
    state.powered = true;
    state.loading = false;
    state.romInfo = {
      ...info,
      battery: info.battery || Boolean(state.api.hasBattery()),
      size: bytes.length,
    };
    state.romName = name;
    document.title = `${name} — KooNES`;
    // Key by content, not file name, so renaming a ROM keeps its saves.
    state.romKey = `${crc32(bytes).toString(16)}|${bytes.length}|${info.mapper}`;
    state.paused = false;
    state.running = true;
    state.acc = 0;
    state.lastTime = performance.now();
    state.sramTick = 0;
    state.frameCount = 0;
    updatePauseUI();

    updateRomUI();
    loadSram();
    updateStateButtons();

    showPlayer(true);
    startLoop();
    ensureAudio();
    setStatus('');
    toast(
      source === 'url'
        ? 'ROM cargada desde la URL.'
        : source === 'collection'
          ? 'Juego cargado desde la colección.'
          : 'ROM cargada. ¡A jugar!',
      'success',
    );
    return true;
  } catch (error) {
    console.error('[KooNES] Error al cargar la ROM.', error);
    teardownAfterLoadFailure('No se pudo iniciar la ROM. Prueba con otro archivo.');
    return false;
  } finally {
    state.loading = false;
    setBusy(false);
  }
}

function teardownAfterLoadFailure(message) {
  state.romLoaded = false;
  state.powered = false;
  state.running = false;
  state.paused = false;
  state.romInfo = null;
  state.romKey = null;
  state.romName = '';
  document.title = BASE_TITLE;
  state.keyboardBits = 0;
  state.touchPointers.clear();
  recomputeTouchBits();
  suspendAudio();
  updatePauseUI();
  els.stageLoader.hidden = true;
  updateStateButtons();
  showPlayer(false);
  fail(message);
}

async function loadRomFromUrl(url) {
  if (!state.ready) {
    fail('El emulador aún no está listo.');
    return false;
  }
  if (state.loading) return false;

  setStatus('Descargando ROM…');
  try {
    const resolved = new URL(url, location.href);
    const response = await fetch(resolved, { mode: 'cors' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const contentLength = Number(response.headers.get('content-length'));
    if (Number.isFinite(contentLength) && contentLength > MAX_ROM_BYTES) {
      throw new Error('La ROM remota supera 4 MB');
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    const name = decodeURIComponent(resolved.pathname.split('/').pop() || 'rom.nes');
    return await bootRom(bytes, name, { source: 'url' });
  } catch (error) {
    console.warn('[KooNES] No se pudo descargar la ROM.', error);
    fail('No se pudo descargar la ROM. Comprueba la URL y que el servidor permita CORS.');
    return false;
  }
}

async function handleFile(file) {
  if (!file) return;
  if (!state.ready) {
    fail('El emulador aún se está preparando. Inténtalo de nuevo en un segundo.');
    return;
  }

  if (file.size > MAX_ROM_BYTES) {
    fail(`La ROM ocupa ${formatKB(file.size)}; el límite es 4 MB.`);
    return;
  }

  if (els.settingsDialog.open) els.settingsDialog.close();
  ensureAudio();

  let bytes;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
  } catch (error) {
    console.error('[KooNES] No se pudo leer el archivo.', error);
    fail('No se pudo leer el archivo. Comprueba los permisos del navegador.');
    return;
  }

  await bootRom(bytes, file.name || 'rom.nes', { source: 'file' });
}

function updateRomUI() {
  els.romName.textContent = state.romName || 'ROM';
  const info = state.romInfo;
  if (!info) {
    els.romMeta.textContent = '';
    return;
  }
  const parts = [
    `Mapper ${info.mapper}`,
    `PRG ${info.prgKB} KB`,
    info.chrKB ? `CHR ${info.chrKB} KB` : 'CHR RAM',
  ];
  if (info.battery) parts.push('Batería');
  els.romMeta.textContent = parts.join(' · ');
  els.resumeSession.hidden = true;
}

function setBusy(busy) {
  els.pickRom.disabled = busy || !state.ready;
  els.pickRom2.disabled = busy || !state.ready;
  els.stageLoader.hidden = !(busy && state.romLoaded);
  els.homeView.setAttribute('aria-busy', String(busy));
  els.playerView.setAttribute('aria-busy', String(busy));
  updateStateButtons();
}

/* ------------------------------------------------------------------ dialogs */

function openModal(dialog) {
  if (!dialog || dialog.open) return;
  if (isPlaying() && !state.paused) {
    state.resumeAfterDialog = true;
    setPaused(true, { silent: true });
  } else {
    state.resumeAfterDialog = false;
  }
  if (dialog === els.settingsDialog) refreshSettings();
  dialog.showModal();
}

function bindDialogClose(dialog) {
  dialog.addEventListener('close', () => {
    if (!state.resumeAfterDialog) return;
    state.resumeAfterDialog = false;
    if (state.romLoaded && !state.loading && !state.paused) return;
    if (state.romLoaded && !state.loading && document.body.dataset.view === 'player') {
      setPaused(false, { silent: true });
    }
  });
}

/* ------------------------------------------------------------------ drag & drop */

function dataTransferHasFiles(event) {
  const types = event.dataTransfer && event.dataTransfer.types;
  if (!types) return false;
  return Array.from(types).includes('Files');
}

let dragDepth = 0;

function bindDragAndDrop() {
  document.addEventListener('dragenter', (event) => {
    if (!dataTransferHasFiles(event)) return;
    event.preventDefault();
    dragDepth++;
    els.romForm.classList.add('is-dragover');
  });

  document.addEventListener('dragover', (event) => {
    if (!dataTransferHasFiles(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  });

  document.addEventListener('dragleave', (event) => {
    if (event.relatedTarget === null) {
      dragDepth = 0;
      els.romForm.classList.remove('is-dragover');
      return;
    }
    if (!dataTransferHasFiles(event)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) els.romForm.classList.remove('is-dragover');
  });

  document.addEventListener('drop', (event) => {
    if (!dataTransferHasFiles(event)) return;
    event.preventDefault();
    dragDepth = 0;
    els.romForm.classList.remove('is-dragover');
    const file = event.dataTransfer.files && event.dataTransfer.files[0];
    if (file) {
      ensureAudio();
      handleFile(file);
    }
  });
}

/* ------------------------------------------------------------------ game collection */

function normalizeSearch(value) {
  return String(value)
    .toLocaleLowerCase('es')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function collectionCategory(path) {
  const parts = path.split('/').filter(Boolean);
  return parts.length >= 3 ? parts[1] : 'Juegos';
}

function collectionTitle(name) {
  return name.replace(/\.nes$/i, '').replace(/\s+/g, ' ').trim();
}

function setCollectionStatus(message, tone = '') {
  els.collectionStatus.textContent = message;
  if (tone) els.collectionStatus.dataset.tone = tone;
  else delete els.collectionStatus.dataset.tone;

  // Keep errors visible when the setup is collapsed behind a loaded library.
  if (tone === 'error' && collection.loaded) {
    els.collectionSetup.open = true;
  }
}

function formatSavedDate(timestamp) {
  if (!timestamp) return '';
  try {
    return new Intl.DateTimeFormat('es', { dateStyle: 'medium', timeStyle: 'short' })
      .format(new Date(timestamp));
  } catch {
    return new Date(timestamp).toLocaleString('es');
  }
}

function updateOfflineUI(saved) {
  const hasCopy = Boolean(saved && saved.bytes && saved.bytes.length);
  els.offlineCard.hidden = !hasCopy;
  els.offlineBadge.hidden = !hasCopy;

  if (collection.loaded) {
    els.collectionSetupSummary.textContent = `Colección cargada · ${collection.roms.length} juegos${hasCopy ? ' · sin conexión' : ''}`;
  }

  if (!hasCopy) {
    els.offlineDetail.textContent = '';
    return;
  }

  const date = formatSavedDate(saved.savedAt);
  els.offlineDetail.textContent = `${saved.name} · ${formatKB(saved.bytes.length)}${date ? ` · ${date}` : ''}`;
  els.offlineBadge.textContent = 'Disponible sin conexión';
}

async function persistOfflineCollection(bytes, name) {
  state.offline.saving = true;
  els.offlineStatus.textContent = 'Guardando una copia para jugar sin conexión…';

  try {
    await saveOfflineCollection(bytes, name);
    state.offline.saved = { bytes, name, savedAt: Date.now() };
    updateOfflineUI(state.offline.saved);
    els.offlineStatus.textContent = 'Copia guardada. Podrás jugar sin conexión.';
  } catch (error) {
    console.warn('[KooNES] No se pudo guardar la copia sin conexión.', error);
    els.offlineStatus.textContent = 'No se pudo guardar la copia sin conexión. La colección seguirá disponible mientras esta pestaña esté abierta.';
  } finally {
    state.offline.saving = false;
  }
}

async function useOfflineCollection() {
  let saved = state.offline.saved;
  if (!saved) {
    try {
      saved = await getOfflineCollection();
    } catch (error) {
      console.warn('[KooNES] No se pudo leer la copia sin conexión.', error);
      saved = null;
    }
  }

  if (!saved) {
    setCollectionStatus('No hay una copia sin conexión. Descarga la colección una vez o abre un ZIP local.', 'error');
    return false;
  }

  state.offline.saved = saved;
  updateOfflineUI(saved);

  try {
    await loadCollectionZip(saved.bytes, saved.name, { persist: false });
    els.offlineStatus.textContent = 'Copia guardada. Podrás jugar sin conexión.';
    setCollectionStatus('Colección guardada cargada. Ya puedes jugar sin conexión.', 'success');
    return true;
  } catch (error) {
    console.warn('[KooNES] La copia sin conexión no se pudo abrir.', error);
    setCollectionStatus('La copia sin conexión está dañada. Bórrala y descarga la colección de nuevo.', 'error');
    return false;
  }
}

async function removeOfflineCollection() {
  try {
    await deleteOfflineCollection();
    state.offline.saved = null;
    updateOfflineUI(null);
    els.offlineStatus.textContent = 'Copia sin conexión borrada. La colección seguirá disponible en esta sesión.';
  } catch (error) {
    console.warn('[KooNES] No se pudo borrar la copia sin conexión.', error);
    els.offlineStatus.textContent = 'No se pudo borrar la copia sin conexión.';
  }
}

async function restoreOfflineCollection() {
  let saved = null;
  try {
    saved = await getOfflineCollection();
  } catch (error) {
    console.warn('[KooNES] No se pudo leer la colección guardada.', error);
  }

  if (!saved) {
    updateOfflineUI(null);
    return;
  }

  state.offline.saved = saved;
  updateOfflineUI(saved);

  try {
    await loadCollectionZip(saved.bytes, saved.name, { persist: false });
    els.offlineStatus.textContent = 'Copia guardada. Podrás jugar sin conexión.';
    if (!state.romLoaded) {
      setCollectionStatus('Colección guardada cargada. Ya puedes jugar sin conexión.', 'success');
    }
  } catch (error) {
    console.warn('[KooNES] La colección guardada no se pudo abrir.', error);
    els.offlineStatus.textContent = 'La copia sin conexión está dañada. Bórrala y descarga la colección de nuevo.';
  }
}

async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  if (location.protocol !== 'http:' && location.protocol !== 'https:') return;
  // Los service workers solo funcionan en HTTPS o en localhost.
  if (!window.isSecureContext) return;

  try {
    await navigator.serviceWorker.register(new URL('sw.js', document.baseURI), {
      scope: './',
      updateViaCache: 'none',
    });
  } catch (error) {
    console.warn('[KooNES] No se pudo activar el modo sin conexión.', error);
  }
}

function updateCollectionProgress(received, total) {
  const hasTotal = Number.isFinite(total) && total > 0;
  if (hasTotal) {
    const percent = Math.min(100, Math.round((received / total) * 100));
    els.collectionProgressBar.value = percent;
    els.collectionProgressValue.textContent = `${percent} % · ${formatKB(received)} / ${formatKB(total)}`;
  } else {
    els.collectionProgressBar.removeAttribute('value');
    els.collectionProgressValue.textContent = formatKB(received);
  }
}

function showCollectionProgress(label) {
  els.collectionProgress.hidden = false;
  els.collectionProgressLabel.textContent = label;
  els.collectionProgressValue.textContent = '';
  els.collectionProgressBar.removeAttribute('value');
}

function focusGameSearch() {
  if (!els.libraryDialog.open) return;
  if (window.matchMedia('(pointer: coarse)').matches) return;
  requestAnimationFrame(() => els.gameSearch.focus());
}

function openLibrary() {
  openModal(els.libraryDialog);
  updateOfflineUI(state.offline.saved);
  if (collection.loaded) {
    els.library.hidden = false;
    els.collectionSetup.open = false;
    focusGameSearch();
  } else {
    els.library.hidden = true;
    els.collectionSetup.open = true;
  }
}

function cancelCollectionDownload() {
  if (!collection.downloading) return;
  collection.token++;
  collection.abortController?.abort();
  collection.abortController = null;
  collection.downloading = false;
  els.collectionProgress.hidden = true;
  els.downloadCollection.disabled = false;
  els.openCollectionZip.disabled = false;
  setCollectionStatus('Descarga cancelada.');
}

async function downloadCollection() {
  if (collection.downloading) return;

  if (navigator.onLine === false) {
    const used = await useOfflineCollection();
    if (!used) {
      setCollectionStatus('Estás sin conexión. Conéctate una vez para descargar la colección o abre un ZIP local.', 'error');
    }
    return;
  }

  collection.downloading = true;
  const token = ++collection.token;
  const controller = new AbortController();
  collection.abortController = controller;

  els.collectionFallback.hidden = true;
  setCollectionStatus('');
  showCollectionProgress('Conectando con archive.org…');
  els.downloadCollection.disabled = true;
  els.openCollectionZip.disabled = true;

  try {
    const response = await fetch(COLLECTION_PROXY, {
      cache: 'no-store',
      signal: controller.signal,
    });

    if (!response.ok) throw new Error(`El servidor respondió ${response.status}.`);
    const contentType = response.headers.get('content-type') || '';
    if (!contentType.includes('zip')) {
      throw new Error('La respuesta no es un archivo ZIP.');
    }

    const lengthHeader = Number(response.headers.get('content-length'));
    const total = Number.isFinite(lengthHeader) && lengthHeader > 0 ? lengthHeader : 0;
    if (total > MAX_COLLECTION_BYTES) {
      throw new Error('La colección supera el límite de 64 MB.');
    }
    if (!response.body) throw new Error('El navegador no permite leer la descarga.');

    els.collectionProgressLabel.textContent = 'Descargando colección…';
    const reader = response.body.getReader();
    const chunks = [];
    let received = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      chunks.push(value);
      received += value.byteLength;
      if (received > MAX_COLLECTION_BYTES) {
        controller.abort();
        throw new Error('La colección supera el límite de 64 MB.');
      }
      updateCollectionProgress(received, total);
    }

    if (token !== collection.token) return;

    const bytes = new Uint8Array(received);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }

    els.collectionProgressLabel.textContent = 'Preparando biblioteca…';
    await loadCollectionZip(bytes, `${COLLECTION_LABEL}.zip`, { token });
  } catch (error) {
    if (error && error.name === 'AbortError') return;
    console.warn('[KooNES] No se pudo descargar la colección.', error);
    if (token === collection.token) {
      if (state.offline.saved) {
        setCollectionStatus('No se pudo conectar. Abro la copia guardada en este dispositivo…', 'error');
        await useOfflineCollection();
      } else {
        setCollectionStatus('No se pudo descargar la colección. Comprueba tu conexión o descarga el ZIP manualmente y ábrelo con “Abrir ZIP”.', 'error');
        els.collectionFallback.hidden = false;
      }
    }
  } finally {
    if (token === collection.token) {
      collection.downloading = false;
      collection.abortController = null;
      els.collectionProgress.hidden = true;
      els.downloadCollection.disabled = false;
      els.openCollectionZip.disabled = false;
    }
  }
}

async function loadCollectionZip(bytes, name, { token = collection.token, persist = true } = {}) {
  if (bytes.length > MAX_COLLECTION_BYTES) {
    throw new Error('El ZIP supera el límite de 64 MB.');
  }

  setCollectionStatus('Leyendo la colección…');
  await new Promise((resolve) => requestAnimationFrame(resolve));

  const { entries } = readZipDirectory(bytes);
  if (token !== collection.token) return false;

  const roms = entries
    .filter((entry) => {
      if (entry.isDirectory || entry.encrypted) return false;
      if (!/\.nes$/i.test(entry.path)) return false;
      if (entry.path.startsWith('__MACOSX/')) return false;
      return !entry.path.split('/').some((part) => part.startsWith('._'));
    })
    .map((entry, index) => ({
      ...entry,
      id: index,
      category: collectionCategory(entry.path),
      title: collectionTitle(entry.name),
    }));

  if (!roms.length) {
    throw new Error('El ZIP no contiene archivos .nes.');
  }

  collection.zipBytes = bytes;
  collection.roms = roms;
  collection.loaded = true;
  collection.sourceName = name;
  collection.filter = '';
  collection.playing = false;

  els.gameSearch.value = '';
  els.library.hidden = false;
  els.libraryDialog.classList.add('has-library');
  els.collectionSetup.open = false;
  els.collectionSetupSummary.textContent = `Colección cargada · ${roms.length} juegos${state.offline.saved ? ' · sin conexión' : ''}`;
  els.gameSource.textContent = name;
  els.collectionFallback.hidden = true;
  renderLibrary();
  setCollectionStatus(`Listo: ${roms.length} juegos disponibles. Elige uno para jugar.`, 'success');
  if (persist) void persistOfflineCollection(bytes, name);
  focusGameSearch();
  return true;
}

async function handleCollectionFile(event) {
  const file = event.target.files && event.target.files[0];
  event.target.value = '';
  if (!file) return;

  if (!/\.zip$/i.test(file.name) && file.type !== 'application/zip') {
    setCollectionStatus('Selecciona un archivo .zip.', 'error');
    return;
  }
  if (file.size > MAX_COLLECTION_BYTES) {
    setCollectionStatus('El ZIP supera el límite de 64 MB.', 'error');
    return;
  }

  if (collection.downloading) cancelCollectionDownload();
  const token = ++collection.token;

  showCollectionProgress('Leyendo el ZIP…');
  setCollectionStatus('');
  els.downloadCollection.disabled = true;
  els.openCollectionZip.disabled = true;

  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    await loadCollectionZip(bytes, file.name, { token });
  } catch (error) {
    console.warn('[KooNES] No se pudo leer el ZIP.', error);
    if (token === collection.token) {
      setCollectionStatus('No se pudo leer la colección. Comprueba que sea un ZIP válido con ROMs .nes.', 'error');
    }
  } finally {
    if (token === collection.token) {
      els.collectionProgress.hidden = true;
      els.downloadCollection.disabled = false;
      els.openCollectionZip.disabled = false;
    }
  }
}

function renderLibrary() {
  if (!collection.loaded) return;

  const query = normalizeSearch(collection.filter);
  const filtered = query
    ? collection.roms.filter((rom) => normalizeSearch(`${rom.title} ${rom.category} ${rom.name}`).includes(query))
    : collection.roms;

  els.gameCount.textContent = query
    ? `${filtered.length} de ${collection.roms.length} juegos`
    : `${collection.roms.length} juegos`;

  els.gameList.replaceChildren();

  if (!filtered.length) {
    const empty = document.createElement('p');
    empty.className = 'library__empty';
    empty.textContent = 'No hay juegos que coincidan con la búsqueda.';
    els.gameList.append(empty);
    return;
  }

  const groups = new Map();
  for (const rom of filtered) {
    if (!groups.has(rom.category)) groups.set(rom.category, []);
    groups.get(rom.category).push(rom);
  }

  const categories = [...groups.keys()].sort((a, b) => {
    if (a === 'Juegos') return -1;
    if (b === 'Juegos') return 1;
    return a.localeCompare(b, 'es', { sensitivity: 'base' });
  });

  const fragment = document.createDocumentFragment();

  for (const category of categories) {
    const section = document.createElement('section');
    section.className = 'game-group';

    const heading = document.createElement('h3');
    heading.textContent = category;

    const list = document.createElement('ul');
    const roms = groups.get(category).slice().sort(
      (a, b) => a.title.localeCompare(b.title, 'es', { numeric: true, sensitivity: 'base' }),
    );

    for (const rom of roms) {
      const item = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'game-row';
      button.dataset.entry = String(rom.id);
      button.title = rom.name;

      const icon = document.createElement('span');
      icon.className = 'game-row__icon';
      icon.setAttribute('aria-hidden', 'true');
      icon.innerHTML = '<svg class="icon"><use href="#i-cartridge"/></svg>';

      const text = document.createElement('span');
      text.className = 'game-row__text';

      const title = document.createElement('span');
      title.className = 'game-row__title';
      title.textContent = rom.title;

      const meta = document.createElement('span');
      meta.className = 'game-row__meta';
      meta.textContent = `${rom.category} · ${formatKB(rom.size)}`;

      text.append(title, meta);

      const action = document.createElement('span');
      action.className = 'game-row__action';
      action.setAttribute('aria-hidden', 'true');
      action.textContent = 'Jugar';

      button.append(icon, text, action);
      item.append(button);
      list.append(item);
    }

    section.append(heading, list);
    fragment.append(section);
  }

  els.gameList.append(fragment);
}

async function playCollectionEntry(rom) {
  if (!collection.loaded || collection.playing || !rom) return;

  collection.playing = true;
  setCollectionStatus(`Cargando ${rom.title}…`);

  try {
    const bytes = await extractZipEntry(collection.zipBytes, rom);
    const ok = await bootRom(bytes, rom.name, { source: 'collection' });

    if (ok) {
      els.libraryDialog.close();
      setCollectionStatus('');
      requestAnimationFrame(() => els.playerTitle.focus({ preventScroll: true }));
    } else if (els.collectionStatus.dataset.tone !== 'error') {
      setCollectionStatus('No se pudo cargar ese juego. Prueba con otro.', 'error');
    }
  } catch (error) {
    console.error('[KooNES] No se pudo extraer el juego.', error);
    setCollectionStatus('No se pudo extraer el juego del ZIP. Prueba a cargar la colección de nuevo.', 'error');
  } finally {
    collection.playing = false;
  }
}

/* ------------------------------------------------------------------ events / boot */

function bindEvents() {
  els.romForm.addEventListener('submit', (event) => event.preventDefault());
  els.romForm.addEventListener('click', (event) => {
    if (event.target === els.romForm) els.romInput.click();
  });

  els.romInput.addEventListener('change', (event) => {
    const file = event.target.files && event.target.files[0];
    event.target.value = '';
    if (file) handleFile(file);
  });

  const pick = () => {
    if (!state.ready) {
      toast('El emulador aún se está preparando…', 'error');
      return;
    }
    ensureAudio();
    els.romInput.click();
  };

  els.pickRom.addEventListener('click', pick);
  els.pickRom2.addEventListener('click', pick);
  els.resumeSession.addEventListener('click', resumeSession);

  els.brandHome.addEventListener('click', (event) => {
    event.preventDefault();
    if (state.romLoaded) goHome();
    else window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  els.backHome.addEventListener('click', goHome);
  els.pauseGame.addEventListener('click', () => setPaused(!state.paused));
  els.resumeGame.addEventListener('click', () => setPaused(false));
  els.resetGame.addEventListener('click', resetGame);
  els.captureGame.addEventListener('click', captureScreenshot);
  els.muteGame.addEventListener('click', toggleMute);
  els.fullscreenGame.addEventListener('click', toggleFullscreen);

  els.openLibrary.addEventListener('click', openLibrary);
  els.openLibraryCta.addEventListener('click', openLibrary);
  els.openHelp.addEventListener('click', () => openModal(els.helpDialog));
  els.openSettings.addEventListener('click', () => openModal(els.settingsDialog));
  bindDialogClose(els.libraryDialog);
  bindDialogClose(els.helpDialog);
  bindDialogClose(els.settingsDialog);

  els.downloadCollection.addEventListener('click', downloadCollection);
  els.cancelCollection.addEventListener('click', cancelCollectionDownload);
  els.openCollectionZip.addEventListener('click', () => {
    if (collection.downloading) cancelCollectionDownload();
    els.collectionInput.click();
  });
  els.collectionInput.addEventListener('change', handleCollectionFile);
  els.offlineLoad.addEventListener('click', useOfflineCollection);
  els.offlineDelete.addEventListener('click', removeOfflineCollection);
  window.addEventListener('offline', () => {
    toast(
      state.offline.saved
        ? 'Sin conexión. La colección guardada sigue disponible.'
        : 'Sin conexión. Puedes cargar ROMs locales; descargar la colección necesita internet.',
    );
  });
  els.gameSearch.addEventListener('input', () => {
    collection.filter = els.gameSearch.value;
    renderLibrary();
  });
  els.gameList.addEventListener('click', (event) => {
    const button = event.target instanceof Element
      ? event.target.closest('button[data-entry]')
      : null;
    if (!button) return;
    const rom = collection.roms[Number(button.dataset.entry)];
    if (rom) playCollectionEntry(rom);
  });

  els.volume.addEventListener('input', () => setVolume(els.volume.value, false));
  els.volume.addEventListener('change', () => setVolume(els.volume.value, true));
  els.crtToggle.addEventListener('change', () => {
    state.crt = els.crtToggle.checked;
    document.body.classList.toggle('crt-off', !state.crt);
    writePrefs();
  });

  els.saveState.addEventListener('click', saveState);
  els.loadState.addEventListener('click', loadState);

  els.gamepadMap.addEventListener('click', (event) => {
    const button = event.target instanceof Element
      ? event.target.closest('button[data-capture]')
      : null;
    if (!button) return;
    toggleGamepadCapture(button.dataset.capture);
  });
  els.gamepadStick.addEventListener('change', () => {
    state.gamepadStick = els.gamepadStick.checked;
    saveGamepadPreferences();
    setGamepadFeedback(state.gamepadStick
      ? 'Stick izquierdo activado.'
      : 'Stick izquierdo desactivado.');
  });
  els.gamepadVibration.addEventListener('change', () => {
    state.gamepadVibration = els.gamepadVibration.checked;
    saveGamepadPreferences();
    if (!state.gamepadVibration) {
      setGamepadFeedback('Vibración desactivada.');
      return;
    }
    if (!activeGamepad()) {
      setGamepadFeedback('Vibración activada. Conecta un mando compatible para notarla.', 'success');
      return;
    }
    pulseGamepad(150, 0.6, 0.35).then((ok) => {
      setGamepadFeedback(
        ok
          ? 'Vibración activada. Se probará al pulsar A, B, Start o Select.'
          : 'Vibración activada, pero este mando no la admite.',
        ok ? 'success' : 'error',
      );
    });
  });
  els.gamepadTest.addEventListener('click', async () => {
    const ok = await pulseGamepad(250, 0.9, 0.5);
    setGamepadFeedback(
      ok ? 'Vibración enviada.' : 'Este mando no admite vibración.',
      ok ? 'success' : 'error',
    );
  });
  els.gamepadReset.addEventListener('click', () => {
    state.gamepadMapping = cloneDefaultGamepadMapping();
    state.gamepadCapture = null;
    saveGamepadPreferences();
    renderGamepadMapping();
    setGamepadFeedback('Botones restablecidos a la configuración predeterminada.', 'success');
  });
  els.gamepadSwap.addEventListener('click', () => {
    const [first, second] = state.gamepadSlots;
    if (first === null || second === null) {
      setGamepadFeedback('Conecta dos mandos para intercambiar los jugadores.', 'error');
      return;
    }
    // Swap the current players and remember the promoted pad, so the browser
    // listing it second does not turn it back into Player 2.
    state.gamepadSlots = [second, first];
    state.gamepadPressed = [[], []];
    const promoted = gamepadByIndex(second);
    state.gamepadPreferredId = promoted ? promoted.id : '';
    saveGamepadPreferences();
    state.gamepadStatusKey = '';
    refreshGamepadUI();
    setGamepadFeedback(
      promoted
        ? `Hecho: ${promoted.id.slice(0, 40)} pasa a ser el Jugador 1.`
        : 'Jugadores intercambiados.',
      'success',
    );
  });

  els.settingsDialog.addEventListener('close', () => {
    if (state.gamepadCapture) {
      state.gamepadCapture = null;
      renderGamepadMapping();
    }
    setGamepadFeedback('');
  });

  document.addEventListener('keydown', onKeyDown);
  document.addEventListener('keyup', onKeyUp);
  document.addEventListener('fullscreenchange', updateFullscreenUI);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      saveSram();
      if (state.running && !state.paused) setPaused(true, { silent: true });
    }
  });
  window.addEventListener('pagehide', saveSram);
  window.addEventListener('blur', () => {
    state.keyboardBits = 0;
    state.touchPointers.clear();
    recomputeTouchBits();
  });

  window.addEventListener('gamepadconnected', (event) => {
    syncGamepadSlots();
    const slot = state.gamepadSlots.indexOf(event.gamepad.index);
    const player = slot >= 0 ? slot + 1 : 0;
    toast(
      player
        ? `Jugador ${player} conectado: ${event.gamepad.id.slice(0, 32)}`
        : `Mando conectado: ${event.gamepad.id.slice(0, 32)}`,
      'success',
    );
    refreshGamepadUI();
  });
  window.addEventListener('gamepaddisconnected', (event) => {
    const slot = state.gamepadSlots.indexOf(event.gamepad.index);
    if (slot >= 0) state.gamepadPressed[slot] = [];
    syncGamepadSlots();
    if (state.gamepadCapture) {
      state.gamepadCapture = null;
      renderGamepadMapping();
      setGamepadFeedback('Mando desconectado. La asignación se ha cancelado.', 'error');
    }
    toast('Mando desconectado.');
    refreshGamepadUI();
  });

  document.addEventListener('pointerdown', unlockAudio, { passive: true });
  document.addEventListener('keydown', unlockAudio);

  bindTouchControls();
  bindDragAndDrop();
  requestAnimationFrame(gamepadWatch);
}

async function boot() {
  applyPreferences();
  applyGamepadPreferences();
  updateStateButtons();
  if (els.collectionLink) els.collectionLink.href = COLLECTION_URL;
  renderGamepadMapping();
  refreshGamepadUI();
  bindEvents();

  if (location.protocol === 'file:') {
    setStatus('Abre KooNES con un servidor local (por ejemplo: npm start) para cargar el núcleo WebAssembly.', 'error');
    return;
  }

  if (typeof WebAssembly !== 'object') {
    setStatus('Tu navegador no soporta WebAssembly. Prueba la última versión de Chrome, Firefox, Edge o Safari.', 'error');
    return;
  }

  void registerServiceWorker();

  try {
    await initEmulator();
  } catch (error) {
    console.error('[KooNES] No se pudo iniciar el núcleo.', error);
    setStatus('No se pudo iniciar el emulador. Comprueba que los archivos de vendor/nes/ están disponibles.', 'error');
    els.pickRom.disabled = true;
    els.pickRom2.disabled = true;
    return;
  }

  void restoreOfflineCollection();

  const params = new URLSearchParams(location.search);
  const romParam = params.get('rom');
  if (romParam) await loadRomFromUrl(romParam);
}

window.KooNES = {
  version: '1.4.1',
  get ready() { return state.ready; },
  get playing() { return state.romLoaded; },
  get frame() { return state.frameCount; },
  get input() { return state.keyboardBits | state.touchBits; },
  get gamepadInput() { return pollGamepads()[0]; },
  get gamepadInputs() {
    const [p1, p2] = pollGamepads();
    return { p1, p2 };
  },
  get paused() { return state.paused; },
  get audio() {
    return {
      state: state.audio.ctx ? state.audio.ctx.state : 'none',
      sampleRate: state.audio.ctx ? state.audio.ctx.sampleRate : null,
      muted: state.muted,
      volume: state.volume,
      samples: state.audio.samples,
      worklet: Boolean(state.audio.node),
      error: state.audio.lastError,
    };
  },
  get info() {
    return state.romInfo
      ? { name: state.romName, ...state.romInfo }
      : null;
  },
  get collection() {
    return {
      loaded: collection.loaded,
      count: collection.roms.length,
      source: collection.sourceName,
      downloading: collection.downloading,
    };
  },
  get cpu() {
    if (!state.api) return null;
    const ptr = state.api.cpuRegs();
    const b = state.module.HEAPU8.slice(ptr, ptr + 12);
    return {
      pc: b[0] | (b[1] << 8),
      a: b[2],
      x: b[3],
      y: b[4],
      sp: b[5],
      status: b[6],
      frame: b[8] | (b[9] << 8) | (b[10] << 16) | (b[11] << 24),
    };
  },
  get gamepad() {
    const p1 = primaryGamepad();
    const p2 = secondaryGamepad();
    const describe = (pad) => ({
      connected: Boolean(pad),
      id: pad ? pad.id : null,
      canVibrate: gamepadHasVibration(pad),
    });
    return {
      connected: Boolean(p1),
      id: p1 ? p1.id : null,
      players: [describe(p1), describe(p2)],
      mapping: state.gamepadMapping,
      stick: state.gamepadStick,
      vibration: state.gamepadVibration,
      capture: state.gamepadCapture,
      canVibrate: gamepadHasVibration(p1) || gamepadHasVibration(p2),
    };
  },
  loadUrl: (url) => loadRomFromUrl(url),
  loadBytes: (bytes, name = 'depuracion.nes') => bootRom(new Uint8Array(bytes), name, { source: 'debug' }),
};

boot().catch((error) => {
  console.error('[KooNES] Error de inicio:', error);
  setStatus('No se pudo iniciar KooNES. Recarga la página e inténtalo de nuevo.', 'error');
});

