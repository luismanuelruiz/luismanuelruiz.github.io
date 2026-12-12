import { createReadStream, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('.', import.meta.url)));
const port = Number(process.env.PORT) || 5173;
const COLLECTION_URL = 'https://archive.org/download/best-nes-games/Best%20NES%20Games.zip';
const COLLECTION_MAX_BYTES = 64 * 1024 * 1024;
const COLLECTION_USER_AGENT = 'KooNES/1.0 (local NES emulator)';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.nes': 'application/octet-stream',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};

function sendError(res, status, message) {
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(message);
}

async function proxyCollection(req, res) {
  const controller = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) controller.abort();
  });

  const method = req.method === 'HEAD' ? 'HEAD' : 'GET';

  try {
    const upstream = await fetch(COLLECTION_URL, {
      method,
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': COLLECTION_USER_AGENT,
        Accept: 'application/zip, application/octet-stream, */*',
      },
    });

    if (!upstream.ok) {
      sendError(res, 502, `archive.org respondió ${upstream.status}`);
      return;
    }

    const length = Number(upstream.headers.get('content-length'));
    if (Number.isFinite(length) && length > COLLECTION_MAX_BYTES) {
      sendError(res, 413, 'La colección supera el límite permitido.');
      return;
    }

    const headers = {
      'Content-Type': upstream.headers.get('content-type') || 'application/zip',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Disposition': 'attachment; filename="Best NES Games.zip"',
    };
    if (Number.isFinite(length) && length > 0) {
      headers['Content-Length'] = String(length);
    }

    res.writeHead(200, headers);

    if (method === 'HEAD' || !upstream.body) {
      res.end();
      return;
    }

    Readable.fromWeb(upstream.body)
      .on('error', () => {
        if (!res.headersSent) sendError(res, 502, 'Error al transferir la colección');
        else res.destroy();
      })
      .pipe(res);
  } catch (error) {
    if (error && error.name === 'AbortError') return;
    console.error('[KooNES] No se pudo obtener la colección:', error.message);
    if (!res.headersSent) sendError(res, 502, 'No se pudo conectar con archive.org');
    else res.destroy();
  }
}

const server = createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    sendError(res, 405, 'Método no permitido');
    return;
  }

  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  } catch {
    sendError(res, 400, 'Ruta no válida');
    return;
  }

  if (pathname === '/api/collection') {
    proxyCollection(req, res);
    return;
  }

  if (pathname.endsWith('/')) pathname += 'index.html';

  const filePath = resolve(join(root, normalize(pathname)));
  if (filePath !== root && !filePath.startsWith(root + sep)) {
    sendError(res, 403, 'Acceso denegado');
    return;
  }

  let stats;
  try {
    stats = statSync(filePath);
  } catch {
    sendError(res, 404, 'No encontrado');
    return;
  }

  if (stats.isDirectory()) {
    res.writeHead(302, { Location: `${pathname.replace(/\/?$/, '/')}index.html` });
    res.end();
    return;
  }

  const type = MIME[extname(filePath).toLowerCase()] || 'application/octet-stream';
  res.writeHead(200, {
    'Content-Type': type,
    'Content-Length': stats.size,
    'Cache-Control': 'no-cache',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Cross-Origin-Resource-Policy': 'same-origin',
  });

  if (req.method === 'HEAD') {
    res.end();
    return;
  }

  createReadStream(filePath)
    .on('error', () => {
      if (!res.headersSent) sendError(res, 500, 'Error de lectura');
      else res.destroy();
    })
    .pipe(res);
});

server.listen(port, () => {
  console.log(`KooNES listo en http://localhost:${port}/`);
  for (const addresses of Object.values(networkInterfaces())) {
    for (const address of addresses || []) {
      if (address.family === 'IPv4' && !address.internal) {
        console.log(`En tu red local: http://${address.address}:${port}/`);
      }
    }
  }
  console.log('Abre la dirección de tu red local en el móvil (misma Wi-Fi).');
  console.log('Pulsa Ctrl+C para detener el servidor.');
});

