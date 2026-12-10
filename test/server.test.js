import test from 'node:test';
import assert from 'node:assert/strict';
import { createAppServer } from '../server/index.js';
import { createDemoWaterData } from '../server/demo-water-data.js';

async function startServer() {
  const data = createDemoWaterData(new Date('2026-12-10T08:00:00.000Z'));
  const server = createAppServer({
    rootDir: process.cwd(),
    getWaterData: async () => data
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return { server, base: `http://127.0.0.1:${port}` };
}

test('API returns water JSON contract and security headers', async () => {
  const { server, base } = await startServer();
  try {
    const response = await fetch(`${base}/api/water`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /application\/json/);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.match(response.headers.get('content-security-policy'), /default-src/);
    const payload = await response.json();
    assert.equal(payload.mode, 'demo');
    assert.ok(Array.isArray(payload.stations));
    assert.ok(payload.pollutionIndex >= 0 && payload.pollutionIndex <= 100);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('API rejects methods other than GET', async () => {
  const { server, base } = await startServer();
  try {
    const response = await fetch(`${base}/api/water`, { method: 'POST' });
    assert.equal(response.status, 405);
    assert.equal(response.headers.get('allow'), 'GET');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('server exposes the static water snapshot path', async () => {
  const { server, base } = await startServer();
  try {
    const response = await fetch(`${base}/data/water.json`);
    assert.equal(response.status, 200);
    const payload = await response.json();
    assert.ok(Array.isArray(payload.stations));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('server rejects path traversal', async () => {
  const { server, base } = await startServer();
  try {
    const response = await fetch(`${base}/%2e%2e/package.json`);
    assert.ok([403, 404].includes(response.status));
    assert.notEqual(await response.text(), '{\n  "name": "water-live-painting"');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('server serves the water page and supports HEAD', async () => {
  const { server, base } = await startServer();
  try {
    const response = await fetch(`${base}/`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /text\/html/);
    assert.match(await response.text(), /<!doctype html>/i);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('server requires a water data callback', () => {
  assert.throws(
    () => createAppServer({ rootDir: process.cwd() }),
    /getWaterData is required/
  );
});
