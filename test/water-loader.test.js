import test from 'node:test';
import assert from 'node:assert/strict';
import { loadFirstAvailableWater } from '../public/water-loader.js';

const payload = {
  mode: 'live', source: 'CNEMC WATER', sourceUrl: 'https://example.test',
  observedAt: '2026-12-10T15:00:00+08:00', fetchedAt: '2026-12-10T07:00:00.000Z',
  pollutionIndex: 32, trend: 0, spread: 0.2, medianWaterClass: 2,
  cityCoverage: 1, sectionCount: 1,
  stations: [{
    id: '310000', city: '上海市', province: '上海市', lat: 31.17, lon: 121.48,
    pollutionIndex: 32, waterClass: 2, worstClass: 2, sectionCount: 1,
    trend: 0, dominantIndicator: '氨氮', observedAt: '2026-12-10T15:00:00+08:00'
  }]
};

test('loader falls back from API to static snapshot', async () => {
  const calls = [];
  const result = await loadFirstAvailableWater({
    apiUrl: 'http://local/api/water',
    staticUrl: 'http://local/data/water.json',
    fetchImpl: async (url) => {
      calls.push(url);
      if (String(url).includes('/api/water')) {
        return new Response('unavailable', { status: 503 });
      }
      return new Response(JSON.stringify(payload), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      });
    }
  });
  assert.equal(result.sourceMode, 'static');
  assert.equal(result.data.pollutionIndex, 32);
  assert.equal(calls.length, 2);
});

test('loader can skip the API and read only the static snapshot', async () => {
  const result = await loadFirstAvailableWater({
    apiUrl: null,
    staticUrl: 'http://local/data/water.json',
    fetchImpl: async () => new Response(JSON.stringify(payload), {
      status: 200,
      headers: { 'content-type': 'application/json' }
    })
  });
  assert.equal(result.sourceMode, 'static');
});
