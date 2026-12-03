import { tetrapodAxes } from './tetrapod-geometry.js?v=studio';

// Camera-space anchors: horizontal position, depth, height, scale, pitch, yaw, roll.
const wideLayout = [
  [-5.1, 2.5, 3.33, 1.04, .64, .28, -.44],
  [-3.7, -1.8, 5.42, 1.18, -.47, 1.42, .81],
  [-3.25, .45, 1.56, 1.12, 1.0, .67, .37],
  [-1.15, -3.2, 6.3, .79, .75, 1.73, -.82],
  [-1.12, 1.03, 3.62, 1.22, .34, -.21, .76],
  [1.18, -1.9, 5.64, 1.05, -.69, .84, .17],
  [5.8, -1.9, 5.26, 1.14, -.25, -.49, -.53],
  [3.85, 3.4, 2.30, .92, 1.1, 1.16, .6],
  [3.19, -1.3, 2.11, .93, .56, -.71, .53],
  [2.12, 3.1, 3.94, 1.5, .53, -.46, -.43],
  [-.1, 1.53, .86, 1.06, -.68, -.23, -.36],
  [4.55, 1.9, 1.21, 1.19, .58, .32, -1.15],
  [-6.0, -.85, 5.25, .89, -.39, .74, -.47],
];
const narrowLayout = [
  [-1.69, -2.6, 5.2, 1.0, -.41, .21, .74],
  [1.29, -3.2, 6.35, .97, 1.03, .91, -.61],
  [1.72, -1.1, 5.03, 1.0, .77, -.42, -.64],
  [-2.02, -.5, 3.16, .92, .43, .51, .41],
  [.21, 2.82, 3.8, 1.34, -.20, -.73, .70],
  [.43, 3.25, 2.82, .82, .94, -.18, -.41],
  [-1.39, 1.4, 1.72, .99, .74, .35, -.83],
  [.49, 1.56, .68, .95, -.65, 1.62, .57],
];
export const blockCapacity = Math.max(wideLayout.length, narrowLayout.length);
export const tetrapodMaterials = { concrete: 0, inkIce: 1, clearGlass: 2 };

const clamp = (x, minimum, maximum) => Math.min(maximum, Math.max(minimum, x));
const cross = ([ax, ay, az], [bx, by, bz]) => [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const length = vector => Math.hypot(...vector);
const motionBoost = 2;
const sweepGain = 1.5 * motionBoost;
const maxLinearSpeed = 4.4 * sweepGain;
const maxAngularSpeed = 3.2 * sweepGain;

function multiplyQuaternion([ax, ay, az, aw], [bx, by, bz, bw]) {
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ];
}

export function fromAngles(pitch, yaw, roll) {
  const x = [Math.sin(pitch * .5), 0, 0, Math.cos(pitch * .5)];
  const y = [0, Math.sin(yaw * .5), 0, Math.cos(yaw * .5)];
  const z = [0, 0, Math.sin(roll * .5), Math.cos(roll * .5)];
  return multiplyQuaternion(y, multiplyQuaternion(x, z));
}

export function rotate(out, [x, y, z, w]) {
  out[0] = 1 - 2 * (y * y + z * z);
  out[1] = 2 * (x * y + z * w);
  out[2] = 2 * (x * z - y * w);
  out[3] = 2 * (x * y - z * w);
  out[4] = 1 - 2 * (x * x + z * z);
  out[5] = 2 * (y * z + x * w);
  out[6] = 2 * (x * z + y * w);
  out[7] = 2 * (y * z - x * w);
  out[8] = 1 - 2 * (x * x + y * y);
}

// Overlapping spheres cover the beveled arms and the wider junction of the web mesh.
const contactShape = [
  [0, 0, 0, .616],
  ...tetrapodAxes.flatMap(axis => [[.36, .552], [.69, .491], [.97, .437], [1.21, .365]].map(([offset, radius]) => [
    axis[0] * offset, axis[1] * offset, axis[2] * offset, radius,
  ])),
];
const contactRadius = Math.max(...contactShape.map(([x, y, z, radius]) => Math.hypot(x, y, z) + radius));
const contactTolerance = .003;

function writePose(body, time) {
  const t = body.phase + time * body.sway;
  const { position, center, rotation, scale, probes } = body;
  center[0] = position[0] + Math.sin(t * .69) * .105;
  center[1] = position[1] + Math.sin(t + .7) * .19;
  center[2] = position[2] + Math.cos(t * .82) * .105;
  const sway = fromAngles(Math.sin(t) * .098, Math.cos(t * .77) * .115, Math.cos(t * .65) * .086);
  rotate(rotation, multiplyQuaternion(body.orientation, sway));
  for (let i = 0; i < contactShape.length; i++) {
    const [x, y, z] = contactShape[i];
    const offset = i * 3;
    for (let axis = 0; axis < 3; axis++) {
      probes[offset + axis] = scale * (rotation[axis] * x + rotation[3 + axis] * y + rotation[6 + axis] * z);
    }
  }
}

