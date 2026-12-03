import {
  MathUtils, Matrix4, Quaternion, Vector2, Vector3,
} from '../vendor/three.module.js';

const { clamp, degToRad, smoothstep } = MathUtils;
const identity = new Quaternion();
const arm = ['HUMERUS_R', 'RADIUS_R', 'ULNA_R', 'PALM_R'];
const EDGE_RETURN_SECONDS = 1.15;

function point(values) {
  return new Vector3().fromArray(values);
}

function axisTurn(axis, degrees) {
  return new Quaternion().setFromAxisAngle(axis, degToRad(degrees));
}

function align(from, to) {
  return new Quaternion().setFromUnitVectors(from.normalize(), to.normalize());
}

function around(position, pivot, turn, destination = pivot) {
  return position.clone().sub(pivot).applyQuaternion(turn).add(destination);
}

function movePart(part, pivot, turn, destination) {
  part.position.copy(around(part.position, pivot, turn, destination));
  part.quaternion.premultiply(turn);
}

function softenEdge(value, start, limit) {
  const distance = Math.abs(value);
  if (distance <= start) return value;
  const span = 1 - start;
  const range = limit - start;
  const progress = (distance - start) / span;
  return Math.sign(value) * (start + range * (1 - (1 - progress) ** (span / range)));
}

// The joint positions come from the original rig's mesh junctions. Solve the
// reach with those two segment lengths, so the forearm and upper arm stay rigid.
function solveArm(shoulder, elbow, wrist, goal) {
  const upper = shoulder.distanceTo(elbow);
  const fore = elbow.distanceTo(wrist);
  const direction = goal.clone().sub(shoulder);
  const length = clamp(direction.length(), Math.abs(upper - fore) + 0.02, upper + fore - 0.035);
  direction.normalize();
  const pole = elbow.clone().sub(shoulder);
  const plane = pole.addScaledVector(direction, -pole.dot(direction));
  if (plane.lengthSq() < 0.0001) {
    plane.set(0, -1, 0).addScaledVector(direction, direction.y);
  }
  plane.normalize();
  const along = (upper ** 2 + length ** 2 - fore ** 2) / (2 * length);
  return {
    elbow: shoulder.clone().addScaledVector(direction, along)
      .addScaledVector(plane, Math.sqrt(Math.max(0, upper ** 2 - along ** 2))),
    wrist: shoulder.clone().addScaledVector(direction, length),
  };
}

