// Original synthesized ambience from noise, filters and a small set of tones.
function makeOceanBuffer(context) {
  const frames = context.sampleRate * 12;
  const buffer = context.createBuffer(2, frames, context.sampleRate);
  let seed = 11029;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296 * 2 - 1;
  };
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const data = buffer.getChannelData(channel);
    let rolling = 0;
    for (let i = 0; i < frames; i++) {
      const raw = random();
      rolling = .975 * rolling + .12 * raw;
      const t = i / frames * Math.PI * 2;
      const swell = .54 + .28 * Math.sin(2 * t + .26 * channel) + .12 * Math.sin(5 * t + .51);
      const seam = Math.min(1, i / 1800, (frames - 1 - i) / 1800);
      data[i] = (rolling * .70 + raw * .14) * swell * Math.max(0, seam);
    }
  }
  return buffer;
}

function reverseOceanBuffer(context, original) {
  const buffer = context.createBuffer(original.numberOfChannels, original.length, original.sampleRate);
  for (let channel = 0; channel < original.numberOfChannels; channel++) {
    buffer.copyToChannel(original.getChannelData(channel), channel);
    buffer.getChannelData(channel).reverse();
  }
  return buffer;
}

export function createDiveSound(AudioEngine) {
  const context = new AudioEngine();
  const master = context.createGain();
  master.gain.value = 0;
  master.connect(context.destination);
  const air = context.createBiquadFilter();
  air.type = 'bandpass';
  air.frequency.value = 1070;
  air.Q.value = .43;
  const depth = context.createBiquadFilter();
  depth.type = 'lowpass';
  depth.frequency.value = 215;
  const surfaceLevel = context.createGain();
  const depthLevel = context.createGain();
  const ambience = context.createGain();
  ambience.connect(master);
  const ocean = context.createBufferSource();
  ocean.buffer = makeOceanBuffer(context);
  ocean.loop = true;
  ocean.connect(air).connect(surfaceLevel).connect(ambience);
  ocean.connect(depth).connect(depthLevel).connect(ambience);
  const oceanStart = context.currentTime;
  ocean.start(oceanStart);

  let reversedOcean;
  let timeCue;

  function releaseTimeCue(now) {
    if (!timeCue) return;
    timeCue.level.gain.cancelScheduledValues(now);
    timeCue.level.gain.setTargetAtTime(0, now, .015);
    timeCue.source.stop(now + .07);
    timeCue = undefined;
  }

  function restoreAmbience(now) {
    ambience.gain.cancelScheduledValues(now);
    ambience.gain.setTargetAtTime(1, now, .04);
  }

  return {
    async enable(value) {
      const now = context.currentTime;
      master.gain.setTargetAtTime(value ? .66 : 0, now, .055);
      if (!value) {
        releaseTimeCue(now);
        restoreAmbience(now);
      }
      if (value) await context.resume();
      return context.state === 'running';
    },
    setDepth(amount) {
      const now = context.currentTime;
      air.frequency.setTargetAtTime(1070 - 760 * amount, now, .12);
      surfaceLevel.gain.setTargetAtTime(.28 * (1 - amount) + .025, now, .11);
      depthLevel.gain.setTargetAtTime(.056 + .25 * amount, now, .17);
    },
    shiftTime(forward, duration) {
      if (context.state !== 'running') return;
      const start = context.currentTime;
      releaseTimeCue(start);
      const source = context.createBufferSource();
      const tone = context.createBiquadFilter();
      const level = context.createGain();
      const end = start + duration;
      const fastTime = start + duration * (forward ? .73 : .31);
      let offset = 1.35;
      tone.type = 'bandpass';
      if (!forward) {
        const original = ocean.buffer;
        reversedOcean ??= reverseOceanBuffer(context, original);
        // Start at the sample the ambience is currently playing, then run back through it.
        const frame = Math.floor((start - oceanStart) * original.sampleRate) % original.length;
        offset = (original.length - 1 - frame) / original.sampleRate;
      }
      source.buffer = forward ? ocean.buffer : reversedOcean;
      source.loop = true;
      source.playbackRate.setValueAtTime(forward ? .86 : 1.18, start);
      source.playbackRate.exponentialRampToValueAtTime(forward ? 7.4 : 6.2, fastTime);
      source.playbackRate.exponentialRampToValueAtTime(forward ? 1.05 : 1.4, end);
      tone.Q.value = .6;
      tone.frequency.setValueAtTime(forward ? 730 : 970, start);
      tone.frequency.exponentialRampToValueAtTime(forward ? 2090 : 2310, fastTime);
      tone.frequency.exponentialRampToValueAtTime(950, end);
      level.gain.setValueAtTime(0, start);
      level.gain.linearRampToValueAtTime(.68, start + .14);
      level.gain.setValueAtTime(.68, end - .28);
      level.gain.linearRampToValueAtTime(0, end);
      ambience.gain.cancelScheduledValues(start);
      ambience.gain.setTargetAtTime(.24, start, .055);
      ambience.gain.setTargetAtTime(1, end - .21, .065);
      source.connect(tone).connect(level).connect(master);
      source.start(start, offset);
      source.stop(end);
      timeCue = { source, level };
      source.onended = () => {
        source.disconnect();
        tone.disconnect();
        level.disconnect();
        if (timeCue?.source === source) timeCue = undefined;
      };
    },
    crossSurface(entering) {
      if (context.state !== 'running') return;
      const start = context.currentTime;
      const wash = context.createBufferSource();
      wash.buffer = ocean.buffer;
      const filter = context.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.value = .62;
      filter.frequency.setValueAtTime(entering ? 1250 : 240, start);
      filter.frequency.exponentialRampToValueAtTime(entering ? 170 : 980, start + .65);
      const washLevel = context.createGain();
      washLevel.gain.setValueAtTime(.001, start);
      washLevel.gain.exponentialRampToValueAtTime(.66, start + .055);
      washLevel.gain.exponentialRampToValueAtTime(.001, start + .86);
      wash.connect(filter).connect(washLevel).connect(master);
      wash.start(start, 1.3, .9);

      const pressure = context.createOscillator();
      const pressureLevel = context.createGain();
      pressure.type = 'sine';
      pressure.frequency.setValueAtTime(entering ? 96 : 47, start);
      pressure.frequency.exponentialRampToValueAtTime(entering ? 43 : 81, start + .52);
      pressureLevel.gain.setValueAtTime(.001, start);
      pressureLevel.gain.exponentialRampToValueAtTime(.10, start + .075);
      pressureLevel.gain.exponentialRampToValueAtTime(.001, start + .73);
      pressure.connect(pressureLevel).connect(master);
      pressure.start(start);
      pressure.stop(start + .8);
    },
    suspend() {
      const now = context.currentTime;
      releaseTimeCue(now);
      restoreAmbience(now);
      return context.suspend();
    },
    resume() { return context.resume(); },
  };
}
