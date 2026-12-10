export const waterDisplayFragmentShader = `#version 300 es
precision highp float;
uniform sampler2D u_image;
uniform float u_pressure;
in vec2 v_uv;
out vec4 outColor;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  vec3 color = texture(u_image, v_uv).rgb;
  float luminance = dot(color, vec3(0.2126, 0.7152, 0.0722));
  color = mix(vec3(luminance), color, 1.22);
  color = clamp((color - 0.38) * 1.18 + 0.38, 0.0, 1.0);
  color *= 1.035;
  color *= mix(vec3(0.975, 1.0, 1.015), vec3(1.025, 1.0, 0.965), smoothstep(0.08, 0.92, u_pressure));

  float grain = hash12(gl_FragCoord.xy + fract(u_pressure * 17.0) * 293.0) - 0.5;
  color += grain * 0.009;
  outColor = vec4(clamp(color, 0.0, 1.0), 1.0);
}
`;
