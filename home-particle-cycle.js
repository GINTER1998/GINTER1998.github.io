const impactTime = 4.12;
const cycleEnd = 6.70;

function smooth(from, to, value) {
  const p = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return p * p * (3 - 2 * p);
}

export function createParticleCycle() {
  let age = -1;
  const shape = new Float32Array(3);
  const thermal = new Float32Array([1, .09, .026, 0]);
  const light = new Float32Array(3);

  function reset() {
    age = -1;
    shape.fill(0);
    thermal[3] = 0;
    light.fill(0);
  }

  return {
    shape,
    thermal,
    light,
    get acceptsSweep() { return age < .48; },
    start() {
      if (age < 0) age = 0;
    },
    advance(step) {
      if (age < 0) return;
      age += step;
      if (age >= cycleEnd + .28) {
        reset();
        return;
      }

      shape[0] = smooth(.02, .43, age) * (1 - smooth(.49, 1.36, age));
      shape[1] = smooth(.46, 1.45, age) * (1 - smooth(4.91, cycleEnd, age));
      const sinceImpact = Math.max(0, age - impactTime);
      shape[2] = (1 - Math.exp(-sinceImpact * 5.3)) * (1 - smooth(4.83, cycleEnd, age));

      const yellow = smooth(1.77, 2.85, age);
      const white = smooth(2.94, 3.92, age);
      thermal[1] = (.09 + .68 * yellow) * (1 - white) + .982 * white;
      thermal[2] = (.026 + .086 * yellow) * (1 - white) + .944 * white;
      thermal[3] = smooth(.96, 1.56, age) * (1 - smooth(4.33, 5.55, age));

      const shock = Math.min(1, sinceImpact / 1.00);
      const flash = smooth(0, .055, sinceImpact) * (1 - smooth(.055, .38, sinceImpact));
      light[0] = thermal[3] * shape[1] * (.26 + .17 * yellow + .15 * white) * (1 - smooth(4.14, 4.53, age)) + flash * .43;
      light[1] = .83 * shock + .17 * Math.sqrt(shock);
      light[2] = smooth(0, .075, shock) * (1 - smooth(.18, 1, shock)) * .82;
    },
    reset,
  };
}

const lightVertex = `
attribute vec2 a_corner;
uniform vec2 u_view;
uniform vec2 u_origin;
uniform float u_extent;
varying vec2 v_offset;

void main() {
  v_offset = a_corner * u_extent;
  gl_Position = vec4((v_offset + u_origin) * 2.0 / u_view, 0.0, 1.0);
}`;

const lightFragment = `
precision mediump float;
uniform vec4 u_bloom;
uniform vec3 u_tint;
varying vec2 v_offset;

void main() {
  float distanceToCore = length(v_offset);
  float center = max(0.0, 1.0 - distanceToCore / u_bloom.x);
  float glow = center * center * center * u_bloom.y;
  float band = distanceToCore - u_bloom.z;
  float thickness = 2.0 + u_bloom.z * .012;
  float crest = 1.0 - smoothstep(0.0, thickness, abs(band));
  float air = 1.0 - smoothstep(1.5, thickness * 4.1, abs(band + thickness * .69));
  float echo = 1.0 - smoothstep(0.0, thickness * .70, abs(band + thickness * 3.5));
  float pressure = u_bloom.w * (.59 * crest + .23 * air + .18 * echo);
  vec3 glowColor = u_tint * vec3(1.0, .70, .52);
  vec3 waveColor = mix(vec3(.35, .55, .81), vec3(.96, .93, .83), crest);
  gl_FragColor = vec4(mix(glowColor, waveColor, pressure / max(.001, glow + pressure)), glow + pressure);
}`;

export function createParticleLight(gl, linkProgram) {
  const corner = 3;
  const program = linkProgram(lightVertex, lightFragment, { a_corner: corner });
  const quad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const view = gl.getUniformLocation(program, 'u_view');
  const origin = gl.getUniformLocation(program, 'u_origin');
  const extent = gl.getUniformLocation(program, 'u_extent');
  const bloom = gl.getUniformLocation(program, 'u_bloom');
  const tint = gl.getUniformLocation(program, 'u_tint');

  return function drawLight(width, height, centerY, light, thermal) {
    const [glow, front, pressure] = light;
    if (glow < .002 && pressure < .002) return false;
    const haloRadius = Math.min(180, width * .36);
    const waveRadius = front * Math.hypot(width * .54, height * .55);
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.enableVertexAttribArray(corner);
    gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
    gl.uniform2f(view, width, height);
    gl.uniform2f(origin, 0, centerY);
    gl.uniform1f(extent, Math.max(haloRadius, waveRadius + 34));
    gl.uniform4f(bloom, haloRadius, glow, waveRadius, pressure);
    gl.uniform3f(tint, thermal[0], thermal[1], thermal[2]);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.disableVertexAttribArray(corner);
    return true;
  };
}
