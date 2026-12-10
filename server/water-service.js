import { createDemoWaterData } from './demo-water-data.js';
import { summarizeWaterSnapshot } from './water-data.js';

export const DEFAULT_WATER_TTL_MS = 10 * 60 * 1000;

export function createWaterService({
  source,
  baseline = null,
  ttlMs = DEFAULT_WATER_TTL_MS,
  now = Date.now,
  log = () => {}
} = {}) {
  if (!source || typeof source.fetchSnapshot !== 'function') {
    throw new TypeError('source.fetchSnapshot is required');
  }

  let cache = null;
  let lastData = baseline && Array.isArray(baseline.stations)
    ? { ...baseline }
    : null;
  let pending = null;

  async function refresh() {
    try {
      const snapshot = await source.fetchSnapshot();
      const snapshotSource = snapshot.source || 'CNEMC WATER';
      const data = summarizeWaterSnapshot({
        fetchedAt: snapshot.fetchedAt,
        citySections: snapshot.citySections,
        previousStations: lastData?.source === snapshotSource
          ? lastData.stations
          : [],
        source: snapshotSource,
        sourceUrl: snapshot.sourceUrl
      });
      lastData = data;
      cache = { cachedAt: now(), data };
      return data;
    } catch (error) {
      log(`Water data refresh failed: ${error?.message || error}`);
      if (lastData) {
        return {
          ...lastData,
          mode: 'stale',
          warning: '实时水质刷新失败，当前展示最后一次成功数据。'
        };
      }
      return createDemoWaterData(new Date(now()));
    }
  }

  async function getWaterData() {
    if (cache && now() - cache.cachedAt < ttlMs) {
      return cache.data;
    }

    if (!pending) {
      pending = refresh().finally(() => {
        pending = null;
      });
    }

    return pending;
  }

  return { getWaterData };
}