function boundSpeed(vector, maximum) {
  const speed = length(vector);
  if (speed > maximum) {
    for (let i = 0; i < vector.length; i++) vector[i] *= maximum / speed;
  }
}

function applyContact(a, b) {
  const dx = b.center[0] - a.center[0], dy = b.center[1] - a.center[1], dz = b.center[2] - a.center[2];
  const centerDistanceSquared = dx * dx + dy * dy + dz * dz;
  if (centerDistanceSquared >= (contactRadius * (a.scale + b.scale)) ** 2) return 0;

  // Use the deepest contact so one pair of arms never multiplies the same impulse.
  let depth = 0, first = 0, second = 0, hitX = 0, hitY = 0, hitZ = 0, gap = 1;
  for (let i = 0; i < contactShape.length; i++) {
    for (let j = 0; j < contactShape.length; j++) {
      const ai = i * 3, bj = j * 3;
      const x = dx + b.probes[bj] - a.probes[ai];
      const y = dy + b.probes[bj + 1] - a.probes[ai + 1];
      const z = dz + b.probes[bj + 2] - a.probes[ai + 2];
      const radius = contactShape[i][3] * a.scale + contactShape[j][3] * b.scale;
      const squared = x * x + y * y + z * z;
      if (squared >= radius * radius) continue;
      const distance = Math.sqrt(squared);
      if (radius - distance <= depth) continue;
      depth = radius - distance;
      first = ai; second = bj;
      hitX = x; hitY = y; hitZ = z; gap = distance;
    }
  }
  if (depth === 0) return 0;
  const centerDistance = Math.sqrt(centerDistanceSquared);
  const normal = gap > .0001 ? [hitX / gap, hitY / gap, hitZ / gap]
    : centerDistance > .0001 ? [dx / centerDistance, dy / centerDistance, dz / centerDistance] : [1, 0, 0];
  const pointA = a.probes.subarray(first, first + 3);
  const pointB = b.probes.subarray(second, second + 3);
  const spinA = cross(a.angular, pointA);
  const spinB = cross(b.angular, pointB);
  const closing = dot(normal, a.velocity.map((value, i) => value + spinA[i] - b.velocity[i] - spinB[i]));
  const momentA = cross(pointA, normal);
  const momentB = cross(pointB, normal);
  const masses = a.inverseMass + b.inverseMass;
  const inertia = dot(momentA, momentA) * a.inverseInertia + dot(momentB, momentB) * b.inverseInertia;
  const impulse = Math.max(0, 1.23 * closing / (masses + inertia));
  const separation = Math.max(0, depth - contactTolerance) * .86 / masses;
  for (let i = 0; i < 3; i++) {
    const moveA = normal[i] * separation * a.inverseMass;
    const moveB = normal[i] * separation * b.inverseMass;
    a.position[i] -= moveA;
    b.position[i] += moveB;
    a.center[i] -= moveA;
    b.center[i] += moveB;
    a.velocity[i] -= normal[i] * impulse * a.inverseMass;
    b.velocity[i] += normal[i] * impulse * b.inverseMass;
    a.angular[i] -= momentA[i] * impulse * a.inverseInertia;
    b.angular[i] += momentB[i] * impulse * b.inverseInertia;
  }
  return depth;
}

function solveContacts(blocks, passes) {
  for (let pass = 0; pass < passes; pass++) {
    let deepest = 0;
    for (let i = 0; i < blocks.length; i++) {
      for (let j = i + 1; j < blocks.length; j++) {
        deepest = Math.max(deepest, applyContact(blocks[i], blocks[j]));
      }
    }
    if (deepest <= contactTolerance * 2) break;
  }
}

