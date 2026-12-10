import test from 'node:test';
import assert from 'node:assert/strict';
import { createIpeWaterSource } from '../server/ipe-water-source.js';

const cities = [
  { id: '110000', city: '北京市', province: '北京市', lat: 40.0596, lon: 116.4026 },
  { id: '310000', city: '上海市', province: '上海市', lat: 31.1744, lon: 121.4833 }
];

function pageHtml(rows) {
  return `<table><tbody>${rows.map(([basin, region, name, level]) => `
    <tr><td>${basin}</td><td>${region}</td><td><a title="${name}">${name}</a></td><td>${level}</td></tr>
  `).join('')}</tbody></table>`;
}

test('IPE source reads national pages and aggregates selected cities', async () => {
  const calls = [];
  const fetchImpl = async (url, options) => {
    const body = new URLSearchParams(options.body);
    const page = Number(body.get('pageindex'));
    calls.push({ url, body });
    const html = page === 1
      ? pageHtml([
        ['长江流域', '上海', '临江', 'II类'],
        ['长江流域', '上海', '吴淞口', 'III类'],
        ['海河流域', '北京', '沙窝', 'IV类']
      ])
      : pageHtml([
        ['珠江流域片', '深圳', '深圳河口', 'V类']
      ]);
    return new Response(JSON.stringify({
      isSuccess: 1,
      Content: encodeURIComponent(html),
      Page: encodeURIComponent(`<span>${page}/2</span>`)
    }), {
      status: 200,
      headers: { 'content-type': 'application/json' }
    });
  };

  const source = createIpeWaterSource({
    cities,
    fetchImpl,
    minCities: 2,
    requestDelayMs: 0,
    now: () => new Date('2026-12-10T08:00:00.000Z')
  });
  const snapshot = await source.fetchSnapshot();

  assert.equal(calls.length, 2);
  assert.equal(calls[0].body.get('cmd'), 'getwater_fenye');
  assert.equal(calls[0].body.get('country'), '2');
  assert.equal(snapshot.citySections.length, 2);
  const shanghai = snapshot.citySections.find((entry) => entry.city.id === '310000');
  const beijing = snapshot.citySections.find((entry) => entry.city.id === '110000');
  assert.equal(shanghai.sections.length, 2);
  assert.deepEqual(shanghai.sections.map((section) => section.waterClass), [2, 3]);
  assert.equal(beijing.sections[0].waterClass, 4);
  assert.equal(snapshot.source, 'IPE BLUE MAP');
  const summary = (await import('../server/water-data.js')).summarizeWaterSnapshot({
    fetchedAt: snapshot.fetchedAt,
    citySections: snapshot.citySections
  });
  assert.equal(summary.stations.find((station) => station.id === '310000').pollutionIndex, 30);
  assert.match(snapshot.sourceUrl, /ipe\.org\.cn/);
});
