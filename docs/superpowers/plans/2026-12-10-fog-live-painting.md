# 《雾》实时动态绘画 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 实现一件由全国实时 PM2.5 数据驱动、可在本地全屏展示的 16:9 生成式 WebGL 动态绘画《雾》。

**Architecture:** Node.js 内置 HTTP 服务抓取并聚合 CNEMC 全国城市与监测点数据，前端通过 WebGL2 双缓冲反馈着色器把 PM2.5、趋势、空间离散度和站点浓度转译为雾的色相、明度、密度、生长速度与蔓延方向。所有外部数据访问都经过服务端代理；实时数据失败时返回 stale 或显式 demo 数据。

**Tech Stack:** Node.js 24, 原生 `http`/`https`/`fs`, HTML/CSS ES Modules, WebGL2, `node:test`

**Spec:** `docs/superpowers/specs/2026-12-10-fog-live-painting-design.md`

## Global Constraints

- 逻辑画布为 16:9，桌面全屏优先。
- 不引入第三方运行时依赖。
- 默认数据源为 CNEMC，深圳接口仅在 `SZ_APP_KEY` 存在时作为可选增强。
- 实时数据刷新周期为 10 分钟，HTTP 超时为 8 秒。
- 有效站点至少 12 个才标记为 `live`。
- 无实时数据时不得静默伪装：必须返回 `stale` 或 `demo`。
- 不使用地图轮廓、数据图表、强闪烁或高对比霓虹色。
- 支持 `prefers-reduced-motion`。
- `H` 隐藏 HUD，`F` 全屏，鼠标静止 4 秒后 HUD 自动淡出。

## Review Focus

- 公共接口字段为空、`<3`、`/` 或 `NA` 时，聚合不能产生 `NaN` 或阻止整幅作品启动。
- 公共网络超时或 DNS 失败时，作品仍需显示可观看画面，并明确显示降级状态。
- 站点经纬度跨越中国范围时，纹理坐标必须被限制在可见画布内，避免局部高亮消失。
- WebGL2 不可用或上下文丢失时，必须显示 Canvas 2D 静态雾景而非空白页。
- 高频窗口缩放时，帧缓冲尺寸必须保持有效，避免零尺寸纹理和黑屏。

---

### Task 1: 数据解析与聚合

**Files:**
- Create: `server/air-data.js`
- Test: `test/air-data.test.js`

**Interfaces:**
- Produces: `parsePm25(value): number|null`
- Produces: `summarizeStations(stations): {meanPm25, trend, spread, stations}`
- Produces: `normalizeCnemcStations(stationRows, cityRows): station[]`

- [x] **Step 1: Write the failing test**

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePm25, summarizeStations } from '../server/air-data.js';

test('parsePm25 handles supported public API values', () => {
  assert.equal(parsePm25('<3'), 2);
  assert.equal(parsePm25('28'), 28);
  assert.equal(parsePm25('/'), null);
  assert.equal(parsePm25('NA'), null);
});

test('summarizeStations computes finite aggregate values', () => {
  const result = summarizeStations([
    { id: 'a', pm25: 10, pm25_24h: 8 },
    { id: 'b', pm25: 30, pm25_24h: 20 },
    { id: 'c', pm25: 20, pm25_24h: 25 }
  ]);
  assert.equal(result.meanPm25, 20);
  assert.equal(result.trend, 2);
  assert.ok(result.spread >= 0 && result.spread <= 1);
});
```

- [x] **Step 2: Run test to verify it fails**

Run: `node --test test/air-data.test.js`  
Expected: FAIL because `server/air-data.js` does not exist.

- [x] **Step 3: Write minimal implementation**

实现数值解析、合法站点过滤、中位数、趋势、归一化 spread、经纬度转画布坐标。聚合必须对空数组返回有限数值和空站点列表。

- [x] **Step 4: Run test to verify it passes**

Run: `node --test test/air-data.test.js`  
Expected: PASS.

---

### Task 2: CNEMC 数据源、缓存与降级

**Files:**
- Create: `server/cnemc-source.js`
- Create: `server/air-service.js`
- Create: `server/demo-data.js`
- Modify: `server/air-data.js`
- Test: `test/air-service.test.js`

**Interfaces:**
- Consumes: `summarizeStations(stations)` from Task 1.
- Produces: `createCnemcSource({fetchJson, cities}): {fetchSnapshot(): Promise<snapshot>}`
- Produces: `createAirService({source, ttlMs, now, log}): {getFogData(): Promise<fogData>}`

- [x] **Step 1: Write the failing test**

```js
test('service keeps last live snapshot as stale on refresh failure', async () => {
  let shouldFail = false;
  const source = {
    fetchSnapshot: async () => {
      if (shouldFail) throw new Error('network');
      return liveSnapshot;
    }
  };
  const service = createAirService({ source, ttlMs: 0, now: () => Date.now() });
  const first = await service.getFogData();
  shouldFail = true;
  const second = await service.getFogData();
  assert.equal(first.mode, 'live');
  assert.equal(second.mode, 'stale');
  assert.equal(second.stations.length, liveSnapshot.stations.length);
});
```

- [x] **Step 2: Run test to verify it fails**

Run: `node --test test/air-service.test.js`  
Expected: FAIL because service modules do not exist.

- [x] **Step 3: Implement source and service**

抓取全国城市列表和 48 个代表城市点位；并发上限 8；单个城市失败不终止整体；有效站点少于 12 时视为失败；缓存 10 分钟；失败时依次返回 stale、demo。

- [x] **Step 4: Run tests**

Run: `node --test test/air-service.test.js test/air-data.test.js`  
Expected: PASS.

---

### Task 3: HTTP 服务和静态文件安全

**Files:**
- Create: `server/index.js`
- Create: `server/static-server.js`
- Create: `package.json`
- Test: `test/server.test.js`

**Interfaces:**
- Consumes: `createAirService(...)` from Task 2.
- Produces: `createAppServer({rootDir, getFogData, log}): http.Server`
- Produces route `GET /api/fog`.

- [x] **Step 1: Write the failing test**

```js
test('server rejects path traversal', async () => {
  const server = createAppServer({ rootDir, getFogData: async () => demo });
  await listen(server);
  const response = await fetch(`${base(server)}/%2e%2e/package.json`);
  assert.ok([403, 404].includes(response.status));
});
```

- [x] **Step 2: Run test to verify it fails**

Run: `node --test test/server.test.js`  
Expected: FAIL because `createAppServer` is missing.

- [x] **Step 3: Implement server**

使用 `http.createServer`；JSON 响应加入 `no-store`；静态文件拒绝 `..`、NUL 和目录请求；设置 CSP、`X-Content-Type-Options`、Referrer Policy；默认端口 4173。

- [x] **Step 4: Run tests**

Run: `node --test test/server.test.js`  
Expected: PASS.

---

### Task 4: 页面骨架与 HUD

**Files:**
- Create: `public/index.html`
- Create: `public/styles.css`
- Create: `public/hud.js`
- Create: `public/main.js`

**Interfaces:**
- Produces: `createHud(root): {update(data), setConnection(status), toggle(), showFromActivity()}`
- Consumes: `/api/fog` JSON contract from Task 2.

- [x] **Step 1: Add semantic page shell**

包含 `canvas#fog`、标题、实时状态、操作提示、离线提示和 WebGL fallback canvas；所有文本使用中文并保留英文作品副标题。

