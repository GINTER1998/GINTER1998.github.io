import { createParticleCycle, createParticleLight } from './home-particle-cycle.js?v=particle-burst';

const vertexSource = `
attribute vec2 a_position;
attribute vec4 a_grain;
attribute vec2 a_scatter;
uniform vec2 u_size;
uniform float u_time;
uniform float u_dpr;
uniform float u_center;
uniform float u_thickness;
uniform vec3 u_cycleShape;
varying vec2 v_light;

void main() {
  float seed = a_grain.x;
  float depth = a_grain.y;
  float loose = a_grain.w;
  float scale = min(1.0, .60 + u_size.x / 2000.0);
  float time = u_time * 1.48;
  float phase = seed * 23.9 + a_position.x * .009 + a_position.y * .023;
  vec2 wander = sin(time * vec2(.78 + seed * 1.60, .91 + abs(depth) * 1.20) + phase * vec2(1.0, 1.71));
  wander += .42 * cos(time * vec2(.52 + abs(depth), .38 + seed * .73) + phase * vec2(1.87, .59));
  vec2 p = a_position + wander * (3.6 * scale + loose * 7.0) * scale;

  // Project the depth of the floating letterforms at a slight angle.
  float z = depth * u_thickness + wander.y * (2.2 + loose * 2.0);
  vec2 angle = vec2(-.82 + .09 * sin(time * .61), .66 + .08 * cos(time * .49));
  p = p * (1.0 + z * .00053) + z * angle;
  p.y += sin(time * .75 + a_position.x * .003) * 3.4 * scale;
  p += a_scatter;
  if (u_cycleShape.x + u_cycleShape.y + u_cycleShape.z > 0.0) {
    float direction = fract(seed * 43.39 + a_position.x * .0121 + a_position.y * .0191) * 6.283185;
    float energy = fract(seed * 96.41 + abs(a_position.x) * .007 + abs(a_position.y) * .0103);
    vec2 launch = vec2(cos(direction), sin(direction));
    p += launch * (19.0 + 105.0 * energy) * u_cycleShape.x * scale;

    float orbit = direction + (time * (.21 + energy * .8)) * (1.0 - u_cycleShape.z);
    float radius = min(60.0, u_size.x * .115) * sqrt(energy);
    radius *= .85 + .14 * sin(phase + time * 1.37);
    vec2 nucleus = vec2(cos(orbit), sin(orbit) * .87) * radius + wander * 2.4;
    float gather = smoothstep(.08, .86 + seed * .14, u_cycleShape.y);
    p = mix(p, nucleus, gather);

    float burstRange = min(u_size.x * .51, u_size.y * .59);
    vec2 flight = launch * vec2(1.0, .87) * burstRange * (.17 + 1.04 * energy);
    p += flight * u_cycleShape.z;
  }
  p.y += (0.5 - u_center) * u_size.y;
  gl_Position = vec4(p * 2.0 / u_size, 0.0, 1.0);
  float front = smoothstep(-.85, .84, depth);
  float shimmer = .89 + .11 * sin(time * (1.35 + seed) + phase);
  float opacity = mix(.24, .84, front) * mix(.74, 1.0, seed) * shimmer * mix(1.0, .31, loose);
  gl_PointSize = a_grain.z * u_dpr * (1.0 + depth * .045) * mix(1.0, .84, u_cycleShape.y);
  opacity *= mix(1.0, .52 + u_cycleShape.z * .38, u_cycleShape.y);
  v_light = vec2(opacity, front);
}`;

const fragmentSource = `
precision mediump float;
uniform vec4 u_thermal;
varying vec2 v_light;

void main() {
  vec2 point = gl_PointCoord * 2.0 - 1.0;
  float radius = dot(point, point);
  float edge = 1.0 - smoothstep(.56, 1.0, radius);
  float highlight = max(0.0, .92 - radius - point.x * .34 - point.y * .27);
  vec3 color = mix(vec3(.32, .54, .80), vec3(.88, .94, 1.0), v_light.y);
  vec3 hot = mix(u_thermal.rgb * .69, u_thermal.rgb, v_light.y);
  color = mix(color * (.69 + .30 * highlight), hot * (.77 + .23 * highlight), u_thermal.w);
  gl_FragColor = vec4(color, edge * v_light.x);
}`;

