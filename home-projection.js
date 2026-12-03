export const wakeCount = 6;

const vertexSource = `#version 300 es
void main() {
  vec2 position = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(position * 2.0 - 1.0, 0.0, 1.0);
}`;

const fragmentSource = `#version 300 es
precision highp float;
precision highp sampler3D;

uniform vec2 resolution;
uniform float aspect;
uniform float time;
uniform sampler3D noiseField;
uniform vec4 vortices[${wakeCount * 2}];
out vec4 outputColor;

vec2 curlSmoke(vec2 p) {
  for (int i = 0; i < ${wakeCount * 2}; i++) {
    vec4 vortex = vortices[i];
    if (abs(vortex.w) < 0.001) continue;
    vec2 offset = p - vortex.xy;
    float distanceSquared = dot(offset, offset) / (vortex.z * vortex.z);
    if (distanceSquared >= 1.0) continue;
    float falloff = 1.0 - smoothstep(0.0, 1.0, distanceSquared);
    float angle = -vortex.w * falloff * falloff;
    float c = cos(angle);
    float s = sin(angle);
    p = vortex.xy + mat2(c, s, -s, c) * offset;
  }
  return p;
}

float noise(vec3 p) {
  vec3 fraction = fract(p);
  vec3 eased = fraction * fraction * (3.0 - 2.0 * fraction);
  return texture(noiseField, (floor(p) + eased + 0.5) / 64.0).r;
}

float smoke(vec3 p) {
  // Carry a slowly moving, domain-warped density field through the light.
  vec3 q = vec3(p.x - p.y * 0.29, p.y + p.x * 0.34, p.z) * vec3(8.4, 10.6, 4.3);
  q += vec3(time * 0.28, -time * 0.43, time * 0.08);
  vec3 flow = vec3(
    noise(q * 0.37 + vec3(12.4, 9.1, 4.7)),
    noise(q * 0.43 + vec3(1.3, 19.8, 4.2)),
    noise(q * 0.38 + vec3(9.9, 4.6, 23.7))
  );
  q += (flow - 0.5) * vec3(5.4, 5.2, 3.0);
  float grain = noise(q * 2.8 + 5.3);
  float body = 0.69 * noise(q * 0.69) + 0.22 * noise(q * 1.53 + 4.2) + 0.09 * grain;
  vec3 layer = q * vec3(1.28, 1.4, 0.47);
  float detail = noise(layer * vec3(2.3, 2.55, 0.63) + 2.7);
  float foldedSheet = noise(layer + vec3(8.1, 3.5, 12.4)) + (detail - 0.5) * 0.10;
  float wisps = 1.0 - smoothstep(0.008, 0.105, abs(foldedSheet - 0.53));
  float strands = 1.0 - smoothstep(0.008, 0.14, abs(detail - 0.53));
  float cloud = smoothstep(0.36, 0.68, body);
  return cloud * (0.15 + 1.56 * wisps * wisps * (0.44 + 0.56 * grain)
    + 0.33 * strands * smoothstep(0.03, 0.58, wisps));
}

void main() {
  vec2 uv = gl_FragCoord.xy / resolution;
  vec2 p = (uv - 0.5) * vec2(aspect, 1.0);
  vec3 origin = vec3(aspect * 0.5 + 0.012, 0.205, -0.07);
  float away = (origin.x - p.x) / aspect;
  float centerY = origin.y - away * 0.192;
  float width = 0.018 + 0.183 * away;
  float depth = 0.014 + 0.195 * away;
  float vertical = (p.y - centerY) / width;

  vec3 black = vec3(0.006, 0.009, 0.013);
  float room = exp(-dot(p - vec2(aspect * 0.18, 0.08), p - vec2(aspect * 0.18, 0.08)) * 5.0);
  vec3 color = black + room * vec3(0.005, 0.008, 0.015);
  if (abs(vertical) < 1.38) {
    vec2 curled = curlSmoke(p);
    float start = origin.z - depth * 1.08;
    float stepSize = depth * 2.16 / 30.0;
    float total = 0.0;
    float transmission = 1.0;
    float spread = exp(-away * 0.8) * (1.0 - 0.40 * smoothstep(0.73, 1.15, away));
    for (int i = 0; i < 30; i++) {
      float z = start + (float(i) + 0.5) * stepSize;
      float depthPosition = (z - origin.z) / depth;
      float radial = length(vec2(vertical, depthPosition));
      if (radial > 1.3) continue;
      float light = 1.0 - smoothstep(0.62, 1.12, radial);
      vec2 smokePosition = mix(curled, p, 0.24 * abs(depthPosition));
      float fog = smoke(vec3(smokePosition, z));
      float scatter = fog * stepSize * light * spread;
      total += scatter * transmission;
      transmission *= 1.0 - scatter * 1.12;
    }
    float air = 0.045 * exp(-abs(vertical) * abs(vertical) * 2.4 - away * 1.55);
    float brightness = 1.0 - exp(-19.0 * total) + air;
    vec3 scattering = mix(vec3(0.30, 0.58, 0.85), vec3(0.72, 0.91, 0.99), smoothstep(0.12, 0.66, brightness));
    color += brightness * scattering;
  }
  // Spill from the edge of the frame, where the projector lens would be.
  vec2 spill = (p - origin.xy) * vec2(12.0, 23.0);
  color += exp(-dot(spill, spill)) * vec3(0.055, 0.095, 0.15);
  vec2 rim = (p - origin.xy) * vec2(56.0, 49.0);
  color += exp(-dot(rim, rim)) * vec3(0.22, 0.46, 0.74);
  color += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
  outputColor = vec4(color, 1.0);
}`;

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const details = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(details);
  }
  return shader;
}

export function createProjection(canvas) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false });
  if (!gl) return null;

  const program = gl.createProgram();
  const vertex = compile(gl, gl.VERTEX_SHADER, vertexSource);
  const fragment = compile(gl, gl.FRAGMENT_SHADER, fragmentSource);
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));

  // A small repeatable volume, sampled with hardware trilinear filtering.
  const noiseSize = 64;
  const values = new Uint8Array(noiseSize ** 3);
  let seed = 5939;
  for (let i = 0; i < values.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    values[i] = seed >>> 24;
  }
  const volume = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_3D, volume);
  gl.texImage3D(gl.TEXTURE_3D, 0, gl.R8, noiseSize, noiseSize, noiseSize, 0, gl.RED, gl.UNSIGNED_BYTE, values);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_R, gl.REPEAT);
  gl.useProgram(program);
  gl.uniform1i(gl.getUniformLocation(program, 'noiseField'), 0);
  const resolutionUniform = gl.getUniformLocation(program, 'resolution');
  const aspectUniform = gl.getUniformLocation(program, 'aspect');
  const timeUniform = gl.getUniformLocation(program, 'time');
  const vortexUniform = gl.getUniformLocation(program, 'vortices[0]');
  gl.bindVertexArray(gl.createVertexArray());

  return {
    resize(width, height) {
      const scale = Math.min(devicePixelRatio || 1, 0.95, 980 / width, Math.sqrt(450000 / (width * height)));
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(resolutionUniform, canvas.width, canvas.height);
      gl.uniform1f(aspectUniform, width / height);
    },
    draw(time, vortices) {
      gl.uniform1f(timeUniform, time);
      gl.uniform4fv(vortexUniform, vortices);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
  };
}