- [x] **Step 2: Implement HUD**

格式化 PM2.5、AQI、观察时间、来源与状态；鼠标静止 4 秒添加 `is-idle`，移动时移除；`H` 切换 `is-hidden`。

- [x] **Step 3: Run static smoke test**

Run: `node server/index.js` then open `http://localhost:4173/`.  
Expected: 页面无脚本错误，HUD 正常显示。

---

### Task 5: WebGL2 反馈绘画引擎

**Files:**
- Create: `public/fog-renderer.js`
- Create: `public/shaders/fog.frag.js`
- Create: `public/shaders/fog.vert.js`
- Create: `public/station-field.js`

**Interfaces:**
- Produces: `new FogRenderer(canvas)`
- Produces: `renderer.setData({meanPm25, trend, spread, stations})`
- Produces: `renderer.setPointer(x, y, strength)`
- Produces: `renderer.frame(now)`
- Produces: `renderer.setPaused(boolean)`

- [x] **Step 1: Implement fullscreen triangle and ping-pong buffers**

创建两个尺寸相同的 RGBA8 纹理；每帧把前一帧作为着色器输入并写入另一个缓冲；窗口缩放时重建纹理，尺寸最小为 1。

- [x] **Step 2: Implement station field**

把最多 64 个站点编码为 RGBA8：`x`、`y`、`intensity`、`delta`；经纬度映射为中国范围 `lon 73–135`、`lat 18–54`，并留出 5% 画布边距。

- [x] **Step 3: Implement impressionist shader**

叠加三组不同频率的 FBM、方向性拖曳、48 个站点高斯晕团、低频反馈、纸纹、暗角和轻微色差；PM2.5 驱动调色板、雾密度和生长速度。

- [x] **Step 4: Visual verification**

在 16:9 视口截图，确认画面有至少四层可辨识明度、无明显重复条带、无黑屏。用 3 张不同 PM2.5 值截图比较色温与浑浊程度。

---

### Task 6: 交互、平滑与降级

**Files:**
- Modify: `public/main.js`
- Modify: `public/fog-renderer.js`
- Create: `public/fallback-painter.js`

**Interfaces:**
- Consumes: `FogRenderer` from Task 5.
- Produces: 交互事件、数据平滑、离线 HUD、Canvas 2D fallback。

- [x] **Step 1: Implement data smoothing**

维护目标值和当前值，使用与帧时间相关的指数插值；数据切换时颜色和密度过渡约 24 秒。

- [x] **Step 2: Implement interaction**

指针移动产生流向扰动；点击产生一次脉冲；`F` 调用 `requestFullscreen()`；触摸事件使用 Pointer Events。

- [x] **Step 3: Implement fallback**

WebGL2 创建失败或上下文丢失时，使用 Canvas 2D 绘制柔和径向渐变、噪声颗粒与非常缓慢的漂移，HUD 显示 `CANVAS FALLBACK`。

- [x] **Step 4: Verify reduced motion and tab pause**

启用系统 reduced motion 后速度明显降低；切回标签页后时间差不会造成画面跳跃。

---

### Task 7: 集成测试、视觉验收与交付说明

**Files:**
- Create: `README.md`
- Create: `test/demo-data.test.js`
- Modify: `test/server.test.js`

- [x] **Step 1: Add contract tests**

验证 `/api/fog` 必要字段、数值范围、`mode` 枚举和站点坐标范围；验证 demo 数据在没有网络时仍满足契约。

- [x] **Step 2: Run all tests**

Run: `node --test`  
Expected: 所有测试 PASS。

- [x] **Step 3: Start and visually inspect**

Run: `node server/index.js`  
Expected: `http://localhost:4173` 返回实时或降级状态；画面持续缓慢变化；HUD、键盘和鼠标交互正常。

- [x] **Step 4: Write README**

记录启动方法、数据源、`SZ_APP_KEY`、端口、降级行为、作品交互和艺术映射。

- [x] **Step 5: Final commit**

```bash
git add server public test README.md package.json docs
git commit -m "feat: add live PM2.5 fog painting"
```
