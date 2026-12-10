function clamp01(value) {
  return Math.min(1, Math.max(0, value));
}

function stationCoordinates(lon, lat, id) {
  const lonNorm = clamp01((lon - 73) / 62);
  const latNorm = clamp01((lat - 18) / 36);
  const jitterSeed = [...String(id)].reduce((sum, char) => sum + char.charCodeAt(0), 0);
  const jitterX = (Math.sin(jitterSeed * 12.9898) * 0.5) * 0.018;
  const jitterY = (Math.cos(jitterSeed * 7.233) * 0.5) * 0.014;
  return [
    clamp01(0.065 + Math.pow(lonNorm, 0.72) * 0.87 + jitterX),
    clamp01(0.935 - Math.pow(latNorm, 0.92) * 0.87 + jitterY)
  ];
}

export class StationField {
  constructor(gl, maxStations = 64) {
    this.gl = gl;
    this.maxStations = maxStations;
    this.count = 0;
    this.data = new Uint8Array(maxStations * 4);
    this.texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.upload();
  }

  update(stations) {
    this.data.fill(0);
    const usable = (Array.isArray(stations) ? stations : [])
      .filter((station) => (
        Number.isFinite(station?.lat)
        && Number.isFinite(station?.lon)
        && Number.isFinite(station?.pollutionIndex)
      ))
      .slice(0, this.maxStations);

    usable.forEach((station, index) => {
      const [x, y] = stationCoordinates(station.lon, station.lat, station.id);
      const intensity = clamp01(station.pollutionIndex / 100);
      const change = Math.min(1, Math.max(-1, station.trend / 50));
      const offset = index * 4;
      this.data[offset] = Math.round(x * 255);
      this.data[offset + 1] = Math.round(y * 255);
      this.data[offset + 2] = Math.round(intensity * 255);
      this.data[offset + 3] = Math.round((change * 0.5 + 0.5) * 255);
    });

    this.count = usable.length;
    this.upload();
  }

  upload() {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      this.maxStations,
      1,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      this.data
    );
  }

  bind(unit = 1) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
  }
}
