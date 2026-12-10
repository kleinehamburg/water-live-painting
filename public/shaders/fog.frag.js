export const fogFragmentShader = `#version 300 es
precision highp float;

uniform vec2 u_resolution;
uniform float u_time;
uniform float u_dt;
uniform float u_pm;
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
  float amplitude = 0.52;
  mat2 rotation = mat2(0.80, 0.60, -0.60, 0.80);
  for (int i = 0; i < 5; i++) {
    value += amplitude * noise(p);
    p = rotation * p * 2.04 + 17.13;
    amplitude *= 0.49;
  }
  return value;
}

vec3 palette(float pm) {
  vec3 mineral = vec3(0.30, 0.43, 0.45);
  vec3 pearl = vec3(0.90, 0.87, 0.80);
  vec3 mutedAsh = vec3(0.49, 0.46, 0.44);
  vec3 ochre = vec3(0.60, 0.43, 0.25);
  vec3 rust = vec3(0.40, 0.22, 0.16);

  vec3 color = mix(mineral, pearl, 0.48 + 0.16 * (1.0 - smoothstep(8.0, 48.0, pm)));
  color = mix(color, mutedAsh, smoothstep(22.0, 78.0, pm));
  color = mix(color, ochre, smoothstep(62.0, 138.0, pm));
  color = mix(color, rust, smoothstep(128.0, 235.0, pm));
  return color;
}

void main() {
  vec2 uv = gl_FragCoord.xy / u_resolution;
  vec2 aspect = vec2(u_resolution.x / max(u_resolution.y, 1.0), 1.0);
  float reduced = clamp(u_reducedMotion, 0.0, 1.0);
  float frameStep = clamp(u_dt * 60.0, 0.0, 3.0);
  float time = u_time * mix(1.0, 0.34, reduced);
  float pollution = smoothstep(5.0, 180.0, max(u_pm, 0.0));
  float turbidity = smoothstep(0.0, 120.0, max(u_pm, 0.0));
  vec3 base = palette(max(u_pm, 0.0));
  vec3 pearl = vec3(0.93, 0.90, 0.84);
  vec3 warm = mix(vec3(0.86, 0.69, 0.43), vec3(0.52, 0.24, 0.14), pollution);

  vec2 macro = vec2(
    fbm5(uv * vec2(1.35, 1.05) + vec2(time * 0.010, -time * 0.006)),
    fbm5(uv * vec2(1.15, 1.55) + vec2(-time * 0.008, time * 0.012) + 8.7)
  );
  vec2 detail = vec2(
    fbm5(uv * 3.4 + macro * 1.8 + vec2(time * 0.018, 0.0)),
    fbm5(uv * 3.1 + macro * 1.4 + vec2(0.0, -time * 0.015) + 21.4)
  );

  float driftSpeed = mix(0.00055, 0.0022, turbidity) * (1.0 - reduced * 0.68);
  float growthSpeed = mix(0.00022, 0.00105, clamp(u_growth, 0.0, 1.0)) * (1.0 - reduced * 0.72);
  vec2 flow = vec2(
    (macro.x - 0.5) * driftSpeed + (detail.x - 0.5) * growthSpeed,
    (macro.y - 0.5) * driftSpeed * 0.65 - 0.00025
  );

  vec2 pointerDelta = (uv - u_pointer) * aspect;
  float pointerField = exp(-dot(pointerDelta, pointerDelta) * 46.0) * u_pointerStrength;
  flow += normalize(pointerDelta + vec2(0.0001)) * pointerField * 0.0055;

  vec2 feedbackUv = uv + (macro - 0.5) * mix(0.003, 0.009, turbidity) + flow * frameStep;
  vec3 previous = texture(u_prev, clamp(feedbackUv, vec2(0.001), vec2(0.999))).rgb;
  previous *= mix(0.9972, 0.9948, pollution);

  vec2 aspectUv = (uv - 0.5) * aspect;
  float wideVeil = fbm5(vec2(aspectUv.x * 0.72 + time * 0.006, aspectUv.y * 1.25 - time * 0.004) + macro);
  float ribbon = fbm5(vec2(aspectUv.x * 2.3 - aspectUv.y * 0.55 + time * 0.014, aspectUv.y * 4.8 + time * 0.003) + detail);
  float fibers = fbm5(vec2(aspectUv.x * 5.2 + ribbon * 1.2, aspectUv.y * 2.1 - time * 0.018) + detail * 1.5);
  float dabs = smoothstep(0.46, 0.76, fbm5(vec2(aspectUv.x * 7.8, aspectUv.y * 5.0) + macro * 2.4 + time * 0.004));

  vec3 stationPaint = vec3(0.0);
  float stationLight = 0.0;
  for (int i = 0; i < 64; i++) {
    if (i >= u_stationCount) break;
    vec4 encoded = texelFetch(u_stations, ivec2(i, 0), 0);
    if (encoded.z < 0.5) continue;

    vec2 stationPos = encoded.xy;
    float intensity = encoded.z;
    float change = encoded.w * 2.0 - 1.0;
    vec2 delta = (uv - stationPos) * aspect;
    delta += vec2(detail.y - 0.5, detail.x - 0.5) * 0.0035;
    float radius = mix(0.045, 0.145, pow(intensity, 1.25)) * mix(0.92, 1.34, pollution);
    float halo = exp(-dot(delta, delta) / max(radius * radius, 0.0008));
    float crown = exp(-dot(delta, delta) / max(radius * radius * 4.3, 0.001));

    vec3 tint = mix(base, warm, 0.25 + 0.48 * intensity);
    tint = mix(tint, pearl, max(0.0, -change) * 0.16);
    stationPaint += tint * (halo * 0.36 + crown * 0.095) * intensity;
    stationLight += halo * intensity;
  }

  float composition = fbm5(vec2(aspectUv.x * 0.72 + 4.2, aspectUv.y * 1.08 - 2.7) + macro * 1.35 + vec2(time * 0.003, -time * 0.002));
  float distribution = smoothstep(0.28, 0.77, composition + ribbon * 0.17);
  float sideLight = smoothstep(-0.18, 1.08, uv.x * 0.82 + uv.y * 0.18 + (macro.x - 0.5) * 0.42);
  float upperHaze = smoothstep(0.08, 0.92, uv.y + (detail.x - 0.5) * 0.34);

  vec3 coolWash = mix(vec3(0.13, 0.23, 0.26), base, 0.42);
  vec3 lightWash = mix(vec3(0.78, 0.84, 0.80), pearl, 0.34);
  lightWash = mix(lightWash, warm, 0.14 + pollution * 0.56);
  vec3 atmosphere = mix(coolWash, lightWash * 0.66, sideLight * 0.54 + upperHaze * 0.24 + distribution * 0.18);
  atmosphere *= mix(0.60, 1.26, distribution);

  float veilA = smoothstep(0.34, 0.75, wideVeil + ribbon * 0.18 + detail.x * 0.10);
  float veilB = smoothstep(0.43, 0.79, fibers + wideVeil * 0.22);
  atmosphere = mix(atmosphere, base * mix(0.40, 1.02, sideLight), veilA * 0.28);
  atmosphere += pearl * veilA * veilB * (0.075 + (1.0 - pollution) * 0.058);
  atmosphere += warm * ribbon * veilB * (0.035 + pollution * 0.080);
  atmosphere += base * fibers * (0.08 + pollution * 0.07);

  float strokeBands = smoothstep(
    0.43,
    0.73,
    fbm5(vec2((aspectUv.x + aspectUv.y * 0.11) * 7.2, aspectUv.y * 1.35) + macro * 0.92 + vec2(-time * 0.008, time * 0.004))
  );
  vec3 pigment = mix(warm, mix(base, pearl, 0.35), 0.36 + 0.32 * ribbon);
  vec3 accent = mix(vec3(0.43, 0.60, 0.59), warm, 0.36 + pollution * 0.34);
  atmosphere += pigment * strokeBands * (0.042 + u_spread * 0.055);
  atmosphere += accent * dabs * (0.035 + u_spread * 0.085);

  vec2 lightCenter = vec2(0.31 + sin(time * 0.009) * 0.055, 0.48 + cos(time * 0.012) * 0.085);
  vec2 lightDelta = (uv - lightCenter) * aspect;
  float offCenterGlow = exp(-dot(lightDelta, lightDelta) * 5.8);
  atmosphere += pearl * offCenterGlow * (0.042 + (1.0 - pollution) * 0.064);
  atmosphere += stationPaint;

  float luminousPath = smoothstep(0.58, 0.88, ribbon + wideVeil * 0.32);
  atmosphere += pearl * luminousPath * (0.025 + (1.0 - pollution) * 0.050);

  float injection = 0.0125 + pollution * 0.006 + clamp(abs(u_trend) / 90.0, 0.0, 1.0) * 0.007;
  injection += pointerField * 0.020;
  vec3 color = mix(previous, atmosphere, injection);

  float breathing = 0.5 + 0.5 * sin(time * 0.09 + wideVeil * 2.0);
  float densityVeil = smoothstep(0.26, 0.82, wideVeil + detail.x * 0.18);
  color = mix(color, base * 0.74, densityVeil * (0.0035 + u_density * 0.0030) * (0.65 + breathing * 0.35));

  float lowerMist = smoothstep(0.0, 0.76, uv.y) * (1.0 - smoothstep(0.44, 0.94, uv.y));
  color += pearl * lowerMist * 0.014 * (1.0 - pollution * 0.45);

  vec2 edge = uv * (1.0 - uv);
  float vignette = pow(clamp(edge.x * edge.y * 16.0, 0.0, 1.0), 0.24);
  color *= mix(0.86, 1.0, vignette);

  float sideShade = smoothstep(0.0, 0.10, uv.x) * smoothstep(0.0, 0.10, 1.0 - uv.x);
  float bottomShade = smoothstep(0.0, 0.10, uv.y);
  color *= mix(0.86, 1.0, sideShade) * mix(0.90, 1.0, bottomShade);

  float grain = hash12(gl_FragCoord.xy + fract(u_time) * 911.0) - 0.5;
  color += grain * (0.020 + pollution * 0.008);

  float redShift = texture(u_prev, clamp(feedbackUv + vec2(0.0007, 0.0), vec2(0.001), vec2(0.999))).r;
  float blueShift = texture(u_prev, clamp(feedbackUv - vec2(0.0007, 0.0), vec2(0.001), vec2(0.999))).b;
  color.r = mix(color.r, redShift, 0.025);
  color.b = mix(color.b, blueShift, 0.025);

  outColor = vec4(max(color, vec3(0.0)), 1.0);
}
`;