export function createSkeletonMotion(parts, data, camera) {
  const rest = new Map(Object.entries(parts).map(([name, mesh]) => [name, {
    position: mesh.position.clone(), rotation: mesh.quaternion.clone(),
  }]));
  const joints = Object.fromEntries(Object.entries(data.joints).map(([name, value]) => [name, point(value)]));
  const hands = [
    [parts.PALM_R, data.digits],
    [parts.PALM_L, data.leftDigits],
  ].map(([palm, digits]) => {
    palm.updateMatrix();
    return {
      palm,
      restInverse: palm.matrix.clone().invert(),
      digits: Object.values(digits).map(chain => chain.map(record => ({
        ...record, pivot: point(record.pivot), axis: point(record.axis).normalize(),
      }))),
    };
  });
  const jawHinge = point(data.jaw.pivot);
  const jawAxis = point(data.jaw.axis).normalize();
  const grip = point(data.gripPoint);
  const gripOffset = grip.clone().sub(joints.wrist);
  const projectedGrip = grip.clone().project(camera);
  const right = new Vector3().setFromMatrixColumn(camera.matrixWorld, 0).normalize();
  const up = new Vector3().setFromMatrixColumn(camera.matrixWorld, 1).normalize();
  const forward = new Vector3().setFromMatrixColumn(camera.matrixWorld, 2).normalize();
  const neutral = new Vector2(projectedGrip.x, projectedGrip.y);
  const headCenter = joints.head.clone().project(camera);
  const aim = neutral.clone();
  const destination = neutral.clone();
  const input = neutral.clone();
  const gaze = new Vector2();
  const gazeTarget = new Vector2();
  let tracking = 0;
  let hovering = false;
  let held = false;
  let pressure = 0;
  let edgeReturn = null;

  function setAim(x, y) {
    input.set(clamp(x, -1, 1), clamp(y, -1, 1));
    // Keep the center responsive and taper the motion to zero at the limits.
    destination.set(
      softenEdge(input.x, 0.50, 0.65),
      input.y >= 0 ? softenEdge(input.y, 0.50, 0.74) : softenEdge(input.y, 0.28, 0.56),
    );
    hovering = true;
    edgeReturn = null;
  }

  function release(atEdge = false) {
    if (atEdge && hovering && !held && (tracking > 0 || pressure > 0 || gaze.lengthSq() > 0)) {
      // Start at the pose already on screen, even if it was still moving.
      edgeReturn = { time: 0, aim: aim.clone(), gaze: gaze.clone(), tracking, pressure };
      gazeTarget.set(0, 0);
    } else if (!atEdge) {
      edgeReturn = null;
    }
    hovering = false;
  }

  // A palm's rest-to-live matrix carries every finger joint. Each hinge
  // rotation then carries the next joint along with its parent segment.
  function poseDigits({ palm, restInverse, digits }, flex) {
    palm.updateMatrix();
    const palmDelta = palm.matrix.clone().multiply(restInverse);
    for (const chain of digits) {
      const transform = palmDelta.clone();
      for (const joint of chain) {
        const pivot = joint.pivot.clone().applyMatrix4(transform);
        const axis = joint.axis.clone().transformDirection(transform);
        const rotation = new Matrix4().makeRotationAxis(axis, degToRad(joint.closeDegrees * flex));
        rotation.setPosition(pivot.clone().sub(pivot.clone().applyMatrix4(rotation)));
        transform.premultiply(rotation);
        const original = rest.get(joint.name);
        const mesh = parts[joint.name];
        mesh.position.copy(original.position).applyMatrix4(transform);
        mesh.quaternion.setFromRotationMatrix(transform).multiply(original.rotation);
      }
    }
  }

  function update(dt) {
    if (edgeReturn) {
      edgeReturn.time += dt;
      const progress = smoothstep(edgeReturn.time, 0, EDGE_RETURN_SECONDS);
      const remaining = 1 - progress;
      aim.lerpVectors(edgeReturn.aim, neutral, progress);
      gaze.copy(edgeReturn.gaze).multiplyScalar(remaining);
      tracking = edgeReturn.tracking * remaining;
      pressure = edgeReturn.pressure * remaining;
      if (progress === 1) edgeReturn = null;
    } else {
      const pressureTarget = Number(held);
      pressure += (pressureTarget - pressure) * (1 - Math.exp(-dt * (held ? 13 : 10)));
      if (Math.abs(pressureTarget - pressure) < 0.0001) pressure = pressureTarget;
      const decay = 1 - Math.exp(-dt * 15);
      const engaged = hovering || held;
      const weight = Number(engaged);
      tracking += (weight - tracking) * decay;
      if (Math.abs(tracking - weight) < 0.0001) tracking = weight;
      const aimTarget = engaged ? destination : neutral;
      aim.lerp(aimTarget, decay);
      if (aim.distanceToSquared(aimTarget) < 0.000001) aim.copy(aimTarget);
      gazeTarget.set(
        clamp((destination.x - headCenter.x) * 1.18, -1, 1) * weight,
        clamp((destination.y - headCenter.y) * 1.25, -1, 1) * weight,
      );
      gaze.lerp(gazeTarget, 1 - Math.exp(-dt * 10));
      if (gaze.distanceToSquared(gazeTarget) < 0.000001) gaze.copy(gazeTarget);
    }
    const extension = smoothstep(pressure, 0, 1);
    for (const [name, pose] of rest) {
      parts[name].position.copy(pose.position);
      parts[name].quaternion.copy(pose.rotation);
    }
    if (tracking === 0 && extension === 0 && gaze.lengthSq() < 0.000001) return;

    const side = (aim.x - neutral.x) * tracking;
    const rise = (aim.y - neutral.y) * tracking;
    const lean = axisTurn(up, gaze.x * 3.8)
      .multiply(axisTurn(right, 4.2 * extension - gaze.y * 2.2));
    const pelvis = joints.pelvis;
    const bodyOffset = right.clone().multiplyScalar(side * 0.58)
      .addScaledVector(up, rise * 0.25).addScaledVector(forward, extension * 0.90);
    const body = pelvis.clone().add(bodyOffset);
    const moveBody = value => around(value, pelvis, lean, body);
    for (const mesh of Object.values(parts)) movePart(mesh, pelvis, lean, body);

    // Turn the cranium and jaw together at the neck. The jaw opens only
    // around the sculpt's own hinge, transformed with the head.
    const head = moveBody(joints.head);
    const nod = axisTurn(up, gaze.x * 7.8).multiply(axisTurn(right, -gaze.y * 4.8));
    movePart(parts.HEAD, head, nod);
    movePart(parts.JAW, head, nod);
    const hinge = around(moveBody(jawHinge), head, nod);
    const jawTurn = axisTurn(jawAxis.clone().applyQuaternion(lean).applyQuaternion(nod), 20 * extension);
    movePart(parts.JAW, hinge, jawTurn);

    // Carry the scapula and arm with the clavicle before solving the elbow.
    const sternum = moveBody(joints.sternum);
    const collar = moveBody(joints.collar);
    const originalShoulder = moveBody(joints.shoulder);
    const collarTurn = axisTurn(up, -extension * (9 - side * 2));
    const scapulaTurn = axisTurn(forward, extension * 3.5).multiply(collarTurn);
    const newCollar = around(collar, sternum, collarTurn);
    const shoulder = around(originalShoulder, collar, scapulaTurn, newCollar);
    movePart(parts.CLAVICLE_R, sternum, collarTurn);
    movePart(parts.SCAPULA_R, collar, scapulaTurn, newCollar);
    for (const name of arm) movePart(parts[name], originalShoulder, scapulaTurn, shoulder);
    const elbow = around(moveBody(joints.elbow), originalShoulder, scapulaTurn, shoulder);
    const wrist = around(moveBody(joints.wrist), originalShoulder, scapulaTurn, shoulder);

    // Unproject the pointer at hand depth. A deeper gesture approaches the
    // camera while the solve clamps targets that are outside the rig's reach.
    const depth = grip.clone().addScaledVector(forward, 2.55 * extension).project(camera).z;
    const pointerWorld = new Vector3(aim.x, aim.y, depth).unproject(camera);
    const wristYaw = axisTurn(up, side * -7.0);
    const posedOffset = gripOffset.clone().applyQuaternion(lean).applyQuaternion(scapulaTurn)
      .multiplyScalar(1 - extension * 0.30);
    const weightOnPointer = Math.max(tracking, extension) * (0.74 + 0.26 * extension);
    let goal = wrist.clone().lerp(pointerWorld.clone().sub(posedOffset), weightOnPointer);
    let target = solveArm(shoulder, elbow, wrist, goal);
    for (let step = 0; step < 3; step++) {
      const turn = align(wrist.clone().sub(elbow), target.wrist.clone().sub(target.elbow));
      const palmTurn = identity.clone().slerp(turn, 0.59).premultiply(wristYaw);
      const corrected = wrist.clone().lerp(pointerWorld.clone().sub(posedOffset.clone().applyQuaternion(palmTurn)),
        weightOnPointer);
      goal = goal.lerp(corrected, 0.65);
      target = solveArm(shoulder, elbow, wrist, goal);
    }
    const upperTurn = align(elbow.clone().sub(shoulder), target.elbow.clone().sub(shoulder));
    const foreTurn = align(wrist.clone().sub(elbow), target.wrist.clone().sub(target.elbow));
    movePart(parts.HUMERUS_R, shoulder, upperTurn);
    movePart(parts.RADIUS_R, elbow, foreTurn, target.elbow);
    movePart(parts.ULNA_R, elbow, foreTurn, target.elbow);
    const palmTurn = identity.clone().slerp(foreTurn, 0.59).premultiply(wristYaw);
    movePart(hands[0].palm, wrist, palmTurn, target.wrist);
    poseDigits(hands[0], extension * 1.7);
    poseDigits(hands[1], extension);
  }

  return {
    setAim, update, release,
    setHeld(value) {
      held = value;
      if (held) edgeReturn = null;
    },
    nudge: (x, y) => setAim(input.x + x, input.y + y),
    get active() {
      const engaged = hovering || held;
      const target = engaged ? destination : neutral;
      return edgeReturn !== null || pressure !== Number(held) || Math.abs(tracking - Number(engaged)) > 0.0001
        || aim.distanceToSquared(target) > 0.000001 || gaze.distanceToSquared(gazeTarget) > 0.000001;
    },
  };
}