export function createBlockMotion(narrow) {
  const layout = narrow ? narrowLayout : wideLayout;
  const ice = new Set(narrow ? [1, 4, 7] : [1, 5, 9, 11]);
  const glass = new Set(narrow ? [5, 6] : [0, 3, 4, 7]);
  const blocks = layout.map(([u, v, height, scale, pitch, yaw, roll], i) => {
    const position = [u, height, v];
    return {
      position, center: [...position], scale,
      material: glass.has(i) ? tetrapodMaterials.clearGlass
        : ice.has(i) ? tetrapodMaterials.inkIce : tetrapodMaterials.concrete,
      foreground: v >= 1.4,
      orientation: fromAngles(pitch, yaw, roll),
      rotation: new Float32Array(9),
      probes: new Float32Array(contactShape.length * 3),
      velocity: [0, 0, 0], angular: [0, 0, 0],
      inverseMass: 1 / scale ** 3,
      inverseInertia: .78 / scale ** 5,
      phase: i * 2.347,
      sway: (.56 + i % 5 * .085) * motionBoost,
    };
  });
  let time = 0;
  for (const block of blocks) writePose(block, time);
  solveContacts(blocks, 12);

  function push(from, to, speed, eyeDepth, eyeHeight, strength = 1) {
    const slopeU = to[0] - from[0], slopeV = to[1] - from[1];
    const sweep = Math.hypot(slopeU, slopeV);
    if (sweep < .0003) return false;
    const dirU = slopeU / sweep, dirV = slopeV / sweep;
    let hit = false;
    for (const body of blocks) {
      // Test the sweep on a plane through the block, so large near pieces follow the pointer.
      const depth = eyeDepth - body.center[2];
      const distance = sweep * depth;
      const u = body.center[0] - from[0] * depth;
      const v = body.center[1] - eyeHeight - from[1] * depth;
      const along = clamp(u * dirU + v * dirV, 0, distance);
      const offsetU = u - along * dirU;
      const offsetV = v - along * dirV;
      const range = Math.hypot(offsetU, offsetV);
      const reach = .95 + body.scale * .98 + (strength - 1) * .16;
      if (range >= reach) continue;
      const power = Math.min(1.05, distance * 1.66) * clamp(.71 + speed * depth * .035, .71, 1.55)
        * strength * sweepGain;
      const amount = power * (1 - range / reach) ** 1.85 / Math.sqrt(body.scale);
      const normalU = range > .07 ? offsetU / range : dirU;
      const normalV = range > .07 ? offsetV / range : dirV;
      body.velocity[0] += amount * (.63 * dirU + .46 * normalU);
      body.velocity[1] += amount * (.38 * dirV + .27 * normalV);
      body.velocity[2] -= amount * .24;
      body.angular[0] -= amount * (dirV * .79 + normalV * .21);
      body.angular[1] += amount * (dirU * normalV - dirV * normalU) * .88;
      body.angular[2] -= amount * (dirU * .82 + normalU * .23);
      boundSpeed(body.velocity, maxLinearSpeed);
      boundSpeed(body.angular, maxAngularSpeed);
      hit = true;
    }
    return hit;
  }

  function step(dt) {
    const steps = Math.max(1, Math.ceil(dt / .0045));
    const slice = dt / steps;
    const linearDamping = Math.exp(-slice * 1.12);
    const angularDamping = Math.exp(-slice * 1.38);
    for (let iteration = 0; iteration < steps; iteration++) {
      time += slice;
      for (const body of blocks) {
        boundSpeed(body.velocity, maxLinearSpeed);
        boundSpeed(body.angular, maxAngularSpeed);
        const [x, y, z] = body.position;
        const width = (narrow ? 2.84 : 6.72) - Math.max(0, z) * (narrow ? .24 : .43);
        const near = body.foreground ? (narrow ? 3.26 : 3.70) : 1.61;
        const far = body.foreground ? .68 : -4.20;
        const bounds = [
          x - clamp(x, -width, width),
          y - clamp(y, .57, narrow ? 6.65 : 6.58),
          z - clamp(z, far, near),
        ];
        // Each block follows its own slow current. Shared limits keep the group in frame.
        const phase = body.phase;
        const driftTime = time * body.sway;
        const current = [
          Math.cos(driftTime * .43 + phase) * (narrow ? .31 : .53),
          Math.sin(driftTime * .37 + phase * 1.23) * .33,
          Math.cos(driftTime * .59 + phase * 1.77) * .32,
        ];
        for (let axis = 0; axis < 3; axis++) {
          body.velocity[axis] = (body.velocity[axis] - bounds[axis] * slice * 3.7) * linearDamping
            + current[axis] * (1 - linearDamping) * motionBoost;
          body.position[axis] += body.velocity[axis] * slice;
          body.angular[axis] *= angularDamping;
        }
        const spin = length(body.angular);
        if (spin > .0001) {
          const angle = spin * slice * .5;
          const factor = Math.sin(angle) / spin;
          const turn = [body.angular[0] * factor, body.angular[1] * factor, body.angular[2] * factor, Math.cos(angle)];
          const rotation = multiplyQuaternion(turn, body.orientation);
          const magnitude = length(rotation);
          body.orientation = rotation.map(value => value / magnitude);
        }
        writePose(body, time);
      }
      solveContacts(blocks, 5);
    }
  }

  return { blocks, push, step };
}
