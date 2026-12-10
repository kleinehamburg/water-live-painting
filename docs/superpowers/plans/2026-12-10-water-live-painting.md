# 《水相》实时水质生成绘画 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a local `4175` generative painting driven by public Chinese surface-water monitoring data while preserving the existing Pollock-inspired visual language and leaving the `4174` artwork untouched.

**Architecture:** A new water-specific data pipeline fetches 48 city section feeds from CNEMC, normalizes classes and pollutant indicators into an explicit artistic pressure score, caches successful snapshots, and exposes `/api/water`. A generalized WebGL feedback painter consumes that score and maps it to the existing paper/ink/rust visual system, with a Canvas 2D fallback and a static snapshot fallback.

**Tech Stack:** Node.js 20+, native `fetch`, `node:test`, static browser ES modules, WebGL2, Canvas 2D, no runtime dependencies.

**Spec:** `docs/superpowers/specs/2026-12-10-water-live-painting-design.md`

**Implementation update:** During execution the original CNEMC per-city endpoint rate-limited the project. The implemented default source is now IPE Blue Map's public national surface-water list; `server/water-source.js` remains available as the optional `WATER_SOURCE=cnemc` path. IPE pagination, parsing, source-switch trend isolation, and tests are covered by `server/ipe-water-source.js` and `test/ipe-water-source.test.js`.

## Global Constraints

- Local preview must listen on port `4175`; existing `4174` must remain untouched.
- Node.js minimum version is `20`.
- No third-party runtime or frontend dependencies.
- Official source is `https://szzdjc.cnemc.cn:8070/GJZ/Ajax/Publish.ashx`; use `POST application/x-www-form-urlencoded`.
- Every city request uses `action=getRealDatas`, `AreaID=<city id>`, `RiverID=`, `PageIndex=1`, and `PageSize=100`.
- City requests are sequential with a default `1200` ms delay to avoid the official rate limiter.
- Successful refresh requires at least 12 usable cities and 1 valid section in each counted city.
- Data cache TTL is `10 * 60 * 1000`.
- Browser refresh interval is `60_000` ms.
- `pollutionIndex` is an artistic mapping in `0..100`, never an official scientific index.
- UI must state `数据未经审核，仅供参考`.
- Data update smoothing is approximately 24 seconds.
- `prefers-reduced-motion` reduces speed and displacement by at least 60%.
- No map, chart, city ranking, health advice, API key, database, or third-party service.
- Only `LIVE`, `STALE`, `DEMO`, and `OFFLINE` are user-visible connection states.
- Do not deploy publicly in this plan.

## Review Focus

- A metric cell can contain `--`, a plain number, or an HTML span whose `title` contains the unrounded original value; all three must parse or be ignored without producing `NaN`.
- The official API may return `-1`, invalid JSON, HTTP errors, or an empty city while other cities succeed; one bad city must not abort the successful ones.
- The browser may fail `/api/water` but still load `data/water.json`; it must continue painting without falsely showing `LIVE`.
- WebGL2 may be unavailable or lost; the Canvas 2D fallback must still render water-driven color and motion.
- Repeated polling, rapid tab hide/show, and missing previous snapshots must not duplicate refreshes, jump the animation, or invent a trend.

---

### Task 1: City Metadata and Water Aggregation

**Files:**
- Create: `server/water-cities.js`
- Create: `server/water-data.js`
- Test: `test/water-data.test.js`

**Interfaces:**
- Produces: `WATER_CITIES: Array<{id:string, city:string, province:string, lat:number, lon:number}>`
- Produces: `parseWaterValue(value): number | null`
- Produces: `parseWaterClass(value): number | null`
- Produces: `normalizeObservedAt(value, now): string | null`
- Produces: `normalizeWaterRows(rows, city, fetchedAt): WaterSection[]`
- Produces: `summarizeCitySections(city, sections, previousStation?): WaterStation | null`
- Produces: `summarizeWaterSnapshot({fetchedAt, citySections, previousStations?}): WaterData`
- Produces: `isWaterPayload(value): boolean`

`WaterSection` is:

```js
{
  name: string,
  basin: string,
  observedAt: string,
  waterClass: number,
  codmn: number | null,
  nh3n: number | null,
  tp: number | null,
  tn: number | null
}
```

- [x] **Step 1: Write the failing aggregation tests**

Create `test/water-data.test.js`:

```js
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
```

- [x] **Step 2: Run the tests to verify they fail**

Run: `node --test test/water-data.test.js`  
Expected: FAIL with `ERR_MODULE_NOT_FOUND` for `server/water-data.js`.

- [x] **Step 3: Add the exact 48-city metadata**

Create `server/water-cities.js` with this array and export it as `WATER_CITIES`:

```js
export const WATER_CITIES = [
  { id: '110000', city: '北京市', province: '北京市', lat: 40.0596, lon: 116.4026 },
  { id: '120000', city: '天津市', province: '天津市', lat: 39.1973, lon: 117.3342 },
  { id: '130100', city: '石家庄市', province: '河北省', lat: 38.0321, lon: 114.4889 },
  { id: '130200', city: '唐山市', province: '河北省', lat: 39.6322, lon: 118.2117 },
  { id: '140100', city: '太原市', province: '山西省', lat: 37.8459, lon: 112.5173 },
  { id: '150100', city: '呼和浩特市', province: '内蒙古自治区', lat: 40.8019, lon: 111.6616 },
  { id: '210100', city: '沈阳市', province: '辽宁省', lat: 41.8011, lon: 123.4443 },
  { id: '210200', city: '大连市', province: '辽宁省', lat: 38.9515, lon: 121.6270 },
  { id: '220100', city: '长春市', province: '吉林省', lat: 43.8512, lon: 125.3165 },
  { id: '230100', city: '哈尔滨市', province: '黑龙江省', lat: 45.7357, lon: 126.6558 },
  { id: '310000', city: '上海市', province: '上海市', lat: 31.1744, lon: 121.4833 },
  { id: '320100', city: '南京市', province: '江苏省', lat: 31.9874, lon: 118.8115 },
  { id: '320300', city: '徐州市', province: '江苏省', lat: 34.2714, lon: 117.2445 },
  { id: '320500', city: '苏州市', province: '江苏省', lat: 31.3091, lon: 120.6058 },
  { id: '330100', city: '杭州市', province: '浙江省', lat: 30.2483, lon: 120.1281 },
  { id: '330200', city: '宁波市', province: '浙江省', lat: 29.8714, lon: 121.6610 },
  { id: '330300', city: '温州市', province: '浙江省', lat: 27.9816, lon: 120.6922 },
  { id: '340100', city: '合肥市', province: '安徽省', lat: 31.8461, lon: 117.2712 },
  { id: '350100', city: '福州市', province: '福建省', lat: 26.0592, lon: 119.3734 },
  { id: '350200', city: '厦门市', province: '福建省', lat: 24.5441, lon: 118.1118 },
  { id: '360100', city: '南昌市', province: '江西省', lat: 28.6822, lon: 115.8813 },
  { id: '370100', city: '济南市', province: '山东省', lat: 36.5811, lon: 117.1989 },
  { id: '370200', city: '青岛市', province: '山东省', lat: 36.1096, lon: 120.3410 },
  { id: '410100', city: '郑州市', province: '河南省', lat: 34.7630, lon: 113.6380 },
  { id: '410300', city: '洛阳市', province: '河南省', lat: 34.6789, lon: 112.4634 },
  { id: '420100', city: '武汉市', province: '湖北省', lat: 30.5657, lon: 114.2826 },
  { id: '420500', city: '宜昌市', province: '湖北省', lat: 30.6811, lon: 111.3367 },
  { id: '430100', city: '长沙市', province: '湖南省', lat: 28.1875, lon: 112.9852 },
  { id: '440100', city: '广州市', province: '广东省', lat: 23.2030, lon: 113.4102 },
  { id: '440300', city: '深圳市', province: '广东省', lat: 22.6050, lon: 114.1536 },
  { id: '440400', city: '珠海市', province: '广东省', lat: 22.2202, lon: 113.4817 },
  { id: '440600', city: '佛山市', province: '广东省', lat: 22.9853, lon: 113.0644 },
  { id: '441900', city: '东莞市', province: '广东省', lat: 22.9854, lon: 113.8222 },
  { id: '442000', city: '中山市', province: '广东省', lat: 22.5150, lon: 113.3812 },
  { id: '450100', city: '南宁市', province: '广西壮族自治区', lat: 22.8373, lon: 108.3209 },
  { id: '460100', city: '海口市', province: '海南省', lat: 20.0195, lon: 110.3295 },
  { id: '460200', city: '三亚市', province: '海南省', lat: 18.3288, lon: 109.4675 },
  { id: '500000', city: '重庆市', province: '重庆市', lat: 29.7918, lon: 107.1858 },
  { id: '510100', city: '成都市', province: '四川省', lat: 30.6198, lon: 104.1174 },
  { id: '510700', city: '绵阳市', province: '四川省', lat: 31.4930, lon: 104.6960 },
  { id: '520100', city: '贵阳市', province: '贵州省', lat: 26.5672, lon: 106.6861 },
  { id: '530100', city: '昆明市', province: '云南省', lat: 24.9609, lon: 102.7226 },
  { id: '540100', city: '拉萨市', province: '西藏自治区', lat: 29.6526, lon: 91.0970 },
  { id: '610100', city: '西安市', province: '陕西省', lat: 34.2737, lon: 108.9614 },
  { id: '620100', city: '兰州市', province: '甘肃省', lat: 36.0658, lon: 103.7896 },
  { id: '630100', city: '西宁市', province: '青海省', lat: 36.6250, lon: 101.7616 },
  { id: '640100', city: '银川市', province: '宁夏回族自治区', lat: 38.4674, lon: 106.2462 },
  { id: '650100', city: '乌鲁木齐市', province: '新疆维吾尔自治区', lat: 43.7809, lon: 87.6677 }
];
```

- [x] **Step 4: Implement parsing and aggregation**

Create `server/water-data.js` with these exported functions and constants:

```js
export const WATER_SOURCE_URL =
  'https://szzdjc.cnemc.cn:8070/GJZ/Business/Publish/Main.html';

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function median(values) {
  const valid = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (valid.length === 0) return 0;
  const middle = Math.floor(valid.length / 2);
  return valid.length % 2 === 0
    ? (valid[middle - 1] + valid[middle]) / 2
    : valid[middle];
}

export function quantile(values, q) {
  const valid = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (valid.length === 0) return 0;
  if (valid.length === 1) return valid[0];
  const position = clamp(q, 0, 1) * (valid.length - 1);
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  return valid[lower] + (valid[upper] - valid[lower]) * (position - lower);
}

export function parseWaterValue(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (!text || text === '--') return null;
  const original = text.match(/原始值[：:]\s*([+-]?\d+(?:\.\d+)?)/);
  const visible = text.replace(/<[^>]*>/g, '').trim();
  const numeric = Number(original?.[1] ?? visible);
  return Number.isFinite(numeric) ? numeric : null;
}

export function parseWaterClass(value) {
  const numeric = parseWaterValue(value);
  return Number.isInteger(numeric) && numeric >= 1 && numeric <= 6 ? numeric : null;
}
```

Implement `normalizeObservedAt` by constructing `YYYY-MM-DDTHH:mm:00+08:00` from `MM-DD HH:mm`, using the Shanghai calendar year from `now`, then rolling back one year if the resulting instant is more than two days after `now`.