function makeGrains(width, height, headingStyle, words, stacked) {
  const lines = stacked ? words : [words.join(' ')];
  const mask = document.createElement('canvas');
  const paint = mask.getContext('2d', { willReadFrequently: true });
  const font = size => `${headingStyle.fontWeight} ${size}px ${headingStyle.fontFamily}`;
  paint.font = font(100);
  const longest = Math.max(...lines.map(line => paint.measureText(line).width));
  const size = Math.min(parseFloat(headingStyle.fontSize), width * .82 * 100 / longest);
  const lineHeight = size * .92;
  const maskWidth = Math.ceil(longest * size / 100) + 12;
  const maskHeight = Math.ceil(size * 1.04 + (lines.length - 1) * lineHeight) + 12;
  mask.width = maskWidth;
  mask.height = maskHeight;
  paint.font = font(size);
  paint.fillStyle = '#fff';
  lines.forEach((line, index) => {
    const shape = paint.measureText(line);
    const x = (maskWidth - shape.actualBoundingBoxRight + shape.actualBoundingBoxLeft) / 2;
    const y = (maskHeight + shape.actualBoundingBoxAscent - shape.actualBoundingBoxDescent) / 2;
    paint.fillText(line, x, y + (index - (lines.length - 1) / 2) * lineHeight);
  });
  const pixels = paint.getImageData(0, 0, maskWidth, maskHeight).data;
  const surface = [];
  const volume = [];
  const air = [];
  const step = stacked ? 2.95 : 3.9;
  let seed = 871294;
  function random() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  function grain(layer, x, y, depth, looseness) {
    layer.push(x, y, random(), depth, 3.48 + random() * .92, looseness);
  }
  for (let row = 1; row < maskHeight - 1; row += step) {
    for (let col = 1; col < maskWidth - 1; col += step) {
      const x = col + (random() - .5) * step * .85;
      const y = row + (random() - .5) * step * .85;
      if (pixels[(Math.floor(y) * maskWidth + Math.floor(x)) * 4 + 3] > 156) {
        const gx = x - maskWidth / 2;
        const gy = maskHeight / 2 - y;
        grain(surface, gx, gy, .30 + random() * .70, 0);
        if (random() < .74) {
          grain(volume, gx + (random() - .5) * step, gy + (random() - .5) * step, -1 + random() * 1.28, .07);
        }
      }
    }
  }

  const coreCount = surface.length / 6;
  for (let i = 0; i < coreCount * .17; i++) {
    const source = Math.floor(random() * coreCount) * 6;
    const angle = random() * Math.PI * 2;
    const spread = Math.pow(random(), 1.55) * size * .50;
    grain(air, surface[source] + Math.cos(angle) * spread, surface[source + 1] + Math.sin(angle) * spread, random() * 2 - 1, .65 + random() * .35);
  }
  for (let i = 0; i < (stacked ? 70 : 135); i++) {
    const x = (random() - .5) * width * .95;
    const y = (random() - .5) * (random() * .74 + .26) * height * .65;
    grain(air, x, y, random() * 2 - 1, 1);
  }
  return { data: new Float32Array(air.concat(volume, surface)), thickness: Math.min(21, size * .135) };
}

