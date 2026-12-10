# 水 · A Live Painting of Water

《水相》是一件由中国地表水自动监测数据驱动的生成式数字绘画。作品延续波洛克式衍生版的画面语言，以厚涂底色、网状颜料线、滴落、纸感颗粒和缓慢反馈流动构成画面，把城市水质类别与污染物压力转译为色调、密度、扩散和运动，而不是呈现为地图或图表。

画面为 16:9 宽银幕构图。清洁水体偏冷青、青瓷与乳白；压力升高时转向灰绿、赭黄、铁锈与黑褐。城市监测数据形成局部颜料节点，但画面不标注城市名称，也不绘制行政边界。

## 启动

需要 Node.js 20 或更高版本，不需要安装第三方依赖。

```bash
node server/index.js
```

打开：

```text
http://127.0.0.1:4175
```

也可以使用：

```bash
PORT=8080 HOST=0.0.0.0 node server/index.js
```

## 数据来源

默认使用公众环境研究中心（IPE）蔚蓝地图的地表水水质数据：

```text
https://www.ipe.org.cn/MapWater/water_2.html?q=2
```

数据接口：

```text
POST https://www.ipe.org.cn/data_ashx/GetAirData.ashx?xx=getwater_fenye
```

IPE 数据说明页面列出：2021 年起国控地表水每 4 小时监测数据，以及 2016 年起国控、省控、市控站点的月度和季度数据。页面注明数据来源为生态环境部、各省市生态环境厅（局）和流域水利委员会。

服务端每次刷新读取全国地表水列表约 11 页，每页 1,000 条，再按地区名称匹配上一版延续的 48 个代表性城市。相比逐城请求，请求数从约 48 次降到 11 次。结果缓存 10 分钟；IPE 数据实际按约 4 小时更新。列表接口不提供逐断面的观测时刻，因此 HUD 中显示的是本次抓取时间，不是精确采样时间。

如果需要直接使用 CNEMC 城市断面源，可以显式启动：

```bash
WATER_SOURCE=cnemc node server/index.js
```

作品页面保留：**数据未经审核，仅供参考**。本作品不是水质评价、健康建议或科学分析工具。

## 数据到绘画

每个城市汇总有效断面后计算：

- `waterClass`：水质类别中位数，I 至劣 V。
- `worstClass`：该城市有效断面中的最差类别。
- `indicatorPressure`：高锰酸盐指数、氨氮、总磷、总氮分别按 V 类上限归一化后取最大值。
- `pollutionIndex`：有污染物指标时使用 `100 × (0.7 × 类别压力 + 0.3 × 指标压力)`；IPE 列表只提供水质类别时直接使用 `100 × 类别压力`。

`pollutionIndex` 是明确标注的艺术映射指数，不是官方综合指数。

| 数据 | 视觉映射 |
| --- | --- |
| 水质压力 | 暗部重量、颜料密度、铁锈色比例与浑浊感 |
| 相较上次快照的变化 | 颜料注入速度、滴落长度与局部红色偏移 |
| 城市间离散度 | 网状线分裂、颜料团范围与冷暖并置 |
| 水质类别 | 冷青、青瓷、灰绿、赭黄、铁锈和黑褐的调色板 |
| 城市经纬度 | 稳定空间锚点上的局部颜料晕团 |
| 时间与低频噪声 | 缓慢流动、纤维漂移和反馈呼吸 |

数据首次到达时直接校准画面；后续变化采用约 24 秒的平滑过渡。没有历史值时不制造趋势。

## 状态与降级

HUD 显示：

- `LIVE`：成功读取 IPE 全国地表水列表。
- `STALE`：刷新失败，保留最后一次成功数据。
- `DEMO`：没有历史成功数据，使用明确标注的合成演示数据。
- `OFFLINE`：浏览器同时无法读取本地 API 和静态快照。

浏览器优先请求 `/api/water`，失败后读取 `public/data/water.json`。如果浏览器不支持 WebGL2，作品自动切换到 Canvas 2D 绘画。

刷新公开快照：

```bash
npm run data:refresh
```

如果刷新失败且已有成功的公开快照，脚本会保留旧文件。

## 交互

- 移动鼠标：扰动局部颜料。
- 点击或触摸：释放一次扩散。
- `H`：隐藏或显示界面。
- `F`：进入或退出全屏。
- 鼠标静止 4 秒后界面淡出。
- 系统启用 reduced motion 时，运动速度与位移显著降低。

## 测试

```bash
node --test
```

测试覆盖水质单元格解析、城市与全国聚合、IPE 分页与 HTML 解析、CNEMC 可选源容错、10 分钟缓存、数据源切换、趋势基线、`live/stale/demo` 降级、HTTP 路由、静态文件安全、浏览器 API→静态回退和 Canvas 2D 回退。

## 项目结构

```text
server/
  index.js             HTTP 服务与运行时组合
  water-cities.js      48 个代表性城市及其空间锚点
  water-data.js        水质解析、聚合与契约校验
  ipe-water-source.js  IPE 全国地表水分页列表
  water-source.js      CNEMC 可选城市断面源
  water-service.js     10 分钟缓存、趋势基线与降级
  demo-water-data.js   合成演示数据
  static-server.js     安全的静态文件服务
public/
  main.js              加载顺序、动画、交互与轮询
  water-renderer.js    WebGL2 反馈绘画引擎
  station-field.js     城市数据到 GPU 纹理
  shaders/             波洛克式水质绘画与最终色调映射
  fallback-painter.js  Canvas 2D 绘画降级
  hud.js               水质 HUD
  data/water.json      最后一次公开快照
scripts/
  fetch-water-data.mjs 静态快照刷新
```

## 公网版本

作品已发布到 GitHub Pages：

```text
https://kleinehamburg.github.io/water-live-painting/
```

Render 常驻抓取版本：

```text
https://water-live-painting.onrender.com
```

源码仓库：

```text
https://github.com/kleinehamburg/water-live-painting
```

GitHub Pages 由 Actions 每 10 分钟检查一次 IPE 全国地表水列表。Render Free Web Service 直接运行 Node 服务，通过 `/api/water` 抓取并缓存 IPE 数据；免费实例在无访问时会休眠，冷启动可能需要约 50 秒。
