function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function mixColor(a, b, amount) {
  const t = clamp(amount, 0, 1);
  return a.map((value, index) => Math.round(value + (b[index] - value) * t));
}

function rgba(color, alpha) {
  return `rgba(${color[0]}, ${color[1]}, ${color[2]}, ${alpha})`;
}

function palette(pressure) {
  const ground = mixColor([108, 91, 73], [63, 49, 40], clamp((pressure - 0.12) / 0.88, 0, 0.74));
  const ink = mixColor([6, 5, 4], [3, 2, 2], clamp((pressure - 0.18) / 0.82, 0, 1));
  const ivory = mixColor([232, 235, 225], [179, 161, 133], clamp((pressure - 0.20) / 0.78, 0, 0.60));
  const blue = mixColor([77, 122, 122], [79, 87, 84], clamp((pressure - 0.16) / 0.82, 0, 1));
  const green = mixColor([117, 135, 79], [148, 117, 51], clamp((pressure - 0.18) / 0.78, 0, 1));
  const red = mixColor([97, 66, 51], [122, 26, 12], clamp((pressure - 0.22) / 0.75, 0, 1));
  return { ground, ink, ivory, blue, green, red };
}

function fract(value) {
  return value - Math.floor(value);
}

function hash(index, salt = 0) {
  return fract(Math.sin(index * 127.1 + salt * 311.7) * 43758.5453);
}

