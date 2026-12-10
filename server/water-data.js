export const WATER_SOURCE_URL =
  'https://szzdjc.cnemc.cn:8070/GJZ/Business/Publish/Main.html';

const INDICATORS = [
  ['高锰酸盐指数', 'codmn', 15],
  ['氨氮', 'nh3n', 2],
  ['总磷', 'tp', 0.4],
  ['总氮', 'tn', 2]
];

const WATER_CLASSES = new Set([1, 2, 3, 4, 5, 6]);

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
  return Number.isInteger(numeric) && WATER_CLASSES.has(numeric) ? numeric : null;
}

function shanghaiYear(now) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric'
  }).formatToParts(now);
  return Number(parts.find((part) => part.type === 'year')?.value);
}

export function normalizeObservedAt(value, now = new Date()) {
  if (typeof value !== 'string' || !(now instanceof Date) || Number.isNaN(now.getTime())) {
    return null;
  }
  const match = value.trim().match(/^(\d{2})-(\d{2})\s+(\d{2}):(\d{2})$/);
  if (!match) return null;

  const [, monthText, dayText, hourText, minuteText] = match;
  const month = Number(monthText);
  const day = Number(dayText);
  const hour = Number(hourText);
  const minute = Number(minuteText);
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) {
    return null;
  }

  let year = shanghaiYear(now);
  let observed = new Date(
    `${year}-${monthText}-${dayText}T${hourText}:${minuteText}:00+08:00`
  );
  if (Number.isNaN(observed.getTime())) return null;

  if (observed.getTime() > now.getTime() + 2 * 24 * 60 * 60 * 1000) {
    year -= 1;
    observed = new Date(
      `${year}-${monthText}-${dayText}T${hourText}:${minuteText}:00+08:00`
    );
  }

  return `${year}-${monthText}-${dayText}T${hourText}:${minuteText}:00+08:00`;
}

export function normalizeWaterRows(rows, city, fetchedAt) {
  if (!Array.isArray(rows) || !city) return [];
  const now = new Date(fetchedAt);
  return rows.flatMap((row) => {
    if (!Array.isArray(row)) return [];
    const waterClass = parseWaterClass(row[4]);
    const observedAt = normalizeObservedAt(row[3], now);
    if (waterClass === null || observedAt === null) return [];

    return [{
      name: String(row[2] || '监测断面').trim(),
      basin: String(row[1] || '').trim(),
      observedAt,
      waterClass,
      codmn: parseWaterValue(row[10]),
      nh3n: parseWaterValue(row[11]),
      tp: parseWaterValue(row[12]),
      tn: parseWaterValue(row[13])
    }];
  });
}

function summarizeIndicators(sections) {
  let pressure = 0;
  let dominantIndicator = null;
  let hasValues = false;

  for (const [label, key, ceiling] of INDICATORS) {
    const raw = sections
      .map((section) => section[key])
      .filter(Number.isFinite);
    if (raw.length === 0) continue;
    hasValues = true;

    const normalized = clamp(median(raw) / ceiling, 0, 1);
    if (normalized > pressure) {
      pressure = normalized;
      dominantIndicator = label;
    }
  }

  return { pressure, dominantIndicator, hasValues };
}

export function summarizeCitySections(city, sections, previousStation = null) {
  if (!city || !Array.isArray(sections)) return null;
  const valid = sections.filter((section) => WATER_CLASSES.has(section?.waterClass));
  if (valid.length === 0) return null;

  const waterClass = Number(median(valid.map((section) => section.waterClass)).toFixed(1));
  const worstClass = Math.max(...valid.map((section) => section.waterClass));
  const classPressure = clamp((waterClass - 1) / 5, 0, 1);
  const indicators = summarizeIndicators(valid);
  const combinedPressure = indicators.hasValues
    ? 0.7 * classPressure + 0.3 * indicators.pressure
    : classPressure;
  const pollutionIndex = Number((100 * combinedPressure).toFixed(2));
  const trend = previousStation?.id === city.id
    ? Number((pollutionIndex - previousStation.pollutionIndex).toFixed(2))
    : 0;

  return {
    id: city.id,
    city: city.city,
    province: city.province,
    lat: city.lat,
    lon: city.lon,
    pollutionIndex,
    waterClass,
    worstClass,
    sectionCount: valid.length,
    trend,
    dominantIndicator: indicators.dominantIndicator,
    observedAt: valid.map((section) => section.observedAt).sort().at(-1)
  };
}

export function summarizeWaterSnapshot({
  fetchedAt,
  citySections = [],
  previousStations = [],
  source = 'CNEMC WATER',
  sourceUrl = WATER_SOURCE_URL
}) {
  const previousById = new Map(
    (Array.isArray(previousStations) ? previousStations : [])
      .map((station) => [station?.id, station])
  );
  const stations = (Array.isArray(citySections) ? citySections : [])
    .flatMap((entry) => {
      const station = summarizeCitySections(
        entry?.city,
        entry?.sections,
        previousById.get(entry?.city?.id)
      );
      return station ? [station] : [];
    });

  const pressureValues = stations.map((station) => station.pollutionIndex);
  const pollutionIndex = Number(median(pressureValues).toFixed(2));
  const trend = Number(median(stations.map((station) => station.trend)).toFixed(2));
  const spread = Number(clamp(
    (quantile(pressureValues, 0.9) - quantile(pressureValues, 0.1)) / 100,
    0,
    1
  ).toFixed(2));
  const observedAt = stations
    .map((station) => station.observedAt)
    .filter(Boolean)
    .sort()
    .at(-1) || fetchedAt;

  return {
    mode: 'live',
    source,
    sourceUrl,
    observedAt,
    fetchedAt,
    pollutionIndex,
    trend,
    spread,
    medianWaterClass: Number(
      median(stations.map((station) => station.waterClass)).toFixed(1)
    ),
    cityCoverage: stations.length,
    sectionCount: stations.reduce((total, station) => total + station.sectionCount, 0),
    stations
  };
}

export function isWaterPayload(value) {
  if (!value || typeof value !== 'object') return false;
  if (!['live', 'stale', 'demo'].includes(value.mode)) return false;
  if (!Number.isFinite(value.pollutionIndex) || value.pollutionIndex < 0 || value.pollutionIndex > 100) return false;
  if (!Number.isFinite(value.trend)) return false;
  if (!Number.isFinite(value.spread) || value.spread < 0 || value.spread > 1) return false;
  if (!Number.isInteger(value.cityCoverage) || value.cityCoverage < 0) return false;
  if (!Number.isInteger(value.sectionCount) || value.sectionCount < 0) return false;
  if (!Array.isArray(value.stations)) return false;

  return value.stations.every((station) => (
    station
    && typeof station.id === 'string'
    && typeof station.city === 'string'
    && Number.isFinite(station.lat)
    && station.lat >= 18
    && station.lat <= 54
    && Number.isFinite(station.lon)
    && station.lon >= 73
    && station.lon <= 135
    && Number.isFinite(station.pollutionIndex)
    && station.pollutionIndex >= 0
    && station.pollutionIndex <= 100
    && Number.isFinite(station.trend)
  ));
}
