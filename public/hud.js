function formatTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '--';
  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).format(date);
}

const MODE_LABELS = {
  live: 'LIVE',
  stale: 'STALE',
  demo: 'DEMO',
  offline: 'OFFLINE',
  connecting: 'CONNECTING'
};

const WATER_CLASS_LABELS = ['Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ', 'Ⅴ', '劣Ⅴ'];
const DATA_NOTE = '数据未经审核，仅供参考';

export function formatWaterClass(value) {
  if (!Number.isFinite(value)) return '--';
  const lower = Math.max(1, Math.min(6, Math.floor(value)));
  const upper = Math.max(1, Math.min(6, Math.ceil(value)));
  return lower === upper
    ? WATER_CLASS_LABELS[lower - 1]
    : `${WATER_CLASS_LABELS[lower - 1]}–${WATER_CLASS_LABELS[upper - 1]}`;
}

export function createHud(stage) {
  const hint = stage.querySelector('#hint');
  const loading = stage.querySelector('#loading');
  const pressure = stage.querySelector('#pressure-value');
  const waterClass = stage.querySelector('#class-value');
  const observed = stage.querySelector('#observed-value');
  const coverage = stage.querySelector('#coverage-value');
  const source = stage.querySelector('#source-value');
  const mode = stage.querySelector('#mode-value');
  const note = stage.querySelector('#status-note');
  let idleTimer = null;
  let loadingTimer = null;

  function setMode(value) {
    const normalized = MODE_LABELS[value] ? value : 'connecting';
    stage.dataset.mode = normalized;
    mode.textContent = MODE_LABELS[normalized];
  }

  function setHidden(hidden) {
    stage.classList.toggle('hud-hidden', hidden);
  }

  function showFromActivity() {
    stage.classList.remove('is-idle');
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      stage.classList.add('is-idle');
    }, 4000);
  }

  function update(data) {
    pressure.textContent = Number.isFinite(data.pollutionIndex)
      ? data.pollutionIndex.toFixed(1)
      : '--';
    waterClass.textContent = formatWaterClass(data.medianWaterClass);
    observed.textContent = formatTime(data.observedAt);
    source.textContent = data.source || 'CNEMC WATER';
    coverage.textContent = data.cityCoverage > 0
      ? `${data.cityCoverage} 城 · ${data.sectionCount} 断面`
      : `${data.sectionCount || 0} 个演示点`;
    setMode(data.mode);

    const warning = String(data.warning || '').trim();
    const noteText = warning.includes('仅供参考')
      ? warning
      : [warning, DATA_NOTE].filter(Boolean).join(' · ');
    note.textContent = noteText;
    note.hidden = !noteText;

    loading.classList.add('is-gone');
    loading.setAttribute('aria-hidden', 'true');
    clearTimeout(loadingTimer);
    loadingTimer = setTimeout(() => {
      loading.hidden = true;
    }, 1600);
    showFromActivity();
  }

  function setConnection(status) {
    setMode(status);
    note.textContent = status === 'offline'
      ? `无法连接本地水质数据，画面保留当前状态。 · ${DATA_NOTE}`
      : `正在连接全国地表水监测数据… · ${DATA_NOTE}`;
    note.hidden = false;
  }

  function toggle() {
    setHidden(!stage.classList.contains('hud-hidden'));
    showFromActivity();
  }

  function dispose() {
    clearTimeout(idleTimer);
    clearTimeout(loadingTimer);
  }

  return {
    update,
    setConnection,
    toggle,
    showFromActivity,
    setHidden,
    dispose
  };
}
