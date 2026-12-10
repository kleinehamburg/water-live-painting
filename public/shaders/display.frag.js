export const displayFragmentShader = `#version 300 es
precision highp float;
uniform sampler2D u_image;
uniform float u_pollution;
in vec2 v_uv;
out vec4 outColor;

void main() {
  vec3 color = texture(u_image, v_uv).rgb;
  float luminance = dot(color, vec3(0.2126, 0.7152, 0.0722));
  color = mix(vec3(luminance), color, 1.38);
  vec3 coolGrade = vec3(0.84, 0.99, 1.12);
  vec3 warmGrade = vec3(1.10, 1.0, 0.82);
  color *= mix(coolGrade, warmGrade, smoothstep(0.06, 0.72, u_pollution));
  color *= 1.05;
  color = vec3(1.0) - exp(-max(color, vec3(0.0)) * 1.12);
  color = pow(color, vec3(1.025));
  outColor = vec4(color, 1.0);
}
`;
