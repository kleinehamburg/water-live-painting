import { StationField } from './station-field.js';
import { fogVertexShader } from './shaders/fog.vert.js';
import { waterFragmentShader } from './shaders/water.frag.js';
import { displayVertexShader } from './shaders/display.vert.js';
import { waterDisplayFragmentShader } from './shaders/water-display.frag.js';

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const message = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`Shader compilation failed: ${message}`);
  }
  return shader;
}

function createProgram(gl, vertexSource, fragmentSource) {
  const vertex = compileShader(gl, gl.VERTEX_SHADER, vertexSource);
  const fragment = compileShader(gl, gl.FRAGMENT_SHADER, fragmentSource);
  const program = gl.createProgram();
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const message = gl.getProgramInfoLog(program);
    gl.deleteProgram(program);
    throw new Error(`Shader link failed: ${message}`);
  }
  return program;
}

function uniformLocations(gl, program, names) {
  return Object.fromEntries(names.map((name) => [name, gl.getUniformLocation(program, name)]));
}

class RenderTarget {
  constructor(gl, width, height) {
    this.gl = gl;
    this.texture = gl.createTexture();
    this.framebuffer = gl.createFramebuffer();
    this.resize(width, height);
  }

  resize(width, height) {
    const gl = this.gl;
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, this.width, this.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.texture, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      throw new Error('Unable to create WebGL feedback framebuffer');
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  dispose() {
    this.gl.deleteTexture(this.texture);
    this.gl.deleteFramebuffer(this.framebuffer);
  }
}

export class WaterRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true
    });

    if (!this.gl) throw new Error('WebGL2 is unavailable');

    const gl = this.gl;
    this.program = createProgram(gl, fogVertexShader, waterFragmentShader);
    this.displayProgram = createProgram(gl, displayVertexShader, waterDisplayFragmentShader);
    this.uniforms = uniformLocations(gl, this.program, [
      'u_resolution', 'u_time', 'u_dt', 'u_pressure', 'u_trend', 'u_spread',
      'u_growth', 'u_density', 'u_reducedMotion', 'u_prev', 'u_stations',
      'u_stationCount', 'u_pointer', 'u_pointerStrength'
    ]);
    this.displayUniforms = uniformLocations(gl, this.displayProgram, ['u_image', 'u_pressure']);

    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const fogPosition = gl.getAttribLocation(this.program, 'a_position');
    const displayPosition = gl.getAttribLocation(this.displayProgram, 'a_position');
    gl.enableVertexAttribArray(fogPosition);
    gl.vertexAttribPointer(fogPosition, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    this.displayVao = gl.createVertexArray();
    gl.bindVertexArray(this.displayVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.enableVertexAttribArray(displayPosition);
    gl.vertexAttribPointer(displayPosition, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    this.stationField = new StationField(gl, 64);
    this.current = { pressure: 0.28, trend: 0, spread: 0.3 };
    this.target = { ...this.current };
    this.pointer = [0.5, 0.5];
    this.pointerStrength = 0;
    this.clickPulse = 0;
    this.reducedMotion = 0;
    this.time = 0;
    this.lastTimestamp = 0;
    this.frames = 0;
    this.targets = null;
    this.width = 0;
    this.height = 0;
    this.contextLost = false;
    this.lastFrameDraws = 0;

    canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      this.contextLost = true;
      this.onContextLost?.();
    });
    canvas.addEventListener('webglcontextrestored', () => {
      window.location.reload();
    });

    this.resize();
    this.clearTargets();
  }

  resize() {
    const dpr = clamp(window.devicePixelRatio || 1, 1, 2);
    const width = Math.max(1, Math.floor(this.canvas.clientWidth * dpr));
    const height = Math.max(1, Math.floor(this.canvas.clientHeight * dpr));
    if (width === this.width && height === this.height && this.targets) return;

    this.width = width;
    this.height = height;
    this.canvas.width = width;
    this.canvas.height = height;

    if (this.targets) {
      this.targets[0].dispose();
      this.targets[1].dispose();
    }
    this.targets = [
      new RenderTarget(this.gl, width, height),
      new RenderTarget(this.gl, width, height)
    ];
    this.readIndex = 0;
    this.clearTargets();
  }

  clearTargets() {
    if (!this.targets) return;
    const gl = this.gl;
    for (const target of this.targets) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
      gl.viewport(0, 0, target.width, target.height);
      gl.clearColor(0.425, 0.355, 0.285, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  setData(data, { immediate = false } = {}) {
    this.target = {
      pressure: clamp(Number(data?.pollutionIndex) / 100 || 0, 0, 1),
      trend: clamp(Number(data?.trend) / 100 || 0, -1, 1),
      spread: clamp(Number(data?.spread) || 0, 0, 1)
    };
    this.stationField.update(data?.stations || []);

    if (immediate || this.frames === 0) {
      this.current = { ...this.target };
      if (this.frames === 0) this.warmUp(84);
    }
  }

  setReducedMotion(enabled) {
    this.reducedMotion = enabled ? 1 : 0;
  }

  setPointer(x, y, energy = 0) {
    this.pointer = [clamp(x, 0, 1), clamp(y, 0, 1)];
    this.pointerStrength = clamp(Math.max(this.pointerStrength, energy), 0, 1);
  }

  pulse(x, y) {
    this.pointer = [clamp(x, 0, 1), clamp(y, 0, 1)];
    this.clickPulse = 1;
  }

  warmUp(frameCount = 84) {
    if (!this.targets) return;
    for (let index = 0; index < frameCount; index += 1) {
      this.drawFrame(1 / 60);
    }
    this.lastTimestamp = 0;
    this.frames = frameCount;
  }

  damp(dt) {
    const response = 1 - Math.exp(-dt / 24);
    this.current.pressure += (this.target.pressure - this.current.pressure) * response;
    this.current.trend += (this.target.trend - this.current.trend) * response;
    this.current.spread += (this.target.spread - this.current.spread) * response;
  }

  drawFrame(dt) {
    if (!this.targets || this.contextLost) return;

    const gl = this.gl;
    this.time += dt;
    const read = this.targets[this.readIndex];
    const write = this.targets[1 - this.readIndex];
    const pollution = clamp(this.current.pressure, 0, 1);
    const growth = clamp(
      0.20
      + pollution * 0.48
      + Math.min(Math.abs(this.current.trend), 1) * 0.18
      + this.current.spread * 0.18,
      0,
      1
    );
    const density = clamp(
      0.14 + pollution * 0.68 + this.current.spread * 0.18,
      0,
      1
    );

    gl.bindFramebuffer(gl.FRAMEBUFFER, write.framebuffer);
    gl.viewport(0, 0, write.width, write.height);
    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, read.texture);
    gl.uniform1i(this.uniforms.u_prev, 0);
    this.stationField.bind(1);
    gl.uniform1i(this.uniforms.u_stations, 1);

    gl.uniform2f(this.uniforms.u_resolution, write.width, write.height);
    gl.uniform1f(this.uniforms.u_time, this.time);
    gl.uniform1f(this.uniforms.u_dt, dt);
    gl.uniform1f(this.uniforms.u_pressure, this.current.pressure);
    gl.uniform1f(this.uniforms.u_trend, this.current.trend);
    gl.uniform1f(this.uniforms.u_spread, this.current.spread);
    gl.uniform1f(this.uniforms.u_growth, growth);
    gl.uniform1f(this.uniforms.u_density, density);
    gl.uniform1f(this.uniforms.u_reducedMotion, this.reducedMotion);
    gl.uniform1i(this.uniforms.u_stationCount, this.stationField.count);
    gl.uniform2f(this.uniforms.u_pointer, this.pointer[0], this.pointer[1]);
    gl.uniform1f(
      this.uniforms.u_pointerStrength,
      clamp(this.pointerStrength + this.clickPulse, 0, 1)
    );

    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.readIndex = 1 - this.readIndex;

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.useProgram(this.displayProgram);
    gl.bindVertexArray(this.displayVao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, write.texture);
    gl.uniform1i(this.displayUniforms.u_image, 0);
    gl.uniform1f(this.displayUniforms.u_pressure, pollution);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
  }

  frame(timestamp) {
    if (this.contextLost) return;
    this.resize();
    if (!this.targets) return;

    const dt = this.lastTimestamp
      ? clamp((timestamp - this.lastTimestamp) / 1000, 0.001, 0.05)
      : 1 / 60;
    this.lastTimestamp = timestamp;
    this.damp(dt);
    this.pointerStrength *= Math.exp(-dt * 1.35);
    this.clickPulse *= Math.exp(-dt * 1.9);
    this.drawFrame(dt);
    this.frames += 1;
    this.lastFrameDraws += 1;
  }
}