Implement `normalizeWaterRows` using indices `1..13`: basin, section name, time, class, COD-Mn, NH3-N, total phosphorus, total nitrogen. Ignore rows whose class or time is invalid.

Implement indicator normalization:

```js
const INDICATORS = [
  ['高锰酸盐指数', 'codmn', 15],
  ['氨氮', 'nh3n', 2],
  ['总磷', 'tp', 0.4],
  ['总氮', 'tn', 2]
];
```

For each indicator, take the median valid raw value across the city, divide by its ceiling, clamp to `0..1`, and retain the largest normalized value as `indicatorPressure` and its name as `dominantIndicator`.

Implement city and snapshot aggregation exactly as specified:

```js
classPressure = clamp((waterClass - 1) / 5, 0, 1);
pollutionIndex = 100 * (0.7 * classPressure + 0.3 * indicatorPressure);
trend = previousStation?.id === city.id
  ? pollutionIndex - previousStation.pollutionIndex
  : 0;
```

Round `waterClass` and `medianWaterClass` to one decimal; round `pollutionIndex`, `trend`, `spread`, and station `trend` to two decimals.

Implement `isWaterPayload(value)` to require `mode` in `live|stale|demo`, finite `pollutionIndex`, `trend`, `spread`, `cityCoverage`, `sectionCount`, and a `stations` array whose entries have finite coordinates and pressure values.

- [x] **Step 5: Run the tests and make them pass**

Run: `node --test test/water-data.test.js`  
Expected: all tests PASS, including the span-original-value and future-year cases.

- [x] **Step 6: Commit the data model**

```bash
git add server/water-cities.js server/water-data.js test/water-data.test.js
git commit -m "feat: normalize city water quality data"
```

---

### Task 2: Official Water Source with Per-City Failure Isolation

**Files:**
- Create: `server/water-source.js`
- Test: `test/water-source.test.js`

**Interfaces:**
- Consumes: `WATER_CITIES`, `normalizeWaterRows`, `normalizeObservedAt`
- Produces: `createWaterSource({cities?, fetchImpl?, now?, minCities?}): {fetchSnapshot(): Promise<{fetchedAt:string, citySections:Array}>}`

- [x] **Step 1: Write the failing source tests**

Create `test/water-source.test.js`:

```js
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
```

- [x] **Step 2: Run the source tests to verify they fail**

Run: `node --test test/water-source.test.js`  
Expected: FAIL with `ERR_MODULE_NOT_FOUND`.

- [x] **Step 3: Implement the throttled official source**

Create `server/water-source.js`:

```js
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
      throw new Error(`Only ${citySections.length} usable cities returned water data`);
    }
    return { fetchedAt, citySections };
  }

  return { fetchSnapshot };
}
```

- [x] **Step 4: Run source and data tests**

Run: `node --test test/water-data.test.js test/water-source.test.js`  
Expected: all tests PASS; no single-city error escapes.

- [x] **Step 5: Commit the source adapter**

```bash
git add server/water-source.js test/water-source.test.js
git commit -m "feat: fetch official city water sections"
```

---

### Task 3: Caching, Trend Baseline, and Demo Fallback

**Files:**
- Create: `server/water-service.js`
- Create: `server/demo-water-data.js`
- Test: `test/water-service.test.js`
- Test: `test/demo-water-data.test.js`

**Interfaces:**
- Consumes: `summarizeWaterSnapshot`, `createWaterSource`, `WATER_CITIES`
- Produces: `createWaterService({source, baseline?, ttlMs?, now?, log?}): {getWaterData(): Promise<WaterData>}`
- Produces: `createDemoWaterData(date?): WaterData`

- [x] **Step 1: Write the failing service tests**

Create `test/water-service.test.js`:

```js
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
```

Create `test/demo-water-data.test.js`:

```js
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
```

- [x] **Step 2: Run the tests to verify they fail**

Run: `node --test test/water-service.test.js test/demo-water-data.test.js`  
Expected: FAIL with missing modules.

- [x] **Step 3: Implement demo water data**

Create `server/demo-water-data.js` using every entry in `WATER_CITIES`. For each index, compute:

```js
const wave = 0.5 + 0.5 * Math.sin(index * 1.73 + time / 3_600_000);
const waterClass = Number((1.35 + wave * 3.4).toFixed(1));
const pollutionIndex = Number(clamp(
  8 + (waterClass - 1) / 5 * 70 + (index % 6) * 1.7,
  0,
  100
).toFixed(2));
```

Return complete station fields, `trend` from a deterministic sine in `-3..3`, a dominant indicator in `高锰酸盐指数|氨氮|总磷|总氮`, `mode: 'demo'`, `source: 'SYNTHETIC WATER DEMO'`, and the warning `实时水质不可用，当前为艺术演示数据。`

- [x] **Step 4: Implement the service**

Create `server/water-service.js`:

```js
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
      const data = summarizeWaterSnapshot({
        fetchedAt: snapshot.fetchedAt,
        citySections: snapshot.citySections,
        previousStations: lastData?.stations || []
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
    if (cache && now() - cache.cachedAt < ttlMs) return cache.data;
    if (!pending) {
      pending = refresh().finally(() => {
        pending = null;
      });
    }
    return pending;
  }

  return { getWaterData };
}
```

- [x] **Step 5: Run the service and demo tests**

Run: `node --test test/water-service.test.js test/demo-water-data.test.js`  
Expected: all tests PASS.

- [x] **Step 6: Commit caching and fallback**

```bash
git add server/water-service.js server/demo-water-data.js test/water-service.test.js test/demo-water-data.test.js
git commit -m "feat: cache water data with explicit fallbacks"
```

---

### Task 4: Water API, Runtime Entrypoint, and Snapshot Refresher

