import test from 'node:test';
import assert from 'node:assert/strict';
import { createWaterService } from '../server/water-service.js';

const city = {
  id: '310000', city: '上海市', province: '上海市', lat: 31.1744, lon: 121.4833
};

function snapshot(pressure = 3) {
  return {
    fetchedAt: '2026-12-10T07:05:00.000Z',
    citySections: [{
      city,
      sections: [{
        name: 'a', basin: '长江', observedAt: '2026-12-10T15:00:00+08:00',
        waterClass: pressure, codmn: pressure * 2, nh3n: 0.1, tp: 0.05, tn: 1
      }]
    }]
  };
}

test('service computes trend against the provided baseline', async () => {
  const baseline = {
    mode: 'live',
    source: 'CNEMC WATER',
    stations: [{ id: '310000', pollutionIndex: 5 }]
  };
  const service = createWaterService({
    source: { fetchSnapshot: async () => snapshot(4) },
    baseline,
    ttlMs: 0
  });
  const data = await service.getWaterData();
  assert.equal(data.mode, 'live');
  assert.ok(data.stations[0].pollutionIndex > 5);
  assert.ok(data.stations[0].trend > 0);
});

test('service returns stale data after a failed refresh', async () => {
  let fail = false;
  const service = createWaterService({
    source: {
      fetchSnapshot: async () => {
        if (fail) throw new Error('network');
        return snapshot(2);
      }
    },
    ttlMs: 0
  });
  const live = await service.getWaterData();
  fail = true;
  const stale = await service.getWaterData();
  assert.equal(live.mode, 'live');
  assert.equal(stale.mode, 'stale');
  assert.equal(stale.cityCoverage, 1);
  assert.match(stale.warning, /最后一次成功数据/);
});

test('service returns explicit demo data when no snapshot exists', async () => {
  const service = createWaterService({
    source: { fetchSnapshot: async () => { throw new Error('offline'); } },
    ttlMs: 0
  });
  const data = await service.getWaterData();
  assert.equal(data.mode, 'demo');
  assert.ok(data.stations.length >= 12);
});

test('fresh cache and in-flight deduplication avoid repeat requests', async () => {
  let requests = 0;
  let clock = 1000;
  const service = createWaterService({
    source: {
      fetchSnapshot: async () => {
        requests += 1;
        return snapshot(2);
      }
    },
    ttlMs: 10_000,
    now: () => clock
  });
  await Promise.all([service.getWaterData(), service.getWaterData()]);
  clock += 5000;
  await service.getWaterData();
  assert.equal(requests, 1);
});


test('source changes do not produce cross-source trends', async () => {
  const service = createWaterService({
    source: {
      fetchSnapshot: async () => ({
        ...snapshot(3),
        source: 'IPE BLUE MAP',
        sourceUrl: 'https://example.test/water'
      })
    },
    baseline: {
      mode: 'demo',
      source: 'SYNTHETIC WATER DEMO',
      stations: [{ id: '310000', pollutionIndex: 90 }]
    },
    ttlMs: 0
  });
  const data = await service.getWaterData();
  assert.equal(data.mode, 'live');
  assert.equal(data.source, 'IPE BLUE MAP');
  assert.equal(data.stations[0].trend, 0);
});
