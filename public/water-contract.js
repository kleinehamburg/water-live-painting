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