**Files:**
- Modify: `server/index.js`
- Create: `scripts/fetch-water-data.mjs`
- Create: `public/data/water.json`
- Modify: `package.json`
- Modify: `test/server.test.js`

**Interfaces:**
- Produces: `GET /api/water` using `createAppServer({getWaterData})`
- Produces: `createRuntimeService({baseline?, log?}): {getWaterData}`
- Produces: `scripts/fetch-water-data.mjs` writing the same contract to `public/data/water.json`

- [x] **Step 1: Replace the server tests with water-specific failing tests**

Rewrite `test/server.test.js` so each server starts with:

```js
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
```

Required assertions:

```js
const response = await fetch(`${base}/api/water`);
assert.equal(response.status, 200);
assert.equal(response.headers.get('cache-control'), 'no-store');
const payload = await response.json();
assert.equal(payload.mode, 'demo');
assert.ok(Array.isArray(payload.stations));
assert.ok(payload.pollutionIndex >= 0 && payload.pollutionIndex <= 100);
```

Also assert:

- `POST /api/water` returns `405` with `Allow: GET`.
- `/data/water.json` returns JSON from `public/data/water.json`.
- Path traversal still returns `403` or `404`.
- `/` returns HTML containing `A LIVE PAINTING OF WATER`.
- A missing `getWaterData` callback throws `TypeError`.

- [x] **Step 2: Run the server tests to verify they fail**

Run: `node --test test/server.test.js`  
Expected: FAIL because `createAppServer` still expects `getFogData` and `/api/water` does not exist.

- [x] **Step 3: Implement the water server and entrypoint**

In `server/index.js`:

- Import `readFile` from `node:fs/promises`.
- Import `createWaterService` and `createWaterSource`.
- Rename `getFogData` to `getWaterData` everywhere.
- Route only `/api/water` dynamically; let `/data/water.json` be served statically.
- Return error body `{ error: 'Water data is temporarily unavailable.' }`.
- Change default port to `4175`.
- Change startup log to `水相 · live painting: http://${host}:${port}`.

Add:

```js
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
  return createWaterService({
    source: createWaterSource(),
    baseline,
    log: (message) => {
      if (typeof log.warn === 'function') log.warn(message);
      else if (typeof log.log === 'function') log.log(message);
    }
  });
}
```

In the executable entrypoint:

```js
const baseline = await readBaseline(process.cwd());
const service = createRuntimeService({ baseline });
```

- [x] **Step 4: Implement the static snapshot refresher**

Create `scripts/fetch-water-data.mjs`:

```js
import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createWaterSource } from '../server/water-source.js';
import { createWaterService } from '../server/water-service.js';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const outputPath = path.resolve(scriptDir, '../public/data/water.json');
const temporaryPath = `${outputPath}.tmp`;

async function readExisting() {
  try {
    return JSON.parse(await readFile(outputPath, 'utf8'));
  } catch {
    return null;
  }
}

const existing = await readExisting();
const service = createWaterService({
  source: createWaterSource(),
  baseline: existing,
  ttlMs: 0,
  log: (message) => console.warn(message)
});
const data = await service.getWaterData();

if (data.mode === 'demo' && existing && ['live', 'stale'].includes(existing.mode)) {
  console.warn('Live refresh unavailable; preserving the last successful water snapshot.');
  process.exit(0);
}

await mkdir(path.dirname(outputPath), { recursive: true });
await writeFile(temporaryPath, `${JSON.stringify(data, null, 2)}\n`);
await rename(temporaryPath, outputPath);
console.log(JSON.stringify({
  mode: data.mode,
  pollutionIndex: data.pollutionIndex,
  cityCoverage: data.cityCoverage,
  sectionCount: data.sectionCount,
  observedAt: data.observedAt
}, null, 2));
```

- [x] **Step 5: Generate the first real snapshot**

Run with network access:

```bash
node scripts/fetch-water-data.mjs
```

Expected: `public/data/water.json` exists and contains at least 12 stations. If the official source is unavailable, the command must preserve an existing live/stale snapshot; do not label generated demo data as live.

- [x] **Step 6: Update package metadata**

In `package.json`:

```json
{
  "name": "water-live-painting",
  "version": "1.0.0",
  "private": true,
  "type": "module",
  "description": "A live generative painting driven by Chinese surface-water quality data.",
  "scripts": {
    "start": "node server/index.js",
    "data:refresh": "node scripts/fetch-water-data.mjs",
    "test": "node --test"
  },
  "engines": {
    "node": ">=20"
  }
}
```

- [x] **Step 7: Run server and data tests**

Run: `node --test test/water-data.test.js test/water-source.test.js test/water-service.test.js test/demo-water-data.test.js test/server.test.js`  
Expected: all tests PASS.

- [x] **Step 8: Commit the runtime pipeline**

```bash
git add server/index.js scripts/fetch-water-data.mjs public/data/water.json package.json test/server.test.js
git commit -m "feat: serve and refresh live water data"
```

---

### Task 5: WebGL and Canvas Water Painting Engine

**Files:**
- Create: `public/water-renderer.js`
- Create: `public/shaders/water.frag.js`
- Create: `public/shaders/water-display.frag.js`
- Modify: `public/station-field.js`
- Modify: `public/fallback-painter.js`
- Test: `test/fallback-painter.test.js`
- Test: `test/public-contract.test.js`

**Interfaces:**
- Consumes: `{pollutionIndex, trend, spread, stations}`
- Produces: `new WaterRenderer(canvas)` with `setData(data, {immediate?})`, `setReducedMotion(boolean)`, `setPointer(x,y,energy)`, `pulse(x,y)`, `frame(timestamp)`
- Produces: `new FallbackPainter(canvas)` with the same interaction methods
- Produces: station texture encoding `[x, y, intensity, change]`

- [x] **Step 1: Write the failing rendering contract test**