function createScatter(grains, width, depth, centerLift) {
  const anchors = new Float32Array(grains.length / 3);
  const offsets = new Float32Array(anchors.length);
  const velocities = new Float32Array(anchors.length);
  const directions = new Float32Array(anchors.length);
  const radius = Math.min(108, width * .21);
  const radiusSquared = radius * radius;
  const speedLimit = Math.min(735, width * 1.64);
  let active = false;

  for (let i = 0, j = 0; i < grains.length; i += 6, j += 2) {
    const z = grains[i + 3] * depth;
    const perspective = 1 + z * .00053;
    anchors[j] = grains[i] * perspective - z * .82;
    anchors[j + 1] = grains[i + 1] * perspective + z * .66 + centerLift;
    const direction = grains[i + 2] * Math.PI * 2;
    directions[j] = Math.cos(direction);
    directions[j + 1] = Math.sin(direction);
  }

  function strike(segment, elapsed) {
    const [x, y, toX, toY] = segment;
    const dx = toX - x;
    const dy = toY - y;
    const travel = Math.hypot(dx, dy);
    if (travel < .8) return false;
    const ux = dx / travel;
    const uy = dy / travel;
    const speed = Math.min(1100, travel / Math.max(.012, elapsed));
    const impulse = (1 - Math.exp(-travel * 4.2 / radius)) * (180 + speed * .47);

    let coreHits = 0;
    // Give impacted grains their own momentum along and away from the cursor's path.
    for (let i = 0, j = 0; j < anchors.length; i += 6, j += 2) {
      const px = anchors[j] + offsets[j] - x;
      const py = anchors[j + 1] + offsets[j + 1] - y;
      const along = Math.max(0, Math.min(travel, px * ux + py * uy));
      const rx = px - ux * along;
      const ry = py - uy * along;
      const distanceSquared = rx * rx + ry * ry;
      if (distanceSquared >= radiusSquared) continue;
      const seed = grains[i + 2];
      const distance = Math.sqrt(distanceSquared);
      const nx = distance > .6 ? rx / distance : (seed < .5 ? uy : -uy);
      const ny = distance > .6 ? ry / distance : (seed < .5 ? -ux : ux);
      const sprayX = ux * directions[j] - uy * directions[j + 1];
      const sprayY = uy * directions[j] + ux * directions[j + 1];
      const falloff = 1 - distanceSquared / radiusSquared;
      const kick = impulse * falloff * falloff * (.44 + seed * .96);
      if (grains[i + 5] < .1 && distanceSquared < radiusSquared * .52 && kick > 13) coreHits++;
      const vx = velocities[j] + (nx * .47 + sprayX * .82 + ux * .24) * kick;
      const vy = velocities[j + 1] + (ny * .47 + sprayY * .82 + uy * .24) * kick;
      const grainLimit = speedLimit * (.43 + seed * .65);
      const limit = Math.min(1, grainLimit / Math.max(1, Math.hypot(vx, vy)));
      velocities[j] = vx * limit;
      velocities[j + 1] = vy * limit;
      active = true;
    }
    return coreHits > 16;
  }

  return {
    offsets,
    strike,
    update(step) {
      if (!active || step <= 0) return false;
      active = false;
      const damping = Math.exp(-step * 4.5);
      for (let i = 0, j = 0; j < offsets.length; i += 6, j += 2) {
        const spring = 9 + grains[i + 2] * 6;
        const vx = (velocities[j] - offsets[j] * spring * step) * damping;
        const vy = (velocities[j + 1] - offsets[j + 1] * spring * step) * damping;
        const x = offsets[j] + vx * step;
        const y = offsets[j + 1] + vy * step;
        const awake = Math.abs(x) + Math.abs(y) > .06 || Math.abs(vx) + Math.abs(vy) > .20;
        offsets[j] = awake ? x : 0;
        offsets[j + 1] = awake ? y : 0;
        velocities[j] = awake ? vx : 0;
        velocities[j + 1] = awake ? vy : 0;
        active ||= awake;
      }
      return true;
    },
    reset() {
      offsets.fill(0);
      velocities.fill(0);
      active = false;
    },
  };
}

