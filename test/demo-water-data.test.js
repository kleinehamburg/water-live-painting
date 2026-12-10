import test from 'node:test';
import assert from 'node:assert/strict';
import { createDemoWaterData } from '../server/demo-water-data.js';
import { isWaterPayload } from '../server/water-data.js';

test('demo water data satisfies the complete public contract', () => {
  const data = createDemoWaterData(new Date('2026-12-10T08:00:00.000Z'));
  assert.equal(data.mode, 'demo');
  assert.ok(isWaterPayload(data));
  assert.ok(data.stations.length >= 12);
  assert.ok(data.stations.every((station) => (
    station.pollutionIndex >= 0 && station.pollutionIndex <= 100
    && station.lat >= 18 && station.lat <= 54
    && station.lon >= 73 && station.lon <= 135
  )));
});