Replace `test/public-contract.test.js` with a renderer-only contract while leaving page/HUD assertions for Task 6:

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('water renderer wires pressure, station fields, lines, and drips', async () => {
  const [renderer, stationField, fragment, fallback] = await Promise.all([
    readFile('public/water-renderer.js', 'utf8'),
    readFile('public/station-field.js', 'utf8'),
    readFile('public/shaders/water.frag.js', 'utf8'),
    readFile('public/fallback-painter.js', 'utf8')
  ]);
  assert.match(renderer, /class WaterRenderer/);
  assert.match(renderer, /u_pressure/);
  assert.match(stationField, /pollutionIndex/);
  assert.match(fragment, /broadLine/);
  assert.match(fragment, /drips/);
  assert.match(fragment, /fineDrops/);
  assert.match(fragment, /for \(int i = 0; i < 64; i\+\+\)/);
  assert.match(fallback, /pollutionIndex/);
});
```

- [x] **Step 2: Run the rendering contract test to verify it fails**

Run: `node --test test/public-contract.test.js`  
Expected: FAIL because `public/water-renderer.js` and `public/shaders/water.frag.js` do not exist.

- [x] **Step 3: Generalize station encoding**

In `public/station-field.js`, change the filter and values to:

```js
const usable = (Array.isArray(stations) ? stations : [])
  .filter((station) => (
    Number.isFinite(station?.lat)
    && Number.isFinite(station?.lon)
    && Number.isFinite(station?.pollutionIndex)
  ))
  .slice(0, this.maxStations);

const intensity = clamp01(station.pollutionIndex / 100);
const change = Math.min(1, Math.max(-1, station.trend / 50));
```

Keep the same `[x, y, intensity, change * 0.5 + 0.5]` byte encoding and 64-station texture.

- [x] **Step 4: Create the water renderer**

Copy `public/fog-renderer.js` to `public/water-renderer.js`, then:

- Rename `FogRenderer` to `WaterRenderer`.
- Import `waterFragmentShader` and `waterDisplayFragmentShader`.
- Rename uniform `u_pm` to `u_pressure`.
- Initialize current/target as `{ pressure: 0.28, trend: 0, spread: 0.3 }`.
- Set data with:

```js
this.target = {
  pressure: clamp(Number(data?.pollutionIndex) / 100 || 0, 0, 1),
  trend: clamp(Number(data?.trend) / 100 || 0, -1, 1),
  spread: clamp(Number(data?.spread) || 0, 0, 1)
};
```

- Set growth and density exactly as:

```js
const growth = clamp(
  0.20 + pressure * 0.48
  + Math.min(Math.abs(trend), 1) * 0.18
  + spread * 0.18,
  0,
  1
);
const density = clamp(0.14 + pressure * 0.68 + spread * 0.18, 0, 1);
```

- Keep the 24-second damping response, 84-frame warm-up, pointer force, click pulse, resize recovery, and reduced-motion path.
- Send `u_pressure`, not PM2.5, to the shader.

- [x] **Step 5: Create the water shader**

Copy `public/shaders/pollock.frag.js` to `public/shaders/water.frag.js`, then make these exact semantic changes:

- Rename uniform `u_pm` to `u_pressure`.
- Replace `float pm = max(u_pm, 0.0); float pollution = smoothstep(6.0, 190.0, pm);` with:

```glsl
float pollution = clamp(u_pressure, 0.0, 1.0);
```

- Change `groundColor(pm)` so pressure deepens warm paper into smoke-brown but never becomes a flat heatmap.
- Change `bluePaint(pm)` to clean-water blue-green: clean `vec3(0.30, 0.48, 0.48)`, pressurized `vec3(0.31, 0.34, 0.33)`.
- Change `greenPaint(pm)` to algae/olive: clean `vec3(0.46, 0.53, 0.31)`, pressurized `vec3(0.58, 0.46, 0.20)`.
- Change `redPaint(pm)` to iron oxide: clean `vec3(0.38, 0.26, 0.20)`, pressurized `vec3(0.48, 0.10, 0.045)`.
- Change `ivoryPaint(pm)` so clean water keeps more cold ivory; pressure lowers and warms the highlight.
- In the station loop, choose `blue/tint` for low intensity, `red` for high intensity, and use `encoded.w` trend to bias drips and local rust.
- Keep `broadLine`, `broadLine2`, `threadLine`, `networkLine`, `brightLine`, `drips`, `fineDrops`, `stationMask`, feedback flow, canvas fiber, and vignette intact.
- Change injection to:

```glsl
float injection = 0.042 + pollution * 0.012 + clamp(abs(u_trend), 0.0, 1.0) * 0.008;
```

Copy `pollock-display.frag.js` to `water-display.frag.js`, rename `u_pollution` to `u_pressure`, and retain the existing grain and subtle warm/cool split.

- [x] **Step 6: Add the failing Canvas fallback behavior test**

Create `test/fallback-painter.test.js`:

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { FallbackPainter } from '../public/fallback-painter.js';

test('Canvas fallback renders a water payload without WebGL', () => {
  globalThis.window = { devicePixelRatio: 1 };
  let fills = 0;
  let strokes = 0;
  const ctx = {
    setTransform() {}, fillRect() { fills += 1; }, beginPath() {},
    moveTo() {}, lineTo() {}, quadraticCurveTo() {}, bezierCurveTo() {},
    arc() {}, fill() {}, stroke() { strokes += 1; }
  };
  const canvas = {
    width: 0, height: 0, clientWidth: 640, clientHeight: 360,
    getContext: () => ctx
  };
  const painter = new FallbackPainter(canvas);
  painter.setData({
    pollutionIndex: 82,
    trend: 9,
    spread: 0.7,
    stations: [
      { lat: 31.2, lon: 121.5, pollutionIndex: 20, trend: -1 },
      { lat: 39.9, lon: 116.4, pollutionIndex: 75, trend: 4 },
      { lat: 23.1, lon: 113.3, pollutionIndex: 60, trend: 2 }
    ]
  });

  assert.doesNotThrow(() => {
    painter.frame(100);
    painter.frame(140);
  });
  assert.ok(fills > 0);
  assert.ok(strokes > 0);
});
```