export function createParticles(canvas, heading) {
  const gl = canvas.getContext('webgl', { alpha: true, antialias: false, depth: false, stencil: false });
  if (!gl) return null;

  function shader(type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
    return shader;
  }
  function linkProgram(vertexSource, fragmentSource, attributes) {
    const program = gl.createProgram();
    const vertex = shader(gl.VERTEX_SHADER, vertexSource);
    const fragment = shader(gl.FRAGMENT_SHADER, fragmentSource);
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    for (const [name, index] of Object.entries(attributes)) gl.bindAttribLocation(program, index, name);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    return program;
  }

  const program = linkProgram(vertexSource, fragmentSource, { a_position: 0, a_grain: 1, a_scatter: 2 });
  const drawLight = createParticleLight(gl, linkProgram);
  const cycle = createParticleCycle();
  gl.useProgram(program);

  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  const position = gl.getAttribLocation(program, 'a_position');
  const grain = gl.getAttribLocation(program, 'a_grain');
  gl.enableVertexAttribArray(position);
  gl.enableVertexAttribArray(grain);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 24, 0);
  gl.vertexAttribPointer(grain, 4, gl.FLOAT, false, 24, 8);
  const scatterBuffer = gl.createBuffer();
  const scatterPosition = gl.getAttribLocation(program, 'a_scatter');
  gl.bindBuffer(gl.ARRAY_BUFFER, scatterBuffer);
  gl.enableVertexAttribArray(scatterPosition);
  gl.vertexAttribPointer(scatterPosition, 2, gl.FLOAT, false, 0, 0);

  const size = gl.getUniformLocation(program, 'u_size');
  const dpr = gl.getUniformLocation(program, 'u_dpr');
  const center = gl.getUniformLocation(program, 'u_center');
  const thickness = gl.getUniformLocation(program, 'u_thickness');
  const time = gl.getUniformLocation(program, 'u_time');
  const shape = gl.getUniformLocation(program, 'u_cycleShape');
  const thermal = gl.getUniformLocation(program, 'u_thermal');
  const words = Array.from(heading.children, word => word.textContent);
  let count = 0;
  let scatter;
  let viewWidth;
  let viewHeight;
  let centerLift;
  gl.clearColor(0, 0, 0, 0);
  gl.enable(gl.BLEND);
  gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  return {
    resize(width, height) {
      viewWidth = width;
      viewHeight = height;
      const ratio = Math.min(devicePixelRatio, 2, Math.sqrt(2700000 / (width * height)));
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(size, width, height);
      gl.uniform1f(dpr, ratio);
      const style = getComputedStyle(heading);
      const centerRatio = parseFloat(style.getPropertyValue('--wordmark-center')) / 100;
      centerLift = (.5 - centerRatio) * height;
      gl.uniform1f(center, centerRatio);
      const stacked = getComputedStyle(heading.firstElementChild).display === 'block';
      const { data, thickness: depth } = makeGrains(width, height, style, words, stacked);
      gl.uniform1f(thickness, depth);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      scatter = createScatter(data, width, depth, centerLift);
      gl.bindBuffer(gl.ARRAY_BUFFER, scatterBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, scatter.offsets, gl.DYNAMIC_DRAW);
      count = data.length / 6;
    },
    advance(step, segment, elapsed) {
      if (segment && cycle.acceptsSweep && scatter?.strike(segment, elapsed)) cycle.start();
      cycle.advance(step);
      if (!scatter?.update(step)) return;
      gl.bindBuffer(gl.ARRAY_BUFFER, scatterBuffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, scatter.offsets);
    },
    resetMotion() {
      cycle.reset();
      if (!scatter) return;
      scatter.reset();
      gl.bindBuffer(gl.ARRAY_BUFFER, scatterBuffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, scatter.offsets);
    },
    draw(seconds) {
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (drawLight(viewWidth, viewHeight, centerLift, cycle.light, cycle.thermal)) gl.useProgram(program);
      gl.uniform1f(time, seconds);
      gl.uniform3fv(shape, cycle.shape);
      gl.uniform4fv(thermal, cycle.thermal);
      gl.drawArrays(gl.POINTS, 0, count);
    },
  };
}
