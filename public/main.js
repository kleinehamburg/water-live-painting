import { WaterRenderer } from './water-renderer.js';
import { FallbackPainter } from './fallback-painter.js';
import { createHud } from './hud.js';
import { createDemoWaterData } from './local-water-demo.js';
import { loadFirstAvailableWater } from './water-loader.js';

const stage = document.querySelector('#stage');
const waterCanvas = document.querySelector('#water');
const fallbackCanvas = document.querySelector('#fallback');
const hud = createHud(stage);
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const API_URL = new URL('./api/water', document.baseURI);
const STATIC_URL = new URL('./data/water.json', document.baseURI);
const API_RETRY_MS = 10 * 60 * 1000;

let renderer = null;
let fallback = null;
let currentData = createDemoWaterData();
let lastPayload = null;
let frameRequest = 0;
let fetchPending = false;
let lastPointer = null;
let apiRetryAt = 0;

try {
  renderer = new WaterRenderer(waterCanvas);
  renderer.setReducedMotion(reducedMotion.matches);
  renderer.setData(currentData, { immediate: true });
  stage.dataset.renderer = 'webgl2';
} catch (error) {
  console.warn('WebGL2 unavailable, using Canvas 2D fallback.', error);
  fallback = new FallbackPainter(fallbackCanvas);
  fallback.setData(currentData);
  fallbackCanvas.classList.add('is-visible');
  stage.dataset.renderer = 'canvas2d';
  hud.setConnection('demo');
}

async function loadWaterData() {
  if (fetchPending) return;
  fetchPending = true;
  let result = null;
  const shouldTryApi = Date.now() >= apiRetryAt;
  try {
    result = await loadFirstAvailableWater({
      apiUrl: shouldTryApi ? API_URL : null,
      staticUrl: STATIC_URL
    });
  } finally {
    fetchPending = false;
  }

  if (result?.sourceMode === 'api') {
    apiRetryAt = 0;
  } else if (shouldTryApi) {
    apiRetryAt = Date.now() + API_RETRY_MS;
  }

  if (!result) {
    if (!lastPayload) hud.setConnection('offline');
    return;
  }

  const firstPayload = lastPayload === null;
  lastPayload = result.data;
  currentData = result.data;
  stage.dataset.source = result.sourceMode;
  renderer?.setData(result.data, { immediate: firstPayload });
  fallback?.setData(result.data);
  hud.update(result.data);
}

function normalizedPointer(event) {
  const bounds = stage.getBoundingClientRect();
  return {
    x: Math.min(1, Math.max(0, (event.clientX - bounds.left) / bounds.width)),
    y: Math.min(1, Math.max(0, 1 - (event.clientY - bounds.top) / bounds.height))
  };
}

function animate(timestamp) {
  renderer?.frame(timestamp);
  fallback?.frame(timestamp);
  frameRequest = requestAnimationFrame(animate);
}

function startAnimation() {
  if (frameRequest) cancelAnimationFrame(frameRequest);
  if (renderer) renderer.lastTimestamp = 0;
  if (fallback) fallback.last = 0;
  frameRequest = requestAnimationFrame(animate);
}

stage.addEventListener('pointermove', (event) => {
  const pointer = normalizedPointer(event);
  const travel = lastPointer
    ? Math.hypot(pointer.x - lastPointer.x, pointer.y - lastPointer.y)
    : 0;
  lastPointer = pointer;
  renderer?.setPointer(pointer.x, pointer.y, Math.min(0.72, travel * 4.8));
  fallback?.setPointer(pointer.x, pointer.y);
  hud.showFromActivity();
}, { passive: true });

stage.addEventListener('pointerdown', (event) => {
  const pointer = normalizedPointer(event);
  renderer?.pulse(pointer.x, pointer.y);
  fallback?.pulseAt(pointer.x, pointer.y);
  hud.showFromActivity();
}, { passive: true });

window.addEventListener('keydown', (event) => {
  if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
  if (event.key.toLowerCase() === 'h') {
    hud.toggle();
  } else if (event.key.toLowerCase() === 'f') {
    if (document.fullscreenElement) {
      document.exitFullscreen?.();
    } else {
      stage.requestFullscreen?.();
    }
  }
});

reducedMotion.addEventListener('change', (event) => {
  renderer?.setReducedMotion(event.matches);
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    cancelAnimationFrame(frameRequest);
    frameRequest = 0;
  } else {
    startAnimation();
  }
});

window.addEventListener('pagehide', () => {
  hud.dispose();
  cancelAnimationFrame(frameRequest);
});

startAnimation();
loadWaterData();
setInterval(loadWaterData, 60_000);
