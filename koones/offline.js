'use strict';

/*
 * Persistencia local de la colección de juegos para poder usarla sin conexión.
 *
 * El ZIP se guarda completo en IndexedDB (16 MB en la colección de archive.org).
 * Los ROMs se siguen extrayendo bajo demanda desde ese ZIP en memoria, así que
 * no hace falta guardar 134 archivos sueltos ni duplicar los datos.
 */

const DB_NAME = 'koones-offline';
const DB_VERSION = 1;
const STORE = 'collection';
const KEY = 'best-nes-games';

function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB no está disponible en este navegador.'));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('No se pudo abrir el almacenamiento local.'));
  });
}

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Error de almacenamiento local.'));
  });
}

function transactionDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('No se pudo completar la operación.'));
    tx.onabort = () => reject(tx.error || new Error('Operación cancelada.'));
  });
}

export async function saveOfflineCollection(bytes, name) {
  const db = await openDb();
  try {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put({ bytes, name, savedAt: Date.now() }, KEY);
    await transactionDone(tx);
  } finally {
    db.close();
  }
}

export async function getOfflineCollection() {
  const db = await openDb();
  try {
    const tx = db.transaction(STORE, 'readonly');
    const value = await requestResult(tx.objectStore(STORE).get(KEY));
    await transactionDone(tx);
    if (!value || !value.bytes) return null;

    const bytes = value.bytes instanceof Uint8Array
      ? value.bytes
      : new Uint8Array(value.bytes);

    return {
      bytes,
      name: value.name || 'Best NES Games.zip',
      savedAt: Number(value.savedAt) || 0,
    };
  } finally {
    db.close();
  }
}

export async function deleteOfflineCollection() {
  const db = await openDb();
  try {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(KEY);
    await transactionDone(tx);
  } finally {
    db.close();
  }
}
