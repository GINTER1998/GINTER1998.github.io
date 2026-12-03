import { fromAngles, rotate, tetrapodMaterials } from './tetrapod-motion.js?v=double-sweeps';

const { concrete, inkIce, clearGlass } = tetrapodMaterials;
const finishes = [inkIce, concrete, clearGlass, concrete, inkIce, clearGlass,
  concrete, inkIce, clearGlass, concrete, clearGlass, inkIce];

// Screen anchors, camera depth and scale follow the loose framing of the casting scene.
const wideAnchors = [
  [.09, .47, 2.25, .93], [.22, .23, -1.17, .85], [.28, .69, .55, 1.08],
  [.43, .16, -2.55, .80], [.40, .44, 1.18, 1.09], [.59, .28, -1.72, .94],
  [.65, .62, -.66, .99], [.76, .37, 2.61, 1.14], [.89, .22, -1.85, .86],
  [.88, .72, 1.31, 1.06], [.48, .84, 1.74, 1.01], [.11, .78, .48, .88],
];
const narrowAnchors = [
  [.24, .15, -1.79, .87], [.62, .14, -2.27, .77], [.85, .29, -.89, .78],
  [.17, .34, .48, .98], [.49, .32, 2.25, 1.13], [.74, .48, -1.05, .85],
  [.32, .52, -.98, .91], [.13, .59, 1.37, .81], [.43, .69, 1.95, 1.03],
  [.82, .69, -.44, .92], [.19, .84, .64, .86], [.65, .87, 1.35, 1.04],
];

async function readAsset(file) {
  const response = await fetch(new URL(`assets/${file}`, import.meta.url));
  if (!response.ok) throw new Error(`Could not load ${file}.`);
  return response.arrayBuffer();
}

export async function loadWordmarkMesh() {
  const bytes = await readAsset('home-wordmark-geometry.bin');
  const headerSize = new DataView(bytes).getUint32(0, true);
  const { vertexCount, indexCount, ranges } = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 4, headerSize)));
  const vertices = new Float32Array(bytes, 4 + headerSize, vertexCount * 6);
  const indices = new Uint16Array(bytes, vertices.byteOffset + vertices.byteLength, indexCount);
  for (const range of ranges) {
    const side = range.width * .32;
    range.tips = [[-side, .92, 0], [side, .92, 0], [-side, -.92, 0], [side, -.92, 0]];
  }
  return { vertices, indices, ranges };
}

export async function loadWordmarkDistance() {
  return { distances: new Uint8Array(await readAsset('home-wordmark-distance.bin')), size: 64, tiles: [4, 3, 1] };
}

export async function loadVolumeWordmark() {
  const [mesh, field] = await Promise.all([loadWordmarkMesh(), loadWordmarkDistance()]);
  return { ...mesh, field };
}

