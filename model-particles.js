const particleCount = 5200;
const floatsPerParticle = 10;
const launchMultiplier = 3;
const glowStride = 113;

function interiorCells({ distances, size, tiles: [columns, rows] }, shape) {
  const width = size * columns;
  const slice = width * size * rows;
  const start = shape % columns * size + Math.floor(shape / columns) * size * width;
  const cells = [];
  for (let z = 1; z < size - 1; z++) {
    for (let y = 1; y < size - 1; y++) {
      const row = start + z * slice + y * width;
      for (let x = 1; x < size - 1; x++) {
        // This margin keeps a point jittered within the voxel inside the mesh.
        if (distances[row + x] < 99) cells.push((z * size + y) * size + x);
      }
    }
  }
  return { cells, width, slice, start };
}

function sampleMesh({ vertices, indices, field }, range, shape) {
  const start = range?.start ?? 0;
  const weights = new Float64Array((range?.count ?? indices.length) / 3);
  let area = 0;
  for (let i = 0; i < weights.length; i++) {
    const triangle = start + i * 3;
    const a = indices[triangle] * 6, b = indices[triangle + 1] * 6, c = indices[triangle + 2] * 6;
    const x = vertices[b] - vertices[a], y = vertices[b + 1] - vertices[a + 1], z = vertices[b + 2] - vertices[a + 2];
    const u = vertices[c] - vertices[a], v = vertices[c + 1] - vertices[a + 1], w = vertices[c + 2] - vertices[a + 2];
    area += Math.hypot(y * w - z * v, z * u - x * w, x * v - y * u);
    weights[i] = area;
  }

  let seed = 46617 + start;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const volume = field && interiorCells(field, shape);
  if (field && !volume.cells.length) throw new Error('The letter has no interior in the distance field.');
  const count = range ? Math.round(Math.min(5100, Math.max(2200, area * 107))) : particleCount;
  const samples = new Float32Array(count * floatsPerParticle);
  for (let offset = 0; offset < samples.length; offset += floatsPerParticle) {
    samples[offset + 6] = random();
    samples[offset + 7] = random();
    samples[offset + 8] = random();
    if (volume && random() < .67) {
      const { size, distances } = field;
      const cell = volume.cells[Math.floor(random() * volume.cells.length)];
      const x = cell % size;
      const y = Math.floor(cell / size) % size;
      const z = Math.floor(cell / (size * size));
      samples[offset] = (x + .12 + random() * .76) * 3.3 / size - 1.65;
      samples[offset + 1] = (y + .12 + random() * .76) * 3.3 / size - 1.65;
      samples[offset + 2] = (z + .12 + random() * .76) * 3.3 / size - 1.65;
      const atlas = volume.start + z * volume.slice + y * volume.width + x;
      const nx = distances[atlas + 1] - distances[atlas - 1];
      const ny = distances[atlas + volume.width] - distances[atlas - volume.width];
      const nz = distances[atlas + volume.slice] - distances[atlas - volume.slice];
      const length = Math.hypot(nx, ny, nz);
      samples[offset + 3] = nx / (length || 1);
      samples[offset + 4] = ny / (length || 1);
      samples[offset + 5] = length ? nz / length : 1;
      samples[offset + 9] = 1;
      continue;
    }
    const target = random() * area;
    let first = 0;
    let last = weights.length - 1;
    while (first < last) {
      const middle = (first + last) >>> 1;
      if (weights[middle] < target) first = middle + 1;
      else last = middle;
    }
    const triangle = start + first * 3;
    const a = indices[triangle] * 6, b = indices[triangle + 1] * 6, c = indices[triangle + 2] * 6;
    const radius = Math.sqrt(random());
    const weightB = radius * random();
    for (let axis = 0; axis < 6; axis++) {
      samples[offset + axis] = vertices[a + axis] * (1 - radius) + vertices[b + axis] * weightB
        + vertices[c + axis] * (radius - weightB);
    }
  }
  return samples;
}

