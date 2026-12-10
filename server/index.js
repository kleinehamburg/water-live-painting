import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createWaterService } from './water-service.js';
import { createWaterSource } from './water-source.js';
import { createIpeWaterSource } from './ipe-water-source.js';
import { serveStatic } from './static-server.js';

const SECURITY_HEADERS = {
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    "connect-src 'self'",
    "font-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'"
  ].join('; '),
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()'
};

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

export function createAppServer({
  rootDir = process.cwd(),
  getWaterData,
  log = () => {}
} = {}) {
  if (typeof getWaterData !== 'function') {
    throw new TypeError('getWaterData is required');
  }

  return http.createServer(async (req, res) => {
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
      res.setHeader(name, value);
    }

    let pathname;
    try {
      pathname = new URL(req.url, 'http://localhost').pathname;
    } catch {
      res.writeHead(400);
      res.end('Bad Request');
      return;
    }

    if (pathname === '/api/water') {
      if (req.method !== 'GET') {
        res.writeHead(405, { Allow: 'GET' });
        res.end('Method Not Allowed');
        return;
      }

      try {
        const data = await getWaterData();
        sendJson(res, 200, data);
      } catch (error) {
        log(`API route failed: ${error?.message || error}`);
        sendJson(res, 500, { error: 'Water data is temporarily unavailable.' });
      }
      return;
    }

    await serveStatic(req, res, { rootDir, publicDir: 'public', log });
  });
}

async function readBaseline(rootDir) {
  try {
    return JSON.parse(await readFile(
      path.join(rootDir, 'public/data/water.json'),
      'utf8'
    ));
  } catch {
    return null;
  }
}

export function createRuntimeService({ baseline = null, log = console } = {}) {
  const source = process.env.WATER_SOURCE === 'cnemc'
    ? createWaterSource()
    : createIpeWaterSource();
  return createWaterService({
    source,
    baseline,
    log: (message) => {
      if (typeof log.warn === 'function') log.warn(message);
      else if (typeof log.log === 'function') log.log(message);
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const port = Number(process.env.PORT || 4175);
  const host = process.env.HOST || '127.0.0.1';
  const baseline = await readBaseline(process.cwd());
  const service = createRuntimeService({ baseline });
  const server = createAppServer({
    rootDir: process.cwd(),
    getWaterData: service.getWaterData,
    log: (message) => console.warn(message)
  });

  server.listen(port, host, () => {
    console.log(`水相 · live painting: http://${host}:${port}`);
  });
}
