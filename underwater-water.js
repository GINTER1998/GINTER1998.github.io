// The near plane and the submerged rays query the same wave textures as the ocean mesh.
export const diveOptics = /* wgsl */ `
@group(0) @binding(4) var<uniform> F: Frame;
@group(0) @binding(5) var diveWaves: texture_2d_array<f32>;
@group(0) @binding(6) var diveSlopes: texture_2d_array<f32>;
@group(0) @binding(7) var waveSampler: sampler;
@group(0) @binding(8) var diveSky: texture_cube<f32>;

fn waterHeight(xz: vec2f, lod: f32) -> f32 {
  var height = 0.0;
  for (var i = 0u; i < 5u; i++) {
    let uv = xz * F.cascInvL[i >> 2u][i & 3u];
    height += textureSampleLevel(diveWaves, waveSampler, uv, i, lod).y;
  }
  return height;
}

fn waterNormal(xz: vec2f, distance: f32) -> vec3f {
  var slope = vec2f(0.0);
  for (var i = 0u; i < 5u; i++) {
    let uv = xz * F.cascInvL[i >> 2u][i & 3u];
    let lod = log2(1.0 + distance * 0.17 * f32(i));
    slope += textureSampleLevel(diveSlopes, waveSampler, uv, i, lod).xy;
  }
  return normalize(vec3f(-slope.x, 1.0, -slope.y));
}

fn cameraRay(uv: vec2f) -> vec3f {
  let ndc = vec2f(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0);
  return normalize(F.camFwd.xyz + F.camRight.xyz * ndc.x + F.camUp.xyz * ndc.y);
}

fn diveLens(uv: vec2f) -> vec4f {
  if (U.dive.x > 0.57) { return vec4f(0.0, 0.0, 1.0, 0.0); }
  // A finite camera port gives a brief image above and below the wave on the same frame.
  let centre = F.camPos.xyz + F.camFwd.xyz * 0.40;
  let lens = centre + F.camRight.xyz * ((uv.x - 0.5) * 0.91)
    + F.camUp.xyz * ((0.5 - uv.y) * 1.05);
  let gap = waterHeight(lens.xz, 0.75) - lens.y;
  let wet = smoothstep(-0.018, 0.021, gap);
  let film = exp(-abs(gap) * 59.0);
  let ripple = sin(uv.x * 20.0 + F.camPos.w * 3.9);
  return vec4f(vec2f(ripple * 0.0038, -0.0045) * film, wet, film);
}

fn hash2(p: vec2f) -> f32 {
  let q = fract(vec3f(p.xyx) * 0.1031);
  let r = q + dot(q, q.yzx + 33.33);
  return fract((r.x + r.y) * r.z);
}

fn noise(p: vec2f) -> f32 {
  let cell = floor(p);
  let f = fract(p);
  let w = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash2(cell), hash2(cell + vec2f(1.0, 0.0)), w.x),
    mix(hash2(cell + vec2f(0.0, 1.0)), hash2(cell + 1.0), w.x), w.y);
}

fn refractingSlopes(p: vec2f, blur: f32) -> vec2f {
  let swell = textureSampleLevel(diveSlopes, waveSampler, p * F.cascInvL[0].w, 3, blur).xy;
  let chop = textureSampleLevel(diveSlopes, waveSampler, p * F.cascInvL[1].x, 4, blur + 1.1).xy;
  return swell + chop * 0.58;
}

fn underwaterVolume(uv: vec2f) -> vec3f {
  let night = U.dive.w;
  let ray = cameraRay(uv);
  let origin = vec3f(F.camPos.x, min(F.camPos.y, -0.13), F.camPos.z);
  let depth = -origin.y;
  let time = F.camPos.w;
  let light = -refract(-F.sunDir.xyz, vec3f(0.0, 1.0, 0.0), 1.0 / 1.333);
  let up = smoothstep(-0.78, 0.75, ray.y);
  let path = 7.5 + up * 7.0;
  let medium = origin + ray * path * 0.6;
  let lightEntry = medium.xz - light.xz * min(medium.y, 0.0) / light.y;
  let surfaceSlope = refractingSlopes(lightEntry, 2.0);
  let waveNormal = normalize(vec3f(-surfaceSlope.x, 1.0, -surfaceSlope.y));
  let bendingLight = -refract(-F.sunDir.xyz, waveNormal, 1.0 / 1.333);
  let sunAxis = max(0.0, dot(ray, bendingLight));
  let sunlight = mix(vec3f(0.27, 0.61, 0.63), vec3f(0.60, 0.331, 0.156), night);
  let waterGrade = mix(vec3f(1.0), vec3f(0.23, 0.165, 0.18), night);
  let lightEnergy = mix(1.0, 0.26, night);
  let perpendicular = normalize(vec2f(light.z, -light.x));
  let entry = vec2f(dot(lightEntry, perpendicular), dot(lightEntry, normalize(light.xz)));
  let shifted = entry + surfaceSlope * 3.1;
  let scattered = noise(shifted * vec2f(0.76, 0.32) + vec2f(0.09, -0.10) * time);
  let shaft = smoothstep(0.24, 0.90, scattered + 0.18 * noise(shifted * vec2f(1.6, 0.81) - time * 0.094));
  let glow = pow(sunAxis, mix(7.0, 15.0, night)) * (0.17 + shaft * 0.83) * exp(-depth * mix(0.17, 0.38, night));
  let nightTransmission = night * exp(-depth * 0.22);
  let nightShaft = pow(sunAxis, 5.8) * pow(shaft, 1.35) * smoothstep(-0.16, 0.43, ray.y);
  let nearWater = mix(vec3f(0.046, 0.306, 0.388), vec3f(0.005, 0.036, 0.047), night);
  let deepWater = mix(vec3f(0.019, 0.138, 0.207), vec3f(0.002, 0.013, 0.019), night);
  let density = exp(-(depth + (1.0 - up) * 4.2) * 0.11);
  let shallowScatter = vec3f(0.015, 0.106, 0.138) * waterGrade * exp(-depth * 0.58);
  var col = mix(deepWater, nearWater, density * (0.29 + up * 0.71)) + shallowScatter;
  col += sunlight * glow * lightEnergy * mix(0.27, 0.69, smoothstep(-0.20, 0.48, ray.y));
  col += vec3f(0.066, 0.185, 0.28) * nightShaft * nightTransmission;

  if (ray.y > 0.03) {
    // The normal used for both Snell's window and total internal reflection comes from the live waves.
    let invY = 1.0 / max(ray.y, 0.045);
    var distance = depth * invY;
    for (var i = 0; i < 2; i++) {
      let hit = origin + ray * distance;
      let height = waterHeight(hit.xz, min(distance * 0.073, 4.0));
      distance = mix(distance, clamp((height - origin.y) * invY, 0.04, 100.0), 0.57);
    }
    let hit = origin + ray * distance;
    let n = waterNormal(hit.xz, distance);
    let cosI = clamp(dot(ray, n), 0.0, 1.0);
    let skyDir = refract(ray, -n, 1.333);
    let window = smoothstep(0.645, 0.728, cosI) * (1.0 - pow(1.0 - cosI, 5.0));
    let sky = textureSampleLevel(diveSky, samp, normalize(skyDir + vec3f(0.0, 0.0001, 0.0)), 1.2).rgb;
    let dimSky = sky / (1.6 + sky);
    let sunHit = max(0.0, dot(ray, -refract(-F.sunDir.xyz, n, 1.0 / 1.333)));
    let hotSpot = pow(sunHit, 18.0) * 0.30 + pow(sunHit, 107.0) * 0.67;
    let refractedSun = max(0.0, dot(skyDir, F.sunDir.xyz));
    let sunGlints = pow(refractedSun, 13.0) * 0.23 + pow(refractedSun, 96.0) * 0.51;
    let downRay = reflect(ray, n);
    let fall = smoothstep(-0.95, -0.015, downRay.y);
    let waveSheen = 0.48 + 0.66 * smoothstep(-0.25, 0.25, dot(n.xz, light.xz));
    let folds = smoothstep(-0.15, 0.19, dot(n.xz, perpendicular));
    let reflected = mix(deepWater, nearWater, (0.31 + fall * 0.61) * waveSheen)
      + vec3f(0.012, 0.043, 0.060) * folds * waveSheen * waterGrade
      + vec3f(0.017, 0.056, 0.084) * folds * waveSheen * nightTransmission;
    let tint = vec3f(0.61, 0.91, 0.94) * waterGrade;
    let illuminated = dimSky * tint + sunlight * (hotSpot * 0.66 + sunGlints) * lightEnergy;
    let throughWater = exp(-distance * vec3f(0.065, 0.027, 0.022));
    let surface = mix(reflected + sunlight * hotSpot * 0.40 * lightEnergy, illuminated, window);
    let visibility = smoothstep(0.03, 0.17, ray.y) * throughWater;
    col = mix(col, surface, visibility);
  }

  let lensDistance = length((uv - vec2f(0.50, 0.38)) * vec2f(1.48, 1.03));
  let vignette = 1.0 - smoothstep(0.16, 0.97, lensDistance) * mix(0.46, 0.23, night);
  col += vec3f(0.019, 0.081, 0.113) * vignette * (1.0 - night) * exp(-depth * 0.13);
  col *= vignette;

  let deepening = smoothstep(0.58, 0.99, U.dive.x);
  col *= exp(-deepening * mix(2.03, 2.40, night));
  return col;
}

fn diveColor(scene: vec3f, uv: vec2f, pixel: vec2f, wet: f32, film: f32) -> vec3f {
  var result = scene;
  if (wet > 0.001) {
    result = mix(scene, underwaterVolume(uv), wet);
  }
  let gleam = film * (0.006 + 0.035 * dot(scene, vec3f(0.25, 0.6, 0.15)));
  result += gleam * mix(vec3f(0.74, 0.92, 1.0), vec3f(0.94, 0.79, 0.66), U.dive.w);
  let dither = fract(52.9829189 * fract(dot(pixel, vec2f(0.06711056, 0.00583715)))) - 0.5;
  let ditherWeight = wet * smoothstep(0.0, 0.010, max(max(result.r, result.g), result.b));
  return clamp(result + dither * ditherWeight / 255.0, vec3f(0.0), vec3f(1.0));
}
`;