const vertex = capacity => `#version 300 es
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in vec3 grain;
layout(location=3) in float interior;
uniform mat4 u_view;
uniform mat4 u_models[${capacity}];
uniform vec4 u_impact[${capacity}];
uniform vec4 u_clusters[${capacity}];
uniform int u_material[${capacity}];
uniform int u_firstModel;
uniform vec3 u_lightDirection;
uniform vec3 u_eye;
uniform float u_light;
uniform float u_time;
uniform float u_pixelScale;
uniform float u_particleScale;
uniform bool u_glowPass;
out vec3 v_tone;
out float v_opacity;
out float v_roughness;
out vec2 v_orientation;
out float v_emission;
out vec3 v_glowColor;

vec3 clusterPoint(float key, vec3 outward, float t) {
  float group = floor(grain.z * 3.0);
  float angle = key * 6.283185 + group * 2.39996;
  float spread = .34 + .43 * fract(key * 4.89 + group * .619);
  vec3 center = vec3(cos(angle), sin(angle) * .70, sin(angle * 1.7 + key) * .68) * spread;
  float radius = .39 + fract(key * 12.51 + group * .73) * .31;
  float depth = pow(fract(14.37 * grain.x + 17.19 * grain.z), .3333);
  vec3 shape = center + outward * vec3(1.0, .76 + group * .12, .84) * radius * depth;
  shape += vec3(cos(angle + t * .31), sin(angle - t * .27), sin(angle + t * .23)) * .06;
  return shape;
}

void main() {
  int block = u_firstModel + gl_InstanceID;
  mat4 model = u_models[block];
  vec4 impact = u_impact[block];
  vec4 clusters = u_clusters[block];
  float seed = fract(grain.x + float(block) * .61803399);
  float drift = u_time * (.76 + grain.y * 1.14);
  float layer = interior;
  float angle = 6.283185 * seed;
  float z = grain.y * 2.0 - 1.0;
  vec3 outward = vec3(cos(angle) * sqrt(1.0 - z * z), sin(angle) * sqrt(1.0 - z * z), z);
  float loose = smoothstep(.85, .995, grain.x);
  float current = .48 + .44 * sin(drift * .53 + angle * 2.7);
  vec3 p = position;
  if (clusters.x > 0.0) {
    vec3 clump = mix(clusterPoint(clusters.y, outward, drift), clusterPoint(clusters.z, outward, drift), clusters.w);
    p = mix(p, clump, clusters.x);
  }
  p += vec3(sin(drift + angle), cos(drift * 1.18 + angle * 1.62), sin(drift * .83 - angle * 2.1))
    * (.016 + layer * .025);
  p += (normal * .68 + outward * .50) * loose * (.13 + current * .66);
  // The initial kick has full velocity. Limit travel after grains have left the letter.
  vec3 delta = p - impact.xyz;
  float localWeight = 1.0 - smoothstep(.1, 1.95, length(delta));
  vec3 spray = normalize(outward + delta * .47);
  float energy = impact.w / (1.0 + .32 * max(0.0, impact.w - 1.40));
  float throwDistance = energy * (.29 + localWeight * 1.13) * (.30 + grain.y * grain.y * 1.14);
  p += spray * throwDistance;
  p.y += impact.w * sin(drift + angle * 4.5) * .11 * localWeight;

  vec4 world = model * vec4(p, 1.0);
  gl_Position = u_view * world;
  vec3 n = normalize(mat3(model) * mix(normal, outward, min(.88, layer * .38 + energy * .6 + clusters.x * .43)));
  vec3 toEye = normalize(u_eye - world.xyz);
  float back = max(0.0, dot(n, u_lightDirection));
  float face = clamp(abs(dot(n, toEye)), 0.0, 1.0);
  float rim = pow(1.0 - face, 1.75);
  float fleck = pow(grain.y, 9.0);
  float noise = .65 + grain.z * .35;
  int material = u_material[block];
  vec3 tone;
  if (material == 0) {
    tone = vec3(.79, .77, .73) * (.40 + back * .22 + rim * .39 + fleck * .28);
  } else if (material == 1) {
    float light = min(1.0, .23 + back * .27 + rim * .54 + fleck * .26);
    tone = mix(vec3(.13, .28, .30), vec3(.62, .87, .87), light);
  } else {
    float light = min(1.0, .24 + back * .28 + rim * .49 + fleck * .31);
    tone = mix(vec3(.19, .24, .27), vec3(.85, .91, .94), light);
  }
  float glint = .90 + .10 * sin(drift * 1.16 + angle * 3.4);
  v_tone = tone * noise * glint * pow(u_light, .60);
  v_opacity = (.87 - layer * .21) * (material == 2 ? .82 + rim * .15 : 1.0);
  v_roughness = grain.x;
  float spin = angle + drift * (.12 + loose * .22) + impact.w * grain.y * 2.1;
  v_orientation = vec2(cos(spin), sin(spin));
  v_emission = 0.0;
  v_glowColor = vec3(.88, .95, 1.0);
  if (gl_VertexID % ${glowStride} == 0 && clusters.x > .20) {
    float pulse = .58 + .42 * sin(u_time * (.90 + grain.z * 1.1) + angle * 3.7);
    v_emission = (.42 + pulse * .58) * smoothstep(.22, .87, clusters.x) * u_light;
    if (material == 1) v_glowColor = vec3(.52, .95, .97);
    if (material == 0) v_glowColor = vec3(1.0, .92, .76);
  }
  float perspective = 7.5 / max(2.1, gl_Position.w);
  float scale = sqrt(length(model[0].xyz));
  float diameter = (1.77 + 5.04 * pow(grain.y, 2.5) + 2.45 * pow(grain.y, 12.0)) * perspective * scale;
  float size = clamp(diameter * u_particleScale, 1.23 * u_particleScale, 11.0 * u_particleScale);
  gl_PointSize = (u_glowPass ? clamp(size * 3.4, 9.0, 28.0) : size) * u_pixelScale;
}`;

