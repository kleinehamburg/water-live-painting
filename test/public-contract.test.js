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