Run: `node --test test/fallback-painter.test.js`  
Expected: FAIL because the current fallback still reads `meanPm25`.

- [x] **Step 7: Adapt the Canvas 2D fallback**

In `public/fallback-painter.js`:

- Remove the `createLocalDemo` import and initialize `this.data` with `{ pollutionIndex: 28, trend: 0, spread: 0.3, stations: [] }`; `main.js` supplies the real payload before the first frame.
- Read `data.pollutionIndex` instead of `data.meanPm25`.
- Use the same water palette as the shader.
- Use `data.pollutionIndex / 100` for energy, spread, dark paint weight, and rust injection.
- Use each station's `pollutionIndex / 100` for mark radius and alpha.
- Keep stationary seed positions, slow line drift, splatter, and current pointer pulse.
- Never draw a map, labels, or numeric chart.

- [x] **Step 8: Run rendering contract tests**

Run: `node --test test/public-contract.test.js test/fallback-painter.test.js`  
Expected: PASS for the renderer, station encoding, shader, and Canvas fallback.

- [x] **Step 9: Commit the water painting engine**

```bash
git add public/water-renderer.js public/shaders/water.frag.js public/shaders/water-display.frag.js public/station-field.js public/fallback-painter.js test/public-contract.test.js test/fallback-painter.test.js
git commit -m "feat: render water pressure as action painting"
```

---

### Task 6: Page Shell, HUD, Loader, and Interaction Wiring

**Files:**
- Modify: `public/index.html`
- Modify: `public/styles.css`
- Modify: `public/hud.js`
- Modify: `public/main.js`
- Create: `public/local-water-demo.js`
- Create: `public/water-contract.js`
- Create: `public/water-loader.js`
- Test: `test/public-contract.test.js`
- Test: `test/water-loader.test.js`

**Interfaces:**
- Consumes: `WaterRenderer`, `FallbackPainter`, `createDemoWaterData`, `isWaterPayload`
- Produces: visual page at `/`, API-first/static-second loading, 60-second polling, interactions `H` and `F`

- [x] **Step 1: Add failing page and interaction assertions**

Append this test to `test/public-contract.test.js`:

```js
test('page, HUD, and loader use the water contract', async () => {
  const [html, css, hud, main] = await Promise.all([
    readFile('public/index.html', 'utf8'),
    readFile('public/styles.css', 'utf8'),
    readFile('public/hud.js', 'utf8'),
    readFile('public/main.js', 'utf8')
  ]);
  assert.match(html, /id="water"/);
  assert.match(html, /A LIVE PAINTING OF WATER/);
  assert.match(html, /实时地表水水质生成绘画/);
  assert.match(html, /数据未经审核，仅供参考/);
  assert.match(html, /id="pressure-value"/);
  assert.match(html, /id="class-value"/);
  assert.match(css, /aspect-ratio:\s*16\s*\/\s*9/);
  assert.match(hud, /medianWaterClass/);
  assert.match(hud, /cityCoverage/);
  assert.match(main, /API_URL/);
  assert.match(main, /STATIC_URL/);
  assert.match(main, /setInterval\(loadWaterData, 60_000\)/);
  assert.match(main, /requestFullscreen/);
  assert.match(main, /pointerdown/);
  assert.match(main, /visibilitychange/);
  assert.match(main, /lastTimestamp = 0/);
  assert.doesNotMatch(html, /PM2\.5|AQI|A LIVE PAINTING OF THE AIR/);
});
```

- [x] **Step 2: Run the UI contract test to verify it fails**

Run: `node --test test/public-contract.test.js`  
Expected: FAIL on the new HUD identifiers and copy.

- [x] **Step 2b: Add the failing API-to-static fallback test**

Create `test/water-loader.test.js`:

```js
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
```

Run: `node --test test/water-loader.test.js`  
Expected: FAIL with `ERR_MODULE_NOT_FOUND`.

- [x] **Step 3: Update the page shell**

In `public/index.html`:

- Change the document title to `水 · A LIVE PAINTING OF WATER`.
- Change the description to `《水相》是一件由全国实时地表水水质数据驱动的生成式动态绘画。`
- Rename canvas IDs from `fog` to `water`; keep the fallback canvas hidden override.
- Change the brand to:

```html
<section class="brand" id="brand" aria-label="作品标题">
  <p>A LIVE PAINTING OF WATER</p>
  <span>实时地表水水质生成绘画</span>
</section>
```

- Change the HUD to:

```html
<aside class="telemetry" id="hud" aria-live="polite" aria-label="水质数据">
  <div class="telemetry-heading">
    <span class="status-dot" aria-hidden="true"></span>
    <span id="mode-value">CONNECTING</span>
    <span class="status-line"></span>
  </div>
  <div class="telemetry-grid">
    <div class="metric metric-primary">
      <span class="metric-label">水质压力</span>
      <span class="metric-value" id="pressure-value">--</span>
      <span class="metric-unit">/ 100</span>
    </div>
    <div class="metric">
      <span class="metric-label">中位类别</span>
      <span class="metric-value" id="class-value">--</span>
    </div>
  </div>
  <dl class="telemetry-details">
    <div><dt>观测</dt><dd id="observed-value">--</dd></div>
    <div><dt>覆盖</dt><dd id="coverage-value">连接中</dd></div>
    <div><dt>来源</dt><dd id="source-value">CNEMC WATER</dd></div>
  </dl>
  <p class="status-note" id="status-note" hidden></p>
</aside>
```

