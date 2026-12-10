const CITIES = [
  ['北京市', 39.9042, 116.4074], ['天津市', 39.0842, 117.2009],
  ['石家庄市', 38.0428, 114.5149], ['太原市', 37.8706, 112.5489],
  ['呼和浩特市', 40.8426, 111.7492], ['沈阳市', 41.8057, 123.4315],
  ['大连市', 38.9140, 121.6147], ['长春市', 43.8171, 125.3235],
  ['哈尔滨市', 45.8038, 126.5349], ['上海市', 31.2304, 121.4737],
  ['南京市', 32.0603, 118.7969], ['杭州市', 30.2741, 120.1551],
  ['合肥市', 31.8206, 117.2272], ['福州市', 26.0745, 119.2965],
  ['厦门市', 24.4798, 118.0894], ['南昌市', 28.6829, 115.8579],
  ['济南市', 36.6512, 117.1201], ['青岛市', 36.0671, 120.3826],
  ['郑州市', 34.7466, 113.6254], ['武汉市', 30.5928, 114.3055],
  ['长沙市', 28.2282, 112.9388], ['广州市', 23.1291, 113.2644],
  ['深圳市', 22.5431, 114.0579], ['南宁市', 22.8170, 108.3665],
  ['海口市', 20.0440, 110.1999], ['重庆市', 29.5630, 106.5516],
  ['成都市', 30.5728, 104.0668], ['贵阳市', 26.6470, 106.6302],
  ['昆明市', 25.0389, 102.7183], ['拉萨市', 29.6520, 91.1721],
  ['西安市', 34.3416, 108.9398], ['兰州市', 36.0611, 103.8343],
  ['西宁市', 36.6171, 101.7782], ['银川市', 38.4872, 106.2309],
  ['乌鲁木齐市', 43.8256, 87.6168]
];

function wave(index, time) {
  const phase = index * 1.73 + time / 3_600_000;
  return 0.5 + 0.5 * Math.sin(phase) * Math.cos(phase * 0.31);
}

export function createDemoWaterData(date = new Date()) {
  const time = date.getTime();
  const stations = CITIES.map(([city, lat, lon], index) => {
    const regional = wave(index, time);
    const waterClass = Number((1.35 + regional * 3.4).toFixed(1));
    const pollutionIndex = Number(Math.min(
      100,
      8 + (waterClass - 1) / 5 * 70 + (index % 6) * 1.7
    ).toFixed(2));
    return {
      id: `local-demo-${city}`,
      city,
      province: '',
      lat,
      lon,
      pollutionIndex,
      waterClass,
      worstClass: Math.min(6, Math.ceil(waterClass + (index % 3) * 0.35)),
      sectionCount: 1,
      trend: Number(((wave(index + 9, time) - 0.5) * 6).toFixed(2)),
      dominantIndicator: ['高锰酸盐指数', '氨氮', '总磷', '总氮'][index % 4],
      observedAt: date.toISOString()
    };
  });
  const values = stations.map((station) => station.pollutionIndex).sort((a, b) => a - b);
  const median = values[Math.floor(values.length / 2)];
  const low = values[Math.floor(values.length * 0.1)];
  const high = values[Math.floor(values.length * 0.9)];
  const medianClass = stations
    .map((station) => station.waterClass)
    .sort((a, b) => a - b)[Math.floor(stations.length / 2)];

  return {
    mode: 'demo',
    source: 'LOCAL SYNTHETIC',
    sourceUrl: 'https://szzdjc.cnemc.cn:8070/GJZ/Business/Publish/Main.html',
    observedAt: date.toISOString(),
    fetchedAt: date.toISOString(),
    pollutionIndex: Number(median.toFixed(2)),
    trend: Number((
      stations.reduce((total, station) => total + station.trend, 0) / stations.length
    ).toFixed(2)),
    spread: Number(Math.min(1, (high - low) / 100).toFixed(2)),
    medianWaterClass: Number(medianClass.toFixed(1)),
    cityCoverage: 0,
    sectionCount: stations.length,
    stations,
    warning: '数据服务暂不可达，当前为本地艺术演示数据。'
  };
}