const fragment = `#version 300 es
precision mediump float;
uniform bool u_glowPass;
in vec3 v_tone;
in float v_opacity;
in float v_roughness;
in vec2 v_orientation;
in float v_emission;
in vec3 v_glowColor;
out vec4 color;

void main() {
  vec2 pixel = gl_PointCoord * 2.0 - 1.0;
  if (u_glowPass) {
    float distance = dot(pixel, pixel);
    if (distance >= 1.0 || v_emission <= 0.002) discard;
    float bloom = exp(-distance * 6.2) * (1.0 - smoothstep(.44, 1.0, distance));
    color = vec4(v_glowColor, v_emission * bloom * .30);
    return;
  }
  vec2 p = mat2(v_orientation.x, v_orientation.y, -v_orientation.y, v_orientation.x) * pixel;
  p.x += p.y * p.y * (v_roughness - .5) * .27;
  p.y *= mix(1.07, 1.51, v_roughness);
  vec2 edgePosition = abs(p);
  float roundness = max(edgePosition.x, edgePosition.y) + .38 * min(edgePosition.x, edgePosition.y);
  if (roundness > .98) discard;
  float edge = 1.0 - smoothstep(.66, .98, roundness);
  float bevel = sqrt(max(0.0, 1.0 - dot(p, p)));
  float key = max(0.0, dot(pixel, vec2(-.35, -.55)) + bevel * .64);
  float face = .42 + key * .58 + key * key * v_roughness * .18;
  vec3 core = mix(v_tone * face, v_glowColor * (.70 + face * .32), v_emission);
  color = vec4(core, edge * mix(v_opacity, .97, v_emission));
}`;

