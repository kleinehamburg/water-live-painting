import test from 'node:test';
import assert from 'node:assert/strict';
import { createWaterSource } from '../server/water-source.js';

function row(cityName, level = '2') {
  return [
    cityName, '长江流域', '测试断面', '12-10 15:00', level,
    '15', '7.5', '8', '500', '20', '3', '0.1', '0.05', '1.5', '--', '--'
  ];
}

const cities = Array.from({ length: 14 }, (_, index) => ({
  id: `${110000 + index}`,
  city: `测试市${index}`,
  province: '测试省',
  lat: 30 + index * 0.01,
  lon: 110 + index * 0.01
}));

test('source posts city form fields and skips invalid city responses', async () => {
  const calls = [];
  const fetchImpl = async (url, options) => {
    const body = new URLSearchParams(options.body);
    const id = body.get('AreaID');
    calls.push({ url, options, body });
    if (id === cities[4].id) throw new Error('single city failed');
    if (id === cities[5].id) return new Response('-1', { status: 200 });
    return new Response(JSON.stringify({ result: 1, tbody: [row(cities.find((c) => c.id === id).city)] }), {
      status: 200,
      headers: { 'content-type': 'application/json' }
    });
  };

  const source = createWaterSource({ cities, fetchImpl, minCities: 12, requestDelayMs: 0 });
  const snapshot = await source.fetchSnapshot();

  assert.equal(calls[0].options.method, 'POST');
  assert.equal(calls[0].body.get('action'), 'getRealDatas');
  assert.equal(snapshot.citySections.length, 12);
  assert.ok(snapshot.citySections.every((entry) => entry.sections.length === 1));
});

test('source rejects a batch below the usable-city threshold', async () => {
  const source = createWaterSource({
    cities,
    minCities: 12,
    requestDelayMs: 0,
    fetchImpl: async () => new Response('-1', { status: 200 })
  });
  await assert.rejects(source.fetchSnapshot(), /usable cities/);
});

test('source treats HTTP errors and malformed JSON as city failures', async () => {
  let index = 0;
  const source = createWaterSource({
    cities,
    minCities: 12,
    requestDelayMs: 0,
    fetchImpl: async () => {
      index += 1;
      if (index % 2 === 0) return new Response('oops', { status: 503 });
      return new Response('{bad json', { status: 200 });
    }
  });
  await assert.rejects(source.fetchSnapshot(), /usable cities/);
});
