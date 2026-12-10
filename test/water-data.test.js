import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isWaterPayload,
  normalizeObservedAt,
  parseWaterClass,
  parseWaterValue,
  summarizeCitySections,
  summarizeWaterSnapshot
} from '../server/water-data.js';

test('parseWaterValue reads original span values and ignores missing cells', () => {
  assert.equal(parseWaterValue('<span title="原始值：7.57">7.6</span>'), 7.57);
  assert.equal(parseWaterValue('2.13'), 2.13);
  assert.equal(parseWaterValue('--'), null);
  assert.equal(parseWaterValue(''), null);
});

test('parseWaterClass accepts I to inferior V only', () => {
  assert.equal(parseWaterClass('1'), 1);
  assert.equal(parseWaterClass('6'), 6);
  assert.equal(parseWaterClass('-1'), null);
  assert.equal(parseWaterClass('--'), null);
});

test('normalizeObservedAt assigns Asia/Shanghai offset and rolls back future years', () => {
  assert.equal(
    normalizeObservedAt('12-10 15:00', new Date('2026-12-10T07:00:00Z')),
    '2026-12-10T15:00:00+08:00'
  );
  assert.equal(
    normalizeObservedAt('12-30 15:00', new Date('2026-01-02T00:00:00Z')),
    '2025-12-30T15:00:00+08:00'
  );
});

test('summarizeCitySections computes median class, worst class, and trend', () => {
  const city = {
    id: '310000', city: '上海市', province: '上海市', lat: 31.1744, lon: 121.4833
  };
  const sections = [
    { name: 'a', basin: '长江', observedAt: '2026-12-10T15:00:00+08:00', waterClass: 1, codmn: 2, nh3n: 0.05, tp: 0.02, tn: 1 },
    { name: 'b', basin: '长江', observedAt: '2026-12-10T15:00:00+08:00', waterClass: 3, codmn: 5, nh3n: 0.4, tp: 0.1, tn: 2 },
    { name: 'c', basin: '长江', observedAt: '2026-12-10T15:00:00+08:00', waterClass: 4, codmn: 10, nh3n: 1.1, tp: 0.3, tn: 3 }
  ];
  const station = summarizeCitySections(city, sections, {
    id: '310000', pollutionIndex: 10
  });

  assert.equal(station.waterClass, 3);
  assert.equal(station.worstClass, 4);
  assert.equal(station.sectionCount, 3);
  assert.ok(station.pollutionIndex > 10 && station.pollutionIndex <= 100);
  assert.ok(Number.isFinite(station.trend));
  assert.equal(station.dominantIndicator, '总氮');
});

test('summarizeWaterSnapshot returns a finite public contract', () => {
  const citySections = [
    {
      city: { id: '110000', city: '北京市', province: '北京市', lat: 40.0596, lon: 116.4026 },
      sections: [{ name: 'a', basin: '海河', observedAt: '2026-12-10T15:00:00+08:00', waterClass: 2, codmn: 2, nh3n: 0.1, tp: 0.02, tn: 1 }]
    },
    {
      city: { id: '310000', city: '上海市', province: '上海市', lat: 31.1744, lon: 121.4833 },
      sections: [{ name: 'b', basin: '长江', observedAt: '2026-12-10T15:00:00+08:00', waterClass: 4, codmn: 8, nh3n: 0.8, tp: 0.2, tn: 2 }]
    }
  ];
  const data = summarizeWaterSnapshot({
    fetchedAt: '2026-12-10T07:05:00.000Z',
    citySections
  });

  assert.equal(data.mode, 'live');
  assert.equal(data.cityCoverage, 2);
  assert.equal(data.sectionCount, 2);
  assert.ok(data.pollutionIndex >= 0 && data.pollutionIndex <= 100);
  assert.ok(data.spread >= 0 && data.spread <= 1);
  assert.ok(isWaterPayload(data));
});