export function createParticleModelPainter(gl, mesh, { program, writeBlock, lightDirection, blockCapacity }) {
  const shader = program(gl, vertex(blockCapacity), fragment);
  const uniforms = Object.fromEntries([
    'view', 'models', 'impact', 'clusters', 'material', 'firstModel', 'lightDirection', 'eye', 'light', 'time', 'pixelScale', 'particleScale', 'glowPass',
  ].map(name => [name, gl.getUniformLocation(shader, `u_${name}`)]));
  const vertexArray = gl.createVertexArray();
  const positions = gl.createBuffer();
  gl.bindVertexArray(vertexArray);
  gl.bindBuffer(gl.ARRAY_BUFFER, positions);
  const samples = (mesh.ranges ?? [null]).map((range, shape) => sampleMesh(mesh, range, shape));
  const particleBuffer = new Float32Array(samples.reduce((sum, data) => sum + data.length, 0));
  let floatOffset = 0;
  const ranges = samples.map(data => {
    const range = { start: floatOffset / floatsPerParticle, count: data.length / floatsPerParticle };
    particleBuffer.set(data, floatOffset);
    floatOffset += data.length;
    return range;
  });
  gl.bufferData(gl.ARRAY_BUFFER, particleBuffer, gl.STATIC_DRAW);
  for (let attribute = 0; attribute < 3; attribute++) {
    gl.enableVertexAttribArray(attribute);
    gl.vertexAttribPointer(attribute, 3, gl.FLOAT, false, 40, attribute * 12);
  }
  gl.enableVertexAttribArray(3);
  gl.vertexAttribPointer(3, 1, gl.FLOAT, false, 40, 36);
  const glowIndices = [];
  for (const range of ranges) {
    range.glowOffset = glowIndices.length * Uint32Array.BYTES_PER_ELEMENT;
    const begin = glowIndices.length;
    const compactEnd = range.start + (mesh.ranges ? Math.round(range.count * .70) : 3300);
    range.compactGlowCount = 0;
    const first = Math.ceil(range.start / glowStride) * glowStride;
    for (let index = first; index < range.start + range.count; index += glowStride) {
      glowIndices.push(index);
      if (index < compactEnd) range.compactGlowCount++;
    }
    range.glowCount = glowIndices.length - begin;
  }
  const lights = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, lights);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(glowIndices), gl.STATIC_DRAW);
  gl.bindVertexArray(null);

  const matrices = new Float32Array(blockCapacity * 16);
  const impacts = new Float32Array(blockCapacity * 4);
  const materials = new Int32Array(blockCapacity);
  const target = new Float32Array(blockCapacity * 3);
  const velocity = new Float32Array(blockCapacity);
  const clusters = new Float32Array(blockCapacity * 4);
  const clusterAge = new Float32Array(blockCapacity).fill(-1);

  function push(blocks, from, to, speed, eyeDepth, eyeHeight, strength) {
    const dx = to[0] - from[0], dy = to[1] - from[1];
    const travel = Math.hypot(dx, dy);
    if (travel < .0007) return false;
    const ux = dx / travel, uy = dy / travel;
    let affected = false;
    blocks.forEach((block, index) => {
      const [x, y, z] = block.center;
      const depth = eyeDepth - z;
      const px = x - from[0] * depth;
      const py = y - eyeHeight - from[1] * depth;
      const along = Math.max(0, Math.min(travel * depth, px * ux + py * uy));
      const rx = px - ux * along;
      const ry = py - uy * along;
      const reachX = .38 + block.scale * (block.width === undefined ? 1.38 : block.width * .62);
      const reachY = .38 + block.scale * 1.38;
      const range = Math.hypot(rx / reachX, ry / reachY);
      if (range >= 1) return;
      const force = Math.min(1.38, travel * depth * 2.25) * (1 - range) ** 1.1;
      const kick = force * (.86 + Math.min(.65, speed * depth * .036)) * strength * 1.48;
      velocity[index] = Math.min(7.1 * launchMultiplier, velocity[index] + kick * launchMultiplier);
      if (force * strength > .12 && (clusterAge[index] < 0 || clusterAge[index] > 1.18)) {
        const offset = index * 4;
        const key = Math.random();
        clusters[offset + 1] = clusterAge[index] < 0 ? key : clusters[offset + 2];
        clusters[offset + 2] = key;
        clusters[offset + 3] = 0;
        clusterAge[index] = 0;
      }
      const hitX = -rx / block.scale, hitY = -ry / block.scale;
      const r = block.rotation;
      for (let i = 0; i < 3; i++) {
        const column = i * 3;
        const hit = hitX * r[column] + hitY * r[column + 1] + .63 * r[column + 2];
        target[index * 3 + i] = hit;
        if (impacts[index * 4 + 3] < .05) impacts[index * 4 + i] = hit;
      }
      affected = true;
    });
    return affected;
  }

  function draw({ blocks, view, eye, rearLightPower, inkTime, simulationStep, width, pixelScale, backdrop }) {
    const ease = 1 - Math.exp(-simulationStep * 5.2);
    const damping = Math.exp(-simulationStep * 4.65);
    blocks.forEach((block, i) => {
      writeBlock(matrices, i * 16, block);
      materials[i] = block.material;
      const offset = i * 4;
      let energy = impacts[offset + 3];
      velocity[i] = (velocity[i] - energy * simulationStep * 9.1) * damping;
      energy += velocity[i] * simulationStep;
      if (energy < 0) velocity[i] = 0;
      impacts[offset + 3] = Math.max(0, energy);
      for (let j = 0; j < 3; j++) impacts[offset + j] += (target[i * 3 + j] - impacts[offset + j]) * ease;
      if (clusterAge[i] >= 0) {
        clusterAge[i] += simulationStep;
        const time = Math.min(1, Math.max(0, (clusterAge[i] - .14) / .79));
        const mix = time * time * (3 - 2 * time);
        clusters[offset] = Math.max(clusters[offset], mix);
        clusters[offset + 3] = mix;
      }
    });

    backdrop(rearLightPower);
    gl.useProgram(shader);
    gl.bindVertexArray(vertexArray);
    gl.uniformMatrix4fv(uniforms.view, false, view);
    gl.uniformMatrix4fv(uniforms.models, false, matrices);
    gl.uniform4fv(uniforms.impact, impacts);
    gl.uniform4fv(uniforms.clusters, clusters);
    gl.uniform1iv(uniforms.material, materials);
    gl.uniform3fv(uniforms.lightDirection, lightDirection);
    gl.uniform3fv(uniforms.eye, eye);
    gl.uniform1f(uniforms.light, rearLightPower);
    gl.uniform1f(uniforms.time, inkTime);
    gl.uniform1f(uniforms.pixelScale, pixelScale);
    gl.uniform1f(uniforms.particleScale, mesh.ranges ? 1.52 : 1);
    gl.uniform1i(uniforms.glowPass, 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    const narrow = width / pixelScale < 641;
    if (mesh.ranges) {
      blocks.forEach((block, index) => {
        const { start, count } = ranges[block.shape];
        gl.uniform1i(uniforms.firstModel, index);
        gl.drawArraysInstanced(gl.POINTS, start, narrow ? Math.round(count * .70) : count, 1);
      });
    } else {
      gl.uniform1i(uniforms.firstModel, 0);
      gl.drawArraysInstanced(gl.POINTS, 0, narrow ? 3300 : particleCount, blocks.length);
    }
    if (blocks.some((_, i) => clusters[i * 4] > .22)) {
      // Add the halos over the lit grains without occluding the other grains with their depth.
      gl.uniform1i(uniforms.glowPass, 1);
      gl.depthMask(false);
      gl.depthFunc(gl.LEQUAL);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      if (mesh.ranges) {
        blocks.forEach((block, i) => {
          if (clusters[i * 4] <= .22) return;
          const range = ranges[block.shape];
          gl.uniform1i(uniforms.firstModel, i);
          gl.drawElementsInstanced(gl.POINTS, narrow ? range.compactGlowCount : range.glowCount, gl.UNSIGNED_INT, range.glowOffset, 1);
        });
      } else {
        const [range] = ranges;
        gl.uniform1i(uniforms.firstModel, 0);
        gl.drawElementsInstanced(gl.POINTS, narrow ? range.compactGlowCount : range.glowCount, gl.UNSIGNED_INT, range.glowOffset, blocks.length);
      }
      gl.depthFunc(gl.LESS);
      gl.depthMask(true);
    }
    gl.disable(gl.BLEND);
  }

  return {
    push,
    draw,
    reset() {
      velocity.fill(0);
      impacts.fill(0);
      target.fill(0);
      for (let i = 0; i < clusterAge.length; i++) {
        if (clusterAge[i] < 0) continue;
        clusters[i * 4] = 1;
        clusters[i * 4 + 3] = 1;
      }
    },
  };
}