export function createWordmarkMotion(heading, layout, mesh, floating = false) {
  const shapeForLetter = new Map(mesh.ranges.map(({ letter }, shape) => [letter, shape]));
  const words = Array.from(heading.children, word => [...word.textContent.trim()]);
  let index = 0;
  const wordBlocks = words.map(word => word.map(letter => {
    const shape = shapeForLetter.get(letter);
    const { width } = mesh.ranges[shape];
    const number = index++;
    return {
      shape, width, material: finishes[number], phase: 1.97 * number,
      anchor: [0, 0, (number % 3 - 1) * .12], center: [0, 0, 0], scale: 1,
      offset: [0, 0, 0], velocity: [0, 0, 0],
      pitch: .18, yaw: -.23, roll: 0, angles: [0, 0, 0], spin: [0, 0, 0], rotation: new Float32Array(9),
    };
  }));
  const blocks = wordBlocks.flat();
  const placement = floating ? [...(layout.narrow ? narrowAnchors : wideAnchors)] : null;
  if (placement) {
    for (let i = placement.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [placement[i], placement[j]] = [placement[j], placement[i]];
    }
    for (const [i, [x, y, z, scale]] of placement.entries()) {
      placement[i] = [x + (Math.random() - .5) * .035, y + (Math.random() - .5) * .042,
        z + (Math.random() - .5) * .45, scale, (Math.random() - .5) * .39, (Math.random() - .5) * .51];
    }
  }
  let time = 0;

  function pose(block) {
    const t = block.phase + time * .82;
    const [x, y, z] = block.anchor;
    const [dx, dy, dz] = block.offset;
    block.center[0] = x + dx + Math.sin(t * .78) * (floating ? .12 : .025);
    block.center[1] = y + dy + Math.sin(t) * (floating ? .15 : .083);
    block.center[2] = z + dz + Math.cos(t * .88) * (floating ? .13 : .07);
    rotate(block.rotation, fromAngles(
      block.pitch + Math.sin(t) * .064 + block.angles[0],
      block.yaw + Math.cos(t * .76) * .065 + block.angles[1],
      block.roll + Math.cos(t * .69) * .034 + block.angles[2],
    ));
  }

  function fit({ narrow, eyeDepth, eyeHeight, focalX, focalY }) {
    if (floating) {
      blocks.forEach((block, i) => {
        const [x, y, z, scale, yaw, roll] = placement[i];
        const distance = eyeDepth - z;
        const width = 2 * distance / focalX;
        const height = 2 * distance / focalY;
        block.anchor[0] = (x - .5) * width;
        block.anchor[1] = eyeHeight + (.5 - y) * height;
        block.anchor[2] = z;
        block.scale = Math.min(width * (narrow ? .286 : .173), height * (narrow ? .173 : .30)) / 2.35 * scale;
        block.pitch = Math.atan2(block.anchor[1] - eyeHeight, distance) + .11;
        block.yaw = Math.atan2(-block.anchor[0], distance) + yaw;
        block.roll = roll;
        pose(block);
      });
      return;
    }
    const tracking = .57;
    const wordSpace = 1.12;
    const widths = wordBlocks.map(word => word.reduce((sum, block) => sum + block.width, 0) + (word.length - 1) * tracking);
    const rowWidth = narrow ? Math.max(...widths) : widths.reduce((sum, width) => sum + width, 0) + wordSpace;
    const scale = Math.min(1.06, 1.69 * eyeDepth / (focalX * rowWidth));
    const y = eyeHeight + .10 * eyeDepth / focalY;
    let x = -rowWidth * .5;
    wordBlocks.forEach((word, row) => {
      if (narrow) x = -widths[row] * .5;
      for (const block of word) {
        block.scale = scale;
        block.anchor[0] = (x + block.width / 2) * scale;
        block.anchor[1] = y + (narrow ? (.5 - row) * 3.4 * scale : 0);
        x += block.width + tracking;
        pose(block);
      }
      x += wordSpace - tracking;
    });
  }

  function push(from, to, speed, eyeDepth, eyeHeight, strength) {
    const dx = to[0] - from[0];
    const dy = to[1] - from[1];
    const sweep = Math.hypot(dx, dy);
    if (sweep < .0003) return false;
    const ux = dx / sweep;
    const uy = dy / sweep;
    let hit = false;
    for (const block of blocks) {
      const depth = eyeDepth - block.center[2];
      const x = block.center[0] - from[0] * depth;
      const y = block.center[1] - eyeHeight - from[1] * depth;
      const length = sweep * depth;
      const along = Math.max(0, Math.min(length, x * ux + y * uy));
      const rx = x - along * ux;
      const ry = y - along * uy;
      const reachX = block.scale * (block.width / 2 + .42) + .17;
      const reachY = block.scale * 1.35 + .20;
      const distance = Math.hypot(rx / reachX, ry / reachY);
      if (distance >= 1) continue;
      const power = Math.min(1.04, length * 1.9) * Math.min(1.55, .82 + speed * depth * .044);
      const impulse = power * (1 - distance) ** 1.55 * strength * 1.32;
      const nx = rx / (reachX * Math.max(.25, distance));
      const ny = ry / (reachY * Math.max(.25, distance));
      block.velocity[0] += (ux * .66 + nx * .46) * impulse;
      block.velocity[1] += (uy * .54 + ny * .60) * impulse;
      block.velocity[2] -= impulse * .27;
      block.spin[0] -= (uy * .84 + ny * .28) * impulse;
      block.spin[1] += (ux * .78 + nx * .24) * impulse;
      block.spin[2] += (ux * ny - uy * nx) * impulse * .43;
      hit = true;
    }
    return hit;
  }

  function step(dt) {
    time += dt;
    const drag = Math.exp(-2.85 * dt);
    const spinDrag = Math.exp(-3.35 * dt);
    for (const block of blocks) {
      for (let axis = 0; axis < 3; axis++) {
        block.velocity[axis] = Math.max(-8, Math.min(8, (block.velocity[axis] - block.offset[axis] * 6.0 * dt) * drag));
        block.spin[axis] = Math.max(-5, Math.min(5, (block.spin[axis] - block.angles[axis] * 8.2 * dt) * spinDrag));
        block.offset[axis] += block.velocity[axis] * dt;
        block.angles[axis] += block.spin[axis] * dt;
      }
      pose(block);
    }
  }

  fit(layout);
  return { blocks, fit, push, step };
}