- Change hint copy to `移动 / 点击 扰动水色`.
- Change loading copy to `正在读取水质`.
- Change noscript copy to `请启用 JavaScript 以观看《水相》。`
- Add a visually unobtrusive footer note `数据未经审核，仅供参考` inside the HUD or status note area.

- [x] **Step 4: Update HUD formatting**

In `public/hud.js`:

- Replace PM/AQI lookups with `pressure-value` and `class-value`.
- Define:

```js
const WATER_CLASS_LABELS = ['Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ', 'Ⅴ', '劣Ⅴ'];

function formatWaterClass(value) {
  if (!Number.isFinite(value)) return '--';
  const lower = Math.max(1, Math.min(6, Math.floor(value)));
  const upper = Math.max(1, Math.min(6, Math.ceil(value)));
  return lower === upper
    ? WATER_CLASS_LABELS[lower - 1]
    : `${WATER_CLASS_LABELS[lower - 1]}–${WATER_CLASS_LABELS[upper - 1]}`;
}
```

- In `update(data)` set pressure to `data.pollutionIndex.toFixed(1)`, class to `formatWaterClass(data.medianWaterClass)`, source to `CNEMC WATER`, and coverage to `${cityCoverage} 城 · ${sectionCount} 断面`.
- Set note to combine `data.warning` and `数据未经审核，仅供参考` with a newline or middle dot.
- In `setConnection`, use water-specific copy: `正在连接全国地表水监测数据…` and `无法连接本地水质数据，画面保留当前状态。`

- [x] **Step 5: Update the visual title and responsive typography**

In `public/styles.css`:

- Update `.fog-canvas` selectors to `.water-canvas`.
- Keep the existing 16:9 stage, grain, edge shade, idle fade, HUD and loader structure.
- Add the large one-character title `水` inside the brand as `<h1>水</h1>`; preserve the previous serif sizing and generous negative space.
- Ensure the HUD does not overlap the title at `1440×900`.
- Preserve reduced-motion and portrait media queries.

- [x] **Step 6: Replace frontend loading logic**

Rewrite `public/main.js` around these exact constants and flow:

```js
import { WaterRenderer } from './water-renderer.js';
import { FallbackPainter } from './fallback-painter.js';
import { createHud } from './hud.js';
import { createDemoWaterData } from './local-water-demo.js';
import { loadFirstAvailableWater } from './water-loader.js';

const API_URL = new URL('./api/water', document.baseURI);
const STATIC_URL = new URL('./data/water.json', document.baseURI);

let currentData = createDemoWaterData();

async function loadWaterData() {
  if (fetchPending) return;
  fetchPending = true;
  let result = null;
  try {
    result = await loadFirstAvailableWater({ apiUrl: API_URL, staticUrl: STATIC_URL });
  } finally {
    fetchPending = false;
  }

  if (!result) {
    if (!lastPayload) hud.setConnection('offline');
    return;
  }

  const firstPayload = lastPayload === null;
  lastPayload = result.data;
  currentData = result.data;
  renderer?.setData(result.data, { immediate: firstPayload });
  fallback?.setData(result.data);
  hud.update(result.data);
}
```

Create `public/water-loader.js` with:

```js
import { isWaterPayload } from './water-contract.js';

async function readCandidate(url, { fetchImpl, timeoutMs }) {
  const requestUrl = new URL(url);
  requestUrl.searchParams.set('t', String(Date.now()));
  const response = await fetchImpl(requestUrl, {
    cache: 'no-store',
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (!response.ok) throw new Error(`Water request returned ${response.status}`);
  const data = await response.json();
  if (!isWaterPayload(data)) throw new Error('Water payload is malformed');
  return data;
}

export async function loadFirstAvailableWater({
  apiUrl,
  staticUrl,
  fetchImpl = globalThis.fetch,
  timeoutMs = 12_000
} = {}) {
  for (const [sourceMode, url] of [['api', apiUrl], ['static', staticUrl]]) {
    try {
      return { sourceMode, data: await readCandidate(url, { fetchImpl, timeoutMs }) };
    } catch {}
  }
  return null;
}
```

Keep the existing pointer, pulse, fullscreen, hide-HUD, reduced-motion, visibility pause, and 60-second interval behavior.

Extract the browser-safe demo and validation functions so the page does not import server-only modules:

- Create `public/local-water-demo.js` with a browser copy of `createDemoWaterData`.
- Create `public/water-contract.js` with a browser-safe `isWaterPayload`.
- Have the tests assert both files export the named functions.

- [x] **Step 7: Run frontend contract tests**

Run: `node --test test/public-contract.test.js test/water-loader.test.js`  
Expected: PASS.

- [x] **Step 8: Commit the page and interaction layer**

```bash
git add public/index.html public/styles.css public/hud.js public/main.js public/local-water-demo.js public/water-contract.js public/water-loader.js test/public-contract.test.js test/water-loader.test.js
git commit -m "feat: present live water painting"
```

---

### Task 7: Remove Air-Specific Runtime, Document, and Verify Locally

**Files:**
- Delete: `server/air-data.js`
- Delete: `server/air-service.js`
- Delete: `server/cnemc-source.js`
- Delete: `server/shenzhen-source.js`
- Delete: `server/demo-data.js`
- Delete: `scripts/fetch-static-data.mjs`
- Delete: `public/fog-renderer.js`
- Delete: `public/local-demo.js`
- Delete: `public/shaders/pollock.frag.js`
- Delete: `public/shaders/pollock-display.frag.js`
- Delete: `test/air-data.test.js`
- Delete: `test/air-service.test.js`
- Modify: `README.md`
- Modify: `render.yaml`
- Modify: `.github/workflows/deploy-pages.yml`
- Create: `artifacts/water-live-4175.png`

