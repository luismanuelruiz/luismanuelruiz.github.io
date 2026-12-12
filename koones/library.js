'use strict';

/*
 * Minimal ZIP reader for KooNES game collections.
 *
 * It reads the central directory once, then extracts a single entry on demand.
 * Decompression uses the browser's native DecompressionStream('deflate-raw'),
 * so no third-party inflate library is needed.
 */

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
const METHOD_STORED = 0;
const METHOD_DEFLATE = 8;
const MAX_COMMENT = 0xffff;

function decodeName(bytes) {
  // UTF-8 covers the archive's ASCII names and is also the best-effort
  // fallback for legacy CP437 names that contain only ASCII characters.
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

function dataViewFor(bytes) {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

export function readZipDirectory(zipBytes) {
  if (!(zipBytes instanceof Uint8Array)) {
    throw new TypeError('El ZIP debe ser un Uint8Array.');
  }
  if (zipBytes.length < 22) {
    throw new Error('El archivo ZIP está vacío o incompleto.');
  }

  const view = dataViewFor(zipBytes);
  const searchStart = Math.max(0, zipBytes.length - 22 - MAX_COMMENT);
  let eocd = -1;

  for (let i = zipBytes.length - 22; i >= searchStart; i--) {
    if (view.getUint32(i, true) === EOCD_SIGNATURE) {
      eocd = i;
      break;
    }
  }

  if (eocd < 0) {
    throw new Error('No se encontró el directorio central del ZIP.');
  }

  const entryCount = view.getUint16(eocd + 10, true);
  const centralSize = view.getUint32(eocd + 12, true);
  const centralOffset = view.getUint32(eocd + 16, true);

  if (entryCount === 0xffff || centralOffset === 0xffffffff || centralSize === 0xffffffff) {
    throw new Error('Los archivos ZIP64 no están soportados. Usa un ZIP normal.');
  }
  if (centralOffset + centralSize > zipBytes.length) {
    throw new Error('El directorio central del ZIP está dañado.');
  }

  const entries = [];
  let offset = centralOffset;

  for (let i = 0; i < entryCount; i++) {
    if (offset + 46 > zipBytes.length) {
      throw new Error('El directorio central del ZIP está truncado.');
    }
    if (view.getUint32(offset, true) !== CENTRAL_SIGNATURE) {
      throw new Error('Entrada de ZIP no válida.');
    }

    const flags = view.getUint16(offset + 8, true);
    const method = view.getUint16(offset + 10, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const size = view.getUint32(offset + 24, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);

    if (size === 0xffffffff || compressedSize === 0xffffffff || localOffset === 0xffffffff) {
      throw new Error('Los archivos ZIP64 no están soportados. Usa un ZIP normal.');
    }

    if (offset + 46 + nameLength > zipBytes.length) {
      throw new Error('Nombre de archivo ZIP truncado.');
    }

    const rawName = decodeName(
      zipBytes.subarray(offset + 46, offset + 46 + nameLength),
    ).replace(/\\/g, '/');
    const isDirectory = rawName.endsWith('/');
    const cleanPath = rawName.replace(/^\/+/, '');
    const name = cleanPath.split('/').filter(Boolean).pop() || cleanPath;

    entries.push({
      id: entries.length,
      name,
      path: cleanPath,
      size,
      compressedSize,
      method,
      flags,
      localOffset,
      isDirectory,
      encrypted: Boolean(flags & 0x0001),
    });

    offset += 46 + nameLength + extraLength + commentLength;
  }

  return { entries };
}

function localDataOffset(zipBytes, entry) {
  const view = dataViewFor(zipBytes);
  const header = entry.localOffset;

  if (header + 30 > zipBytes.length || view.getUint32(header, true) !== LOCAL_SIGNATURE) {
    throw new Error('Cabecera local de ZIP no válida.');
  }

  const nameLength = view.getUint16(header + 26, true);
  const extraLength = view.getUint16(header + 28, true);
  const start = header + 30 + nameLength + extraLength;

  if (start + entry.compressedSize > zipBytes.length) {
    throw new Error('Los datos del ZIP están truncados.');
  }

  return start;
}

export async function extractZipEntry(zipBytes, entry) {
  if (entry.encrypted) {
    throw new Error('Este ZIP está protegido con contraseña.');
  }
  if (entry.isDirectory) {
    throw new Error('No se puede cargar una carpeta como ROM.');
  }

  const start = localDataOffset(zipBytes, entry);
  const end = start + entry.compressedSize;
  const compressed = zipBytes.subarray(start, end);

  if (entry.method === METHOD_STORED) {
    return zipBytes.slice(start, end);
  }

  if (entry.method !== METHOD_DEFLATE) {
    throw new Error(`Método de compresión ZIP ${entry.method} no soportado.`);
  }

  if (typeof DecompressionStream !== 'function') {
    throw new Error('Este navegador no puede descomprimir ZIP. Prueba con Chrome, Edge, Firefox o Safari recientes.');
  }

  let decompression;
  try {
    decompression = new DecompressionStream('deflate-raw');
  } catch {
    throw new Error('Este navegador no soporta la descompresión ZIP sin procesar.');
  }

  const stream = new Blob([compressed]).stream().pipeThrough(decompression);
  const output = new Uint8Array(await new Response(stream).arrayBuffer());

  if (entry.size > 0 && output.length !== entry.size) {
    throw new Error('El archivo extraído no tiene el tamaño esperado.');
  }

  return output;
}
