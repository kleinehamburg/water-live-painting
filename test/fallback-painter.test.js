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
