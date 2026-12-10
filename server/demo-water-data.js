import { WATER_CITIES } from './water-cities.js';
import {
  WATER_SOURCE_URL,
  clamp,
  median,
  quantile
} from './water-data.js';

const INDICATORS = ['高锰酸盐指数', '氨氮', '总磷', '总氮'];

export function createDemoWaterData(date = new Date()) {
  const time = date.getTime();
  const observedAt = date.toISOString();
  const stations = WATER_CITIES.map((city, index) => {
    const wave = 0.5 + 0.5 * Math.sin(index * 1.73 + time / 3_600_000);
    const waterClass = Number((1.35 + wave * 3.4).toFixed(1));
    const pollutionIndex = Number(clamp(
      8 + (waterClass - 1) / 5 * 70 + (index % 6) * 1.7,
      0,
      100
    ).toFixed(2));
    const trend = Number((Math.sin(index * 0.91 + time / 7_200_000) * 3).toFixed(2));

    return {
      id: city.id,
      city: city.city,
      province: city.province,
      lat: city.lat,
      lon: city.lon,
      pollutionIndex,
      waterClass,
      worstClass: Math.min(6, Math.ceil(waterClass + (index % 3) * 0.35)),
      sectionCount: 1,
      trend,
      dominantIndicator: INDICATORS[index % INDICATORS.length],
      observedAt
    };
  });

  const pressures = stations.map((station) => station.pollutionIndex);

  return {
    mode: 'demo',
    source: 'SYNTHETIC WATER DEMO',
    sourceUrl: WATER_SOURCE_URL,
    observedAt,
    fetchedAt: observedAt,
    pollutionIndex: Number(median(pressures).toFixed(2)),
    trend: Number(median(stations.map((station) => station.trend)).toFixed(2)),
    spread: Number(clamp(
      (quantile(pressures, 0.9) - quantile(pressures, 0.1)) / 100,
      0,
      1
    ).toFixed(2)),
    medianWaterClass: Number(
      median(stations.map((station) => station.waterClass)).toFixed(1)
    ),
    cityCoverage: 0,
    sectionCount: stations.length,
    stations,
    warning: '实时水质不可用，当前为艺术演示数据。'
  };
}
