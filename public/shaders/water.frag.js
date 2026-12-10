export const waterFragmentShader = `#version 300 es
precision highp float;

uniform vec2 u_resolution;
uniform float u_time;
uniform float u_dt;
uniform float u_pressure;
uniform float u_trend;
uniform float u_spread;
uniform float u_growth;
uniform float u_density;
uniform float u_reducedMotion;
uniform sampler2D u_prev;
uniform sampler2D u_stations;
uniform int u_stationCount;
uniform vec2 u_pointer;
uniform float u_pointerStrength;

out vec4 outColor;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash12(i);
  float b = hash12(i + vec2(1.0, 0.0));
  float c = hash12(i + vec2(0.0, 1.0));
  float d = hash12(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float fbm5(vec2 p) {
  float value = 0.0;
  float amplitude = 0.53;
  mat2 rotation = mat2(0.80, 0.60, -0.60, 0.80);
  for (int i = 0; i < 5; i++) {
    value += amplitude * noise(p);
    p = rotation * p * 2.03 + 13.9;
    amplitude *= 0.49;
  }
  return value;
}

mat2 rotate2d(float angle) {
  float s = sin(angle);
  float c = cos(angle);
  return mat2(c, -s, s, c);
}

vec3 groundColor(float pressure) {
  return mix(
    vec3(0.425, 0.355, 0.285),
    vec3(0.245, 0.190, 0.155),
    smoothstep(0.15, 0.95, pressure) * 0.74
  );
}

vec3 darkPaint(float pressure) {
  return mix(
    vec3(0.020, 0.016, 0.013),
    vec3(0.008, 0.005, 0.004),
    smoothstep(0.20, 0.98, pressure)
  );
}

vec3 ivoryPaint(float pressure) {
  return mix(
    vec3(0.91, 0.92, 0.88),
    vec3(0.70, 0.63, 0.52),
    smoothstep(0.22, 0.96, pressure) * 0.60
  );
}

vec3 bluePaint(float pressure) {
  return mix(
    vec3(0.30, 0.48, 0.48),
    vec3(0.31, 0.34, 0.33),
    smoothstep(0.18, 0.92, pressure)
  );
}

vec3 greenPaint(float pressure) {
  return mix(
    vec3(0.46, 0.53, 0.31),
    vec3(0.58, 0.46, 0.20),
    smoothstep(0.22, 0.90, pressure)
  );
}

vec3 redPaint(float pressure) {
  return mix(
    vec3(0.38, 0.26, 0.20),
    vec3(0.48, 0.10, 0.045),
    smoothstep(0.25, 0.94, pressure)
  );
}

void main() {
  vec2 uv = gl_FragCoord.xy / u_resolution;
  vec2 aspect = vec2(u_resolution.x / max(u_resolution.y, 1.0), 1.0);
  vec2 aspectUv = (uv - 0.5) * aspect;
  float reduced = clamp(u_reducedMotion, 0.0, 1.0);
  float frameStep = clamp(u_dt * 60.0, 0.0, 3.0);
  float time = u_time * mix(1.0, 0.32, reduced);
  float pressure = clamp(u_pressure, 0.0, 1.0);
  float pollution = pressure;
  float energy = clamp(0.18 + u_growth * 0.70 + abs(u_trend) * 0.18 + u_density * 0.24, 0.0, 1.0);
  float dispersion = clamp(u_spread, 0.0, 1.0);

  vec3 ground = groundColor(pressure);
  vec3 dark = darkPaint(pressure);
  vec3 ivory = ivoryPaint(pressure);
  vec3 blue = bluePaint(pressure);
  vec3 green = greenPaint(pressure);
  vec3 red = redPaint(pressure);

  float canvasFiber = noise(gl_FragCoord.xy * vec2(0.045, 1.45));
  float canvasGrain = hash12(gl_FragCoord.xy + 9.0) - 0.5;
  ground *= 0.982 + canvasFiber * 0.018;
  ground += canvasGrain * 0.014;

  vec2 macro = vec2(
    fbm5(aspectUv * 1.02 + vec2(time * 0.0050, -time * 0.0038) + 3.8),
    fbm5(aspectUv * 1.27 + vec2(-time * 0.0062, time * 0.0071) + 16.2)
  );
  vec2 detail = vec2(
    fbm5(aspectUv * 3.2 + macro * 1.65 + vec2(time * 0.013, 0.0)),
    fbm5(aspectUv * 3.7 + macro * 1.28 + vec2(0.0, -time * 0.010) + 8.4)
  );

  vec2 pointerDelta = (uv - u_pointer) * aspect;
  float pointerField = exp(-dot(pointerDelta, pointerDelta) * 42.0) * u_pointerStrength;
  vec2 flow = vec2(
    (macro.x - 0.5) * mix(0.0005, 0.0028, energy),
    (macro.y - 0.5) * mix(0.0004, 0.0022, energy)
  );
  flow += normalize(pointerDelta + vec2(0.0001)) * pointerField * 0.010;

  vec2 feedbackUv = uv + flow * frameStep + (detail - 0.5) * 0.0022;
  vec3 previous = texture(u_prev, clamp(feedbackUv, vec2(0.001), vec2(0.999))).rgb;
  previous = mix(ground, previous, 0.9961);

  vec2 p = aspectUv;
  vec2 q = vec2(
    fbm5(p * 1.15 + vec2(time * 0.0060, -time * 0.0042) + 5.0),
    fbm5(p * 1.31 + vec2(-time * 0.0051, time * 0.0068) + 18.0)
  );
  vec2 r = vec2(
    fbm5(p * 2.45 + q * 1.72 + vec2(time * 0.010, 0.0) + 9.0),
    fbm5(p * 2.18 + q * 1.38 + vec2(0.0, -time * 0.009) + 26.0)
  );
  vec2 warp = p + (q - 0.5) * mix(0.18, 0.42, dispersion) + (r - 0.5) * mix(0.07, 0.22, energy);
  warp += normalize(pointerDelta + vec2(0.0001)) * pointerField * 0.09;

  float bandBroad = abs(sin(warp.x * 4.7 + warp.y * 2.8 + fbm5(warp * 1.8 + time * 0.004) * 5.2));
  float broadLine = 1.0 - smoothstep(0.045, 0.185, bandBroad);
  float bandBroad2 = abs(sin(warp.y * 6.4 - warp.x * 3.1 + fbm5(warp * 2.2 - time * 0.003) * 5.8));
  float broadLine2 = 1.0 - smoothstep(0.032, 0.135, bandBroad2);

  float bandThread = abs(sin(warp.x * 9.4 - warp.y * 6.3 + fbm5(warp * 3.1 - time * 0.006) * 6.4));
  float threadLine = 1.0 - smoothstep(0.022, 0.082, bandThread);
  float network = abs(fbm5(warp * 3.35 + vec2(time * 0.008, -time * 0.005) + 7.0) - 0.5);
  float networkLine = 1.0 - smoothstep(0.008, 0.045, network);

  float bandBright = abs(sin(warp.y * 4.8 - warp.x * 6.1 + fbm5(warp * 2.7 + time * 0.004) * 6.2));
  float brightLine = 1.0 - smoothstep(0.042, 0.175, bandBright);
  float bandBright2 = abs(sin(warp.x * 7.2 + warp.y * 5.0 + fbm5(warp * 3.8 + 15.0) * 6.8));
  float brightLine2 = 1.0 - smoothstep(0.030, 0.125, bandBright2);
  float bandBright3 = abs(sin(warp.y * 8.8 + warp.x * 2.2 + fbm5(warp * 4.6 - 6.0) * 7.1));
  float brightLine3 = 1.0 - smoothstep(0.024, 0.105, bandBright3);

  float loopRadius = length(warp * vec2(1.05, 0.72));
  float bandLoop = abs(sin(loopRadius * 15.0 + fbm5(warp * 2.6 + time * 0.003) * 6.0));
  float loopLine = 1.0 - smoothstep(0.018, 0.068, bandLoop);

  float bandLong = abs(sin(warp.x * 15.5 + warp.y * 1.7 + fbm5(warp * 4.2 + 11.0) * 7.5));
  float longLine = 1.0 - smoothstep(0.012, 0.048, bandLong);

  vec2 dropGrid = aspectUv * vec2(76.0, 54.0);
  vec2 dropCell = floor(dropGrid);
  vec2 dropLocal = fract(dropGrid) - 0.5;
  float dropRandom = hash12(dropCell + vec2(7.0, 23.0));
  float dropRadius = length(dropLocal) * mix(1.0, 1.7, hash12(dropCell + vec2(17.0, 5.0)));
  float dropThreshold = mix(0.86, 0.64, clamp(u_density + dispersion * 0.45, 0.0, 1.0));
  float drops = (1.0 - smoothstep(0.04, 0.17, dropRadius)) * step(dropThreshold, dropRandom);

  vec2 fineDropGrid = aspectUv * vec2(150.0, 105.0);
  vec2 fineDropCell = floor(fineDropGrid);
  vec2 fineDropLocal = fract(fineDropGrid) - 0.5;
  float fineDropRandom = hash12(fineDropCell + vec2(31.0, 13.0));
  float fineDrops = (1.0 - smoothstep(0.04, 0.24, length(fineDropLocal))) * step(mix(0.90, 0.73, dispersion), fineDropRandom);

  vec2 dripGrid = vec2(uv.x * 36.0, uv.y * 1.1);
  vec2 dripCell = floor(dripGrid);
  float dripCenter = abs(fract(dripGrid.x + hash12(vec2(dripCell.y, 4.0)) * 0.18) - 0.5);
  float dripPresence = step(0.86, hash12(vec2(dripCell.x, dripCell.y + 8.0)));
  float dripLength = smoothstep(0.18, 0.88, fract(uv.y + time * 0.010 + hash12(vec2(dripCell.x, 3.0))));
  float drips = (1.0 - smoothstep(0.018, 0.065, dripCenter)) * dripPresence * dripLength * mix(0.35, 1.0, energy);

  float stationMask = 0.0;
  vec3 stationColor = vec3(0.0);
  float stationEnergy = 0.0;
  for (int i = 0; i < 64; i++) {
    if (i >= u_stationCount) break;
    vec4 encoded = texelFetch(u_stations, ivec2(i, 0), 0);
    if (encoded.z < 0.01) continue;

    vec2 stationPos = encoded.xy;
    float intensity = encoded.z;
    float change = encoded.w * 2.0 - 1.0;
    vec2 delta = (uv - stationPos) * aspect;
    float angle = atan(delta.y, delta.x);
    float petal = 0.70 + 0.30 * sin(angle * 7.0 + float(i) * 1.6 + time * 0.022);
    float radius = mix(0.050, 0.16, pow(intensity, 1.15)) * mix(0.95, 1.35, energy);
    float bloom = exp(-dot(delta, delta) / max(radius * radius, 0.0006)) * petal;
    float localHeat = smoothstep(0.30, 0.88, intensity);
    vec3 tint = mix(blue, green, 0.26 + 0.16 * sin(float(i) * 2.1));
    tint = mix(tint, red, localHeat * (0.48 + max(change, 0.0) * 0.24));

    stationMask += bloom * intensity;
    stationColor += tint * bloom * intensity;
    stationEnergy += exp(-dot(delta, delta) / 0.00058) * intensity;
  }

  vec3 stationMean = stationColor / max(stationMask, 0.001);
  float allover = smoothstep(0.18, 0.82, fbm5(aspectUv * 1.22 + macro * 0.82 + vec2(-time * 0.003, time * 0.002) + 28.0));
  float linePressure = mix(0.54, 1.0, energy) * mix(0.78, 1.0, allover);

  float darkMass = smoothstep(
    0.18,
    0.74,
    fbm5(aspectUv * 0.88 + q * 0.96 + vec2(time * 0.002, -time * 0.0015) + 12.0)
  );
  float warmMass = smoothstep(
    0.34,
    0.82,
    fbm5(aspectUv * 1.28 + r * 0.72 + vec2(-time * 0.003, time * 0.002) + 29.0)
  );
  vec3 painting = ground;
  painting = mix(painting, dark, darkMass * (0.34 + pollution * 0.42));
  painting = mix(painting, mix(ground, red, 0.34), warmMass * (0.12 + pollution * 0.24));
  painting = mix(painting, mix(ground, blue, 0.22), smoothstep(0.30, 0.80, q.x) * 0.10);
  painting = mix(painting, mix(dark, green, 0.20), smoothstep(0.35, 0.82, r.y) * 0.10);
  painting = mix(painting, dark, broadLine * linePressure * 0.78);
  painting = mix(painting, mix(dark, red, 0.22 + pollution * 0.18), broadLine2 * linePressure * (0.46 + pollution * 0.24));
  painting = mix(painting, dark, networkLine * linePressure * 0.54);
  painting = mix(painting, ivory, brightLine * linePressure * 0.90);
  painting = mix(painting, mix(ivory, green, 0.28), brightLine2 * linePressure * 0.52);
  painting = mix(painting, mix(ivory, blue, 0.20), brightLine3 * linePressure * 0.58);
  painting = mix(painting, ivory, threadLine * linePressure * 0.70);
  painting = mix(painting, blue, loopLine * linePressure * mix(0.28, 0.42, dispersion));
  painting = mix(painting, green, longLine * linePressure * 0.62);
  painting = mix(painting, stationMean, clamp(stationMask * 0.24, 0.0, 0.42));
  painting = mix(painting, dark, clamp(stationEnergy * 0.10, 0.0, 0.20));
  painting = mix(painting, red, drops * (0.52 + pollution * 0.36));
  painting = mix(painting, dark, fineDrops * 0.70);
  painting = mix(painting, dark, drips * 0.74);

  float creamMass = smoothstep(
    0.30,
    0.74,
    fbm5(aspectUv * 1.34 + r * 0.84 + vec2(-time * 0.0025, time * 0.0018) + 36.0)
  );
  painting = mix(painting, mix(ivory, ground, 0.20), creamMass * 0.29);

  float insideCanvas = smoothstep(0.0, 0.045, uv.x)
    * smoothstep(0.0, 0.045, 1.0 - uv.x)
    * smoothstep(0.0, 0.050, uv.y)
    * smoothstep(0.0, 0.050, 1.0 - uv.y);
  vec3 rawCanvas = vec3(0.57, 0.51, 0.43) * (0.96 + canvasFiber * 0.04);
  painting = mix(rawCanvas, painting, insideCanvas);

  float fogVeil = smoothstep(
    0.30,
    0.80,
    fbm5(aspectUv * 0.82 + vec2(-time * 0.0060, time * 0.0037) + 17.0)
  );
  fogVeil *= smoothstep(
    0.38,
    0.82,
    fbm5(aspectUv * 1.86 + vec2(time * 0.0042, -time * 0.0028) + 6.0)
  );
  painting = mix(painting, mix(ground, ivory, 0.38), fogVeil * 0.055);
  float cleanWater = 1.0 - smoothstep(0.12, 0.66, pollution);
  painting = mix(painting, mix(ground, blue, 0.42), cleanWater * 0.085);
  painting = mix(painting, ivory, cleanWater * 0.030);
  painting = mix(painting, ground, pointerField * 0.060);

  float paperGrain = hash12(gl_FragCoord.xy + fract(time) * 701.0) - 0.5;
  painting *= 0.991 + canvasFiber * 0.009;
  painting += paperGrain * (0.010 + pollution * 0.003);

  float injection = 0.042 + pollution * 0.012 + clamp(abs(u_trend), 0.0, 1.0) * 0.008;
  vec3 color = mix(previous, painting, injection);
  color = mix(color, dark, pointerField * 0.020);

  float edge = length((uv - 0.5) * aspect);
  float vignette = smoothstep(0.38, 1.05, edge);
  color = mix(color, ground * 0.94, vignette * 0.045);
  color = clamp(color, vec3(0.0), vec3(1.0));
  outColor = vec4(color, 1.0);
}
`;
