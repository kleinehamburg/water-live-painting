import { WATER_CITIES } from './water-cities.js';

export const IPE_WATER_API_URL =
  'https://www.ipe.org.cn/data_ashx/GetAirData.ashx?xx=getwater_fenye';
export const IPE_WATER_SOURCE_URL =
  'https://www.ipe.org.cn/MapWater/water_2.html?q=2';
export const IPE_PAGE_SIZE = 1000;
export const MIN_IPE_CITIES = 12;

function decodeLegacy(value) {
  let text = String(value || '');
  if (!/%u[0-9a-f]{4}|%[0-9a-f]{2}/i.test(text)) return text;
  text = text.replace(
    /%u([0-9a-f]{4})/gi,
    (_, hex) => String.fromCharCode(parseInt(hex, 16))
  );
  try {
    return decodeURIComponent(text.replace(/\+/g, ' '));
  } catch {
    return text;
  }
}

function stripHtml(value) {
  return decodeLegacy(value)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseIpeWaterClass(value) {
  const text = stripHtml(value)
    .replace(/[Ⅰ]/g, 'I')
    .replace(/[Ⅱ]/g, 'II')
    .replace(/[Ⅲ]/g, 'III')
    .replace(/[Ⅳ]/g, 'IV')
    .replace(/[Ⅴ]/g, 'V')
    .replace(/类/g, '')
    .trim()
    .toUpperCase();

  if (/劣\s*V/.test(text)) return 6;
  if (text === 'V') return 5;
  if (text === 'IV') return 4;
  if (text === 'III') return 3;
  if (text === 'II') return 2;
  if (text === 'I') return 1;
  return null;
}

export function parseIpeWaterRows(html) {
  const rows = [];
  const rowMatches = String(html || '').matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi);
  for (const rowMatch of rowMatches) {
    const cells = Array.from(
      rowMatch[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi),
      (match) => stripHtml(match[1])
    );
    if (cells.length < 4) continue;

    const waterClass = parseIpeWaterClass(cells[3]);
    if (waterClass === null) continue;

    rows.push({
      basin: cells[0],
      region: cells[1],
      name: cells[2],
      waterClass
    });
  }
  return rows;
}

function pageCount(pageHtml) {
  const decoded = decodeLegacy(pageHtml);
  const match = decoded.match(/pager-info[^>]*>\s*\d+\s*\/\s*(\d+)/i)
    || decoded.match(/\b\d+\s*\/\s*(\d+)\b/);
  return Math.max(1, Number(match?.[1]) || 1);
}

function normalizeRegion(value) {
  return String(value || '')
    .replace(/\s+/g, '')
    .replace(/市$/, '');
}

export function createIpeWaterSource({
  cities = WATER_CITIES,
  fetchImpl = globalThis.fetch,
  now = () => new Date(),
  minCities = MIN_IPE_CITIES,
  pageSize = IPE_PAGE_SIZE,
  requestDelayMs = 200
} = {}) {
  const selectedCities = new Map(
    cities.map((city) => [normalizeRegion(city.city), city])
  );

  async function fetchPage(pageIndex, fetchedAt) {
    const body = new URLSearchParams({
      cmd: 'getwater_fenye',
      pageindex: String(pageIndex),
      pagesize: String(pageSize),
      valley: '',
      country: '2',
      province: '0',
      city: '0',
      key: '',
      hdtype: '2',
      jianceshuiti: '',
      guanlijibei: '',
      guanlijibie: '',
      shuiyuandileixing: '',
      heichouchengdu: ''
    }).toString();

    const response = await fetchImpl(IPE_WATER_API_URL, {
      method: 'POST',
      headers: {
        accept: 'application/json, text/plain, */*',
        'content-type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'content-length': String(Buffer.byteLength(body)),
        referer: IPE_WATER_SOURCE_URL,
        'user-agent': 'WaterLivePainting/1.0 (+non-commercial art project)'
      },
      body,
      signal: AbortSignal.timeout(15000)
    });
    if (!response.ok) {
      throw new Error(`IPE water API returned ${response.status}`);
    }

    const payload = await response.json();
    if (!payload || String(payload.isSuccess) !== '1' || typeof payload.Content !== 'string') {
      throw new Error(`IPE water API rejected page ${pageIndex}`);
    }

    return {
      html: decodeLegacy(payload.Content),
      totalPages: pageCount(payload.Page)
    };
  }

  async function fetchSnapshot() {
    const fetchedAt = now().toISOString();
    const first = await fetchPage(1, fetchedAt);
    const pages = [first.html];

    for (let index = 2; index <= first.totalPages; index += 1) {
      if (requestDelayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, requestDelayMs));
      }
      const page = await fetchPage(index, fetchedAt);
      pages.push(page.html);
    }

    const byCity = new Map();
    for (const html of pages) {
      for (const row of parseIpeWaterRows(html)) {
        const city = selectedCities.get(normalizeRegion(row.region));
        if (!city) continue;
        if (!byCity.has(city.id)) byCity.set(city.id, { city, sections: [] });
        byCity.get(city.id).sections.push({
          name: row.name,
          basin: row.basin,
          observedAt: fetchedAt,
          waterClass: row.waterClass,
          codmn: null,
          nh3n: null,
          tp: null,
          tn: null
        });
      }
    }

    const citySections = [...byCity.values()];
    if (citySections.length < minCities) {
      throw new Error(`Only ${citySections.length} usable cities returned IPE water data`);
    }

    return {
      source: 'IPE BLUE MAP',
      sourceUrl: IPE_WATER_SOURCE_URL,
      observedAt: fetchedAt,
      fetchedAt,
      citySections
    };
  }

  return { fetchSnapshot };
}
