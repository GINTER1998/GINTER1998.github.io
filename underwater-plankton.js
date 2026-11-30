const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

function makeOrganism(color, rim, sharpness) {
  const sprite = document.createElement('canvas');
  sprite.width = 44;
  sprite.height = 26;
  const brush = sprite.getContext('2d');
  brush.translate(22, 13);

  brush.save();
  brush.scale(1, .79 - sharpness * .29);
  const halo = brush.createRadialGradient(0, 0, 1, 0, 0, 20);
  halo.addColorStop(0, rim);
  halo.addColorStop(1 - sharpness * .22, 'transparent');
  brush.fillStyle = halo;
  brush.fillRect(-20, -20, 40, 40);
  brush.restore();

  brush.globalAlpha = sharpness;
  brush.fillStyle = color;
  brush.beginPath();
  brush.moveTo(-12, 3);
  brush.bezierCurveTo(-8, -2, -2, -4, 7, -3);
  brush.bezierCurveTo(17, -2, 10, 3, 4, 3);
  brush.bezierCurveTo(-3, 2, -8, 3, -12, 3);
  brush.fill();
  return sprite;
}

// A stroke transfers momentum to organisms already in the water. The vortex pair carries
// the middle of the wake forward and curls the outer edges back against the stroke.
export function createPlankton(canvas) {
  const context = canvas.getContext('2d');
  if (!context) return null;

  const bodies = [
    makeOrganism('#b8edff', '#3ba9ef36', .98),
    makeOrganism('#77c6ff', '#308efa50', .79),
    makeOrganism('#76cbff', '#2a9dfab0', .24),
    makeOrganism('#657aff', '#2665e5a4', .06),
    makeOrganism('#8edaff', '#2f9de861', .55),
  ];
  const organisms = [];
  const active = new Set();
  const vortices = [];
  let previous;
  let travelled = 0;
  let width = 0;
  let height = 0;
  let frame = 0;
  let lastFrame = 0;

  function fit(bounds) {
    if (width === bounds.width && height === bounds.height) return;
    width = bounds.width;
    height = bounds.height;
    const scale = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    context.setTransform(scale, 0, 0, scale, 0, 0);
    active.clear();
    organisms.length = 0;
    vortices.length = 0;

    const step = Math.max(18, Math.sqrt(width * height / 1350));
    for (let y = 0; y < height; y += step) {
      for (let x = 0; x < width; x += step) {
        const depth = Math.random() ** 1.45;
        organisms.push({
          x: x + Math.random() * step,
          y: y + Math.random() * step,
          vx: 0,
          vy: 0,
          energy: 0,
          size: 3.1 + 13.6 * depth,
          aspect: .43 + .35 * Math.random(),
          mobility: .34 + 1.10 * Math.random(),
          drag: 1.45 + 2.5 * Math.random(),
          decay: 1.95 + 1.44 * Math.random(),
          brightness: .55 + .33 * Math.random(),
          sprite: bodies[Math.floor(Math.random() * bodies.length)],
        });
      }
    }
  }

  function advect(now) {
    const dt = clamp((now - lastFrame) / 1000, 0, .04);
    lastFrame = now;
    context.clearRect(0, 0, width, height);

    for (let i = vortices.length - 1; i >= 0; i--) {
      const vortex = vortices[i];
      if (now - vortex.started > 1220) {
        vortices.splice(i, 1);
        continue;
      }
      vortex.x += vortex.vx * dt;
      vortex.y += vortex.vy * dt;
      vortex.angular *= Math.exp(-2.05 * dt);
    }

    for (const cell of active) {
      let flowX = 0;
      let flowY = 0;
      for (const vortex of vortices) {
        const dx = cell.x - vortex.x;
        const dy = cell.y - vortex.y;
        const radius = (dx * dx + dy * dy) / vortex.radiusSquared;
        if (radius >= 3) continue;
        const spin = Math.exp(-radius) * vortex.angular * (.62 + cell.mobility * .38);
        flowX -= dy * spin;
        flowY += dx * spin;
      }

      const vx = cell.vx + flowX;
      const vy = cell.vy + flowY;
      cell.x += vx * dt;
      cell.y += vy * dt;
      const drag = Math.exp(-cell.drag * dt);
      cell.vx *= drag;
      cell.vy *= drag;
      cell.energy *= Math.exp(-cell.decay * dt);
      if (cell.energy < .022 || cell.x < -14 || cell.x > width + 14 || cell.y < -14 || cell.y > height + 14) {
        active.delete(cell);
        cell.x = (cell.x + width) % width;
        cell.y = (cell.y + height) % height;
        cell.vx = 0;
        cell.vy = 0;
        cell.energy = 0;
        continue;
      }

      const glow = clamp((now - cell.started - 14) / 96, 0, 1);
      context.globalAlpha = glow * cell.energy ** .8 * cell.brightness;
      context.save();
      context.translate(cell.x, cell.y);
      context.rotate(Math.atan2(vy, vx));
      const thickness = cell.aspect * cell.size;
      context.drawImage(cell.sprite, -cell.size * .5, -thickness * .5, cell.size, thickness);
      context.restore();
    }

    context.globalAlpha = 1;
    frame = active.size ? requestAnimationFrame(advect) : 0;
  }

  function disturb(cell, vx, vy, amount, now) {
    const coupling = .25 + .67 * amount;
    cell.vx += (vx * cell.mobility - cell.vx) * coupling;
    cell.vy += (vy * cell.mobility - cell.vy) * coupling;
    cell.energy = Math.max(cell.energy, .16 + amount * .72);
    if (!active.has(cell)) {
      cell.started = now;
      active.add(cell);
    }
    if (!frame) {
      lastFrame = now;
      frame = requestAnimationFrame(advect);
    }
  }

  function shedVortices(x, y, tx, ty, reach, shear, speed, now) {
    const offset = reach * .50;
    const current = Math.min(51, speed * .13);
    for (const side of [-1, 1]) {
      vortices.push({
        x: x - ty * offset * side,
        y: y + tx * offset * side,
        vx: tx * current,
        vy: ty * current,
        angular: side * (7.4 + shear * 13.4),
        radiusSquared: (reach * .58) ** 2,
        started: now,
      });
    }
    if (vortices.length > 12) vortices.splice(0, 2);
  }

  function separateStroke() {
    previous = undefined;
    travelled = 0;
  }

  function stir(clientX, clientY, now) {
    const bounds = canvas.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    const x = clientX - bounds.left;
    const y = clientY - bounds.top;
    const from = previous;
    previous = { x, y, time: now };
    if (!from || now - from.time > 145) {
      travelled = 0;
      return;
    }

    const dx = x - from.x;
    const dy = y - from.y;
    const distance = Math.hypot(dx, dy);
    const speed = 1000 * distance / Math.max(8, now - from.time);
    if (speed < 23) return;
    fit(bounds);

    const tx = dx / distance;
    const ty = dy / distance;
    const shear = clamp((speed - 90) / 820, 0, 1);
    const reach = 24 + shear * 41;
    const sweep = Math.min(distance, 135);
    const startX = x - tx * sweep;
    const startY = y - ty * sweep;
    const momentum = Math.min(232, speed * .46);
    const displacement = Math.min(1, distance / 9);
    travelled += sweep;
    if (shear > .14 && travelled >= 54) {
      travelled %= 54;
      shedVortices(x - tx * sweep * .46, y - ty * sweep * .46, tx, ty, reach, shear, speed, now);
    }

    for (const cell of organisms) {
      const along = clamp((cell.x - startX) * tx + (cell.y - startY) * ty, 0, sweep);
      const ox = cell.x - startX - tx * along;
      const oy = cell.y - startY - ty * along;
      const weight = 1 - (ox * ox + oy * oy) / (reach * reach);
      const amount = weight * displacement * (.39 + .61 * shear);
      if (amount < .071) continue;
      const push = momentum * (.30 + weight * .70);
      disturb(cell, tx * push + ox * shear, ty * push + oy * shear, amount, now);
    }
  }

  return {
    stir,
    separateStroke,
    touch(clientX, clientY, now) {
      const bounds = canvas.getBoundingClientRect();
      if (!bounds.width || !bounds.height) return;
      fit(bounds);
      const x = clientX - bounds.left;
      const y = clientY - bounds.top;
      for (const cell of organisms) {
        const dx = cell.x - x;
        const dy = cell.y - y;
        const amount = 1 - (dx * dx + dy * dy) / 1600;
        if (amount > .2) disturb(cell, dx * 1.4, dy * 1.4, amount * .65, now);
      }
    },
    clear() {
      if (frame) {
        cancelAnimationFrame(frame);
        context.clearRect(0, 0, width, height);
      }
      frame = 0;
      for (const cell of active) {
        cell.vx = 0;
        cell.vy = 0;
        cell.energy = 0;
      }
      active.clear();
      vortices.length = 0;
      separateStroke();
    },
  };
}
