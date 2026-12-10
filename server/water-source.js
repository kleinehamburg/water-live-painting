import { WATER_CITIES } from './water-cities.js';
import { normalizeWaterRows } from './water-data.js';

export const WATER_API_URL =
  'https://szzdjc.cnemc.cn:8070/GJZ/Ajax/Publish.ashx';
export const MIN_USABLE_CITIES = 12;

export function createWaterSource({
  cities = WATER_CITIES,
  fetchImpl = globalThis.fetch,
  now = () => new Date(),
  minCities = MIN_USABLE_CITIES,
  requestDelayMs = 1200
} = {}) {
  async function fetchCity(city, fetchedAt) {
    try {
      const response = await fetchImpl(WATER_API_URL, {
        method: 'POST',
        headers: {
          accept: 'application/json, text/plain, */*',
          'content-type': 'application/x-www-form-urlencoded; charset=UTF-8',
          referer: 'https://szzdjc.cnemc.cn:8070/GJZ/Business/Publish/Main.html',
          'user-agent': 'WaterLivePainting/1.0 (+non-commercial art project)'
        },
        body: new URLSearchParams({
          action: 'getRealDatas',
          AreaID: city.id,
          RiverID: '',
          MNName: '',
          PageIndex: '1',
          PageSize: '100'
        }),
        signal: AbortSignal.timeout(8000)
      });
      if (!response.ok) return null;
      const payload = JSON.parse(await response.text());
      if (!payload || !Array.isArray(payload.tbody)) return null;
      const sections = normalizeWaterRows(payload.tbody, city, fetchedAt);
      return sections.length > 0 ? { city, sections } : null;
    } catch {
      return null;
    }
  }

  async function fetchSnapshot() {
    const fetchedAt = now().toISOString();
    const results = [];
    for (const [index, city] of cities.entries()) {
      if (index > 0 && requestDelayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, requestDelayMs));
      }
      results.push(await fetchCity(city, fetchedAt));
    }
    const citySections = results.filter(Boolean);
    if (citySections.length < minCities) {
      throw new Error(
        `Only ${citySections.length} usable cities returned water data`
      );
    }
    return { fetchedAt, citySections };
  }

  return { fetchSnapshot };
}