export class FallbackPainter {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.data = { pollutionIndex: 28, trend: 0, spread: 0.3, stations: [] };
    this.pointer = [0.5, 0.5];
    this.pulse = 0;
    this.time = 0;
    this.last = 0;
    this.needsGround = true;
  }

  setData(data) {
    this.data = data;
  }

  setPointer(x, y) {
    this.pointer = [x, y];
  }

  pulseAt(x, y) {
    this.pointer = [x, y];
    this.pulse = 1;
  }

  resize() {
    const dpr = clamp(window.devicePixelRatio || 1, 1, 2);
    const width = Math.max(1, Math.floor(this.canvas.clientWidth * dpr));
    const height = Math.max(1, Math.floor(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
      this.needsGround = true;
      this.last = 0;
    }
  }

  paintGround(ground) {
    const ctx = this.ctx;
    const { width, height } = this.canvas;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.fillStyle = rgba(ground, 1);
    ctx.fillRect(0, 0, width, height);

    for (let index = 0; index < 3000; index += 1) {
      const x = hash(index, 1) * width;
      const y = hash(index, 2) * height;
      const length = 1 + hash(index, 3) * 6;
      ctx.strokeStyle = `rgba(205, 190, 165, ${0.008 + hash(index, 4) * 0.016})`;
      ctx.lineWidth = 0.3 + hash(index, 5) * 0.6;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + length, y + (hash(index, 6) - 0.5) * 0.7);
      ctx.stroke();
    }

    this.needsGround = false;
  }

  frame(timestamp) {
    this.resize();
    if (timestamp - this.last < 32) return;
    const ctx = this.ctx;
    const width = this.canvas.width;
    const height = this.canvas.height;
    const dt = this.last ? Math.min(0.1, (timestamp - this.last) / 1000) : 0.032;
    this.last = timestamp;
    this.time += dt;
    this.pulse *= Math.exp(-dt * 1.8);

    const pressure = clamp(Number(this.data.pollutionIndex) / 100 || 0, 0, 1);
    const colors = palette(pressure);
    if (this.needsGround) this.paintGround(colors.ground);

    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.fillStyle = rgba(colors.ground, 0.075);
    ctx.fillRect(0, 0, width, height);

    const unit = Math.min(width / (width / height), height) || height;
    const energy = clamp(
      0.18 + pressure * 0.72 + Math.min(Math.abs(Number(this.data.trend) || 0) / 100, 0.12),
      0,
      1
    );
    const spread = clamp(0.22 + pressure * 0.62 + (Number(this.data.spread) || 0) * 0.16, 0, 1);
    const paintColors = [colors.ink, colors.ink, colors.ivory, colors.blue, colors.green, colors.red];
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (let layer = 0; layer < 48; layer += 1) {
      const color = paintColors[layer % paintColors.length];
      const startX = hash(layer, 11) * width;
      const startY = hash(layer, 12) * height;
      const drift = this.time * (0.018 + hash(layer, 13) * 0.025);
      ctx.strokeStyle = rgba(color, 0.035 + hash(layer, 14) * 0.16);
      ctx.lineWidth = (0.45 + hash(layer, 15) * 3.2) * (unit / 720);

      ctx.beginPath();
      ctx.moveTo(startX, startY);
      let x = startX;
      let y = startY;
      for (let step = 0; step < 3; step += 1) {
        const span = unit * (0.10 + hash(layer * 8 + step, 16) * 0.32) * (0.6 + energy);
        const controlX = x + (hash(layer * 8 + step, 17) - 0.5) * span * 1.8 + Math.sin(drift + step) * span * spread * 0.35;
        const controlY = y + (hash(layer * 8 + step, 18) - 0.5) * span * 1.8 + Math.cos(drift * 0.8 + step) * span * spread * 0.35;
        x += (hash(layer * 8 + step, 19) - 0.5) * span * 1.4;
        y += (hash(layer * 8 + step, 20) - 0.5) * span * 1.4;
        ctx.quadraticCurveTo(controlX, controlY, clamp(x, -20, width + 20), clamp(y, -20, height + 20));
      }
      ctx.stroke();
    }

    for (let index = 0; index < this.data.stations.length; index += 1) {
      const station = this.data.stations[index];
      const xNorm = clamp((station.lon - 73) / 62, 0, 1);
      const yNorm = 1 - clamp((station.lat - 18) / 36, 0, 1);
      const x = (0.065 + Math.pow(xNorm, 0.72) * 0.87) * width;
      const y = (0.065 + yNorm * 0.87) * height;
      const intensity = clamp(station.pollutionIndex / 100, 0, 1);
      const radius = unit * (0.035 + intensity * 0.11);

      for (let mark = 0; mark < 8; mark += 1) {
        const angle = hash(index * 13 + mark, 31) * Math.PI * 2 + this.time * 0.018;
        const reach = radius * (0.25 + hash(index * 13 + mark, 32) * 0.85);
        const color = mark % 3 === 0 && intensity > 0.4 ? colors.red : mark % 2 === 0 ? colors.blue : colors.ink;
        ctx.strokeStyle = rgba(color, 0.045 + intensity * 0.12);
        ctx.lineWidth = (0.6 + hash(index * 13 + mark, 33) * 2.4) * (unit / 720);
        ctx.beginPath();
        ctx.moveTo(x + Math.cos(angle) * reach * 0.25, y + Math.sin(angle) * reach * 0.25);
        ctx.quadraticCurveTo(
          x + Math.cos(angle + 0.85) * reach,
          y + Math.sin(angle + 0.85) * reach,
          x + Math.cos(angle - 0.35) * reach * 1.4,
          y + Math.sin(angle - 0.35) * reach * 1.4
        );
        ctx.stroke();
      }
    }

    for (let index = 0; index < 220; index += 1) {
      const x = hash(index, 41) * width;
      const y = hash(index, 42) * height;
      const radius = unit * (0.0015 + Math.pow(hash(index, 43), 2) * 0.010) * (0.7 + spread);
      const color = index % 7 === 0 ? colors.red : index % 3 === 0 ? colors.blue : colors.ink;
      ctx.fillStyle = rgba(color, 0.10 + hash(index, 44) * 0.24);
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
    }

    for (let index = 0; index < 34; index += 1) {
      const x = hash(index, 51) * width;
      const y = hash(index, 52) * height * 0.78 + height * 0.06;
      const length = height * (0.04 + hash(index, 53) * 0.22) * (0.5 + energy);
      ctx.strokeStyle = rgba(index % 5 === 0 ? colors.blue : colors.ink, 0.08 + hash(index, 54) * 0.16);
      ctx.lineWidth = (0.5 + hash(index, 55) * 2.2) * (unit / 720);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.bezierCurveTo(x + Math.sin(this.time * 0.02 + index) * 6, y + length * 0.35, x - 3, y + length * 0.7, x, y + length);
      ctx.stroke();
    }

    const px = this.pointer[0] * width;
    const py = (1 - this.pointer[1]) * height;
    const burst = (0.03 + this.pulse * 0.10) * unit;
    for (let index = 0; index < 18; index += 1) {
      const angle = index / 18 * Math.PI * 2 + this.time * 0.02;
      const distance = burst * (0.35 + hash(index, 61) * 0.9);
      ctx.fillStyle = rgba(index % 3 === 0 ? colors.red : colors.ink, 0.08 + this.pulse * 0.12);
      ctx.beginPath();
      ctx.arc(px + Math.cos(angle) * distance, py + Math.sin(angle) * distance, unit * 0.0025, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