**Interfaces:**
- Produces: a branch containing only the water runtime plus generic static serving and rendering utilities.
- Preserves: existing `4174` process and worktree unchanged.

- [x] **Step 1: Remove obsolete air modules and tests**

Run:

```bash
git rm server/air-data.js server/air-service.js server/cnemc-source.js server/shenzhen-source.js server/demo-data.js scripts/fetch-static-data.mjs public/fog-renderer.js public/local-demo.js public/shaders/pollock.frag.js public/shaders/pollock-display.frag.js test/air-data.test.js test/air-service.test.js
```

Do not remove `public/shaders/fog.vert.js` or `public/shaders/display.vert.js`; they are generic fullscreen-triangle vertex shaders and the water renderer imports them.

- [x] **Step 2: Update README for the water work**

Rewrite `README.md` with:

- Title `水 · A Live Painting of Water`.
- Description of the artistic purpose and the four visual layers.
- Startup: `node server/index.js`; open `http://127.0.0.1:4175`.
- Data source URL and `数据未经审核，仅供参考`.
- 48-city scope, missing-city behavior, 10-minute cache, 60-second browser polling.
- Exact art-pressure formula and the statement that it is not scientific advice.
- Color mapping table.
- `LIVE / STALE / DEMO / OFFLINE` behavior.
- Snapshot refresh: `npm run data:refresh`.
- Tests: `node --test`.
- Interaction keys.
- Public deployment explicitly marked `待用户审核后再发布`.

- [x] **Step 3: Update deployment metadata without deploying**

In `render.yaml`, change the service name to `water-live-painting` and keep `HOST=0.0.0.0` and `NODE_ENV=production`.

In `.github/workflows/deploy-pages.yml`, change the refresh step to:

```yaml
- name: Refresh live water snapshot
  run: node scripts/fetch-water-data.mjs
```

Change `git add public/data/fog.json` to `git add public/data/water.json`, and change the commit message to `data: refresh live water snapshot`. Do not push to `main` or trigger the workflow during this implementation.

- [x] **Step 4: Run the full automated suite**

Run: `node --test`  
Expected: all remaining tests PASS with no skipped tests.

- [x] **Step 5: Start the independent local server**

Run:

```bash
PORT=4175 HOST=127.0.0.1 node server/index.js
```

Expected: `水相 · live painting: http://127.0.0.1:4175`.

Verify manually:

```bash
curl -I http://127.0.0.1:4175/
curl -sS http://127.0.0.1:4175/api/water | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const d=JSON.parse(s);console.log(d.mode,d.cityCoverage,d.sectionCount,d.pollutionIndex)})"
```

Expected: HTTP `200`; `live` with at least 12 usable cities, or an explicitly labeled fallback if the source is unavailable.

- [x] **Step 6: Capture visual acceptance screenshots**

With the local server running, create the artifact directory and capture:

```bash
mkdir -p artifacts
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  --headless=new --disable-gpu --hide-scrollbars \
  --window-size=1440,900 \
  --screenshot=artifacts/water-live-4175.png \
  http://127.0.0.1:4175
```

Also capture a narrow viewport to `/tmp/water-mobile.png` with `--window-size=375,812`.

Acceptance checks:

- The main painting fills the 16:9 stage and is not black or single-color.
- The HUD shows pressure, class, time, and coverage.
- Canvas grain, line networks, station color blooms, and drips are all visible.
- The 375-wide capture keeps the title and HUD readable after cover cropping.
- Browser console has no module-loading, shader-compilation, or payload-validation errors.

If WebGL2 is unavailable in headless Chrome, run one capture with software WebGL enabled and inspect the Canvas 2D fallback as a separate acceptance path.

- [x] **Step 7: Run a targeted visual data comparison**

Create a disposable static copy so fake test signals never enter the repository:

```bash
rm -rf /tmp/water-visual-clean /tmp/water-visual-mid /tmp/water-visual-high
cp -R public /tmp/water-visual-clean
cp -R public /tmp/water-visual-mid
cp -R public /tmp/water-visual-high
node -e "const fs=require('fs'); for (const [name,value] of [['clean',12],['mid',48],['high',86]]) { const p='/tmp/water-visual-'+name+'/data/water.json'; const d=JSON.parse(fs.readFileSync(p,'utf8')); d.mode='demo'; d.pollutionIndex=value; d.trend=value===12?1:value===48?8:22; d.warning='visual test only'; fs.writeFileSync(p,JSON.stringify(d,null,2)); }"
```

Run three static-only previews on ports `4180`, `4181`, and `4182`; the missing `/api/water` endpoint makes each page fall back to its disposable `data/water.json`:

```bash
python3 -m http.server 4180 --directory /tmp/water-visual-clean &
python3 -m http.server 4181 --directory /tmp/water-visual-mid &
python3 -m http.server 4182 --directory /tmp/water-visual-high &
```

Capture `http://127.0.0.1:4180`, `http://127.0.0.1:4181`, and `http://127.0.0.1:4182` at `1440×900`. Confirm the `86` capture has more dark/rust paint, stronger drips, and broader station influence than the `12` capture. Stop the three Python processes and remove `/tmp/water-visual-*` after comparison.

- [x] **Step 8: Verify the old artwork remains online**

Run:

```bash
curl -I http://127.0.0.1:4174/
```

Expected: `200 OK`; the old PM2.5 page remains available throughout water development.

- [x] **Step 9: Commit cleanup, docs, and visual artifact**

```bash
git add -A
git commit -m "feat: complete local water live painting"
```

- [x] **Step 10: Report the local review handoff**

Final response must include:

- Local URL `http://127.0.0.1:4175`
- Actual data mode and coverage
- Link to `artifacts/water-live-4175.png`
- Test command/result
- Confirmation that `4174` is still available
- A request for user review before any public deployment
