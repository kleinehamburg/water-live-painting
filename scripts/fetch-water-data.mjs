import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createIpeWaterSource } from '../server/ipe-water-source.js';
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
  source: createIpeWaterSource(),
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
