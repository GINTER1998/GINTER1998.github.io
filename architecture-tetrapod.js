import { loadTetrapodMesh, tetrapodAxes, tetrapodDistanceSize } from './tetrapod-geometry.js?v=hd';
import { blockCapacity, createBlockMotion, tetrapodMaterials } from './tetrapod-motion.js?v=double-sweeps';

const motionPreference = matchMedia('(prefers-reduced-motion: reduce)');
const reflectionSlots = 4;

const vertex = `#version 300 es
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in mat4 instance;
layout(location=6) in vec3 instanceMaterial;
uniform mat4 view;
uniform mat4 lightView;
uniform vec3 cameraPosition;
uniform float rearLightPower;
uniform highp int materialPass;
uniform vec4 reflectorCenters[${blockCapacity}];
uniform vec3 reflectorArms[${blockCapacity * 4}];
uniform vec3 reflectorColors[${blockCapacity}];
uniform ivec4 closestReflectors[${blockCapacity}];
uniform vec4 reflectorWeights[${blockCapacity}];
out vec3 world;
out vec3 local;
out vec3 localNormal;
out vec3 worldNormal;
out vec4 shadowPosition;
out vec3 neighboringReflection;
flat out vec3 blockInfo;
flat out mat3 worldFromLocal;
float reflectedArm(vec3 receiver, vec3 center, vec3 tip, vec3 ray, float scale) {
  vec3 root = mix(center, tip, 0.27);
  vec3 arm = tip - root;
  vec3 start = root - receiver;
  vec3 across = arm - ray * dot(arm, ray);
  float parallelBlend = 0.012 * dot(arm, arm);
  float alongArm = clamp((0.5 * parallelBlend - dot(start, across)) / (dot(across, across) + parallelBlend), 0.0, 1.0);
  vec3 closest = start + arm * alongArm;
  float distance = dot(closest, ray);
  float gap = length(closest - ray * distance);
  float radius = mix(0.52, 0.30, alongArm) * scale;
  float softness = 0.14 * scale + 0.06 * max(distance, 0.0);
  return (1.0 - smoothstep(radius * 0.62, radius + softness, gap))
    * smoothstep(0.06, 0.22, distance) * (1.0 - smoothstep(2.9, 4.2, distance))
    / (1.0 + 0.20 * distance * distance);
}
vec3 neighborReflection(vec3 receiver, vec3 ray, int block) {
  // Soft reflections from nearby models can be interpolated between vertices.
  ivec4 neighbors = closestReflectors[block];
  vec4 weights = reflectorWeights[block];
  vec3 color = vec3(0.0);
  float coverage = 0.0;
  for (int i = 0; i < ${reflectionSlots}; i++) {
    if (weights[i] <= 0.0) continue;
    int id = neighbors[i];
    vec4 reflector = reflectorCenters[id];
    vec3 delta = reflector.xyz - receiver;
    float forward = dot(ray, delta);
    // Enclose the entire soft reflection of an arm so the fast ray test cannot clip a highlight.
    float radius = reflector.w * 1.73 + 0.28;
    vec3 offset = delta - max(forward, 0.0) * ray;
    if (forward <= -radius || forward >= 4.2 + radius || dot(offset, offset) >= radius * radius) continue;
    float amount = 0.0;
    for (int arm = 0; arm < 4; arm++) {
      amount = max(amount, reflectedArm(receiver, reflector.xyz, reflectorArms[id * 4 + arm], ray, reflector.w));
    }
    amount *= weights[i];
    color += reflectorColors[id] * amount;
    coverage += amount;
  }
  return color * (rearLightPower / max(1.0, coverage));
}
void main() {
  vec4 point = instance * vec4(position, 1.0);
  world = point.xyz;
  local = position;
  localNormal = normal;
  worldNormal = normalize(mat3(instance) * normal);
  shadowPosition = lightView * point;
  blockInfo = instanceMaterial;
  worldFromLocal = mat3(instance);
  neighboringReflection = vec3(0.0);
  if (materialPass != ${tetrapodMaterials.concrete} && rearLightPower > 0.0) {
    vec3 ray = reflect(normalize(world - cameraPosition), worldNormal);
    neighboringReflection = neighborReflection(world, ray, int(instanceMaterial.y));
  }
  gl_Position = view * point;
}`;

const depthVertex = `#version 300 es
layout(location=0) in vec3 position;
layout(location=2) in mat4 instance;
uniform mat4 depthView;
void main() {
  gl_Position = depthView * instance * vec4(position, 1.0);
}
`;
const depthFragment = `#version 300 es
precision highp float;
void main() {}
`;

const backdropVertex = `#version 300 es
out vec2 uv;
void main() {
  uv = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(uv * 2.0 - 1.0, 1.0, 1.0);
}
`;
const backdropColor = `
vec3 exposedBackdrop(vec2 uv, float rearPower) {
  vec2 p = (uv - vec2(0.61, 0.57)) * vec2(2.3, 2.65);
  float glow = exp(-1.7 * dot(p, p)) * pow(rearPower, 1.0 / 2.2);
  float bounce = pow(rearPower * rearPower, 1.0 / 2.2);
  return vec3(0.039, 0.077, 0.083) * glow + vec3(0.012, 0.018, 0.020) * bounce;
}
`;
const backdropFragment = `#version 300 es
precision highp float;
in vec2 uv;
uniform float rearLightPower;
out vec4 color;
${backdropColor}
void main() {
  vec2 pixel = floor(gl_FragCoord.xy);
  float threshold = fract(52.9829189 * fract(dot(pixel, vec2(0.06711056, 0.00583715))));
  // Distribute 8-bit rounding across neighboring pixels while keeping the opening black.
  float dither = (threshold - 0.5) * smoothstep(0.0, 0.007, rearLightPower) / 255.0;
  color = vec4(exposedBackdrop(uv, rearLightPower) + dither, 1.0);
}
`;

const fragment = `#version 300 es
precision highp float;
precision highp sampler3D;
in vec3 world;
in vec3 local;
in vec3 localNormal;
in vec3 worldNormal;
in vec4 shadowPosition;
in vec3 neighboringReflection;
flat in vec3 blockInfo;
flat in mat3 worldFromLocal;
uniform sampler2D concreteMap;
uniform sampler2D sceneBehind;
uniform sampler3D solid;
uniform vec3 solidTiles;
uniform float solidTileSize;
uniform highp sampler2DShadow shadowMap;
uniform highp sampler2DShadow sceneDepth;
uniform vec3 lightDirection, cameraPosition;
uniform mat4 view;
uniform vec2 viewport;
uniform float inkTime;
uniform float rearLightPower;
uniform bool polishedGlass;
uniform highp int materialPass;
out vec4 color;
${backdropColor}

const vec3 rearTint = vec3(0.83, 1.04, 1.08);
const float rearDepth = 11.5;
const float rearHeight = 3.2;
const vec2 rearRadius = vec2(11.4, 7.5);
const float fillStrength = 0.011;

float hash(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}
float stone(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x),
        mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
    mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
        mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
vec4 castSurface(vec3 point, vec3 n) {
  vec3 weights = pow(abs(n), vec3(5.0));
  weights /= max(dot(weights, vec3(1.0)), 0.001);
  const vec2 tile = vec2(1.0, 2.0);
  return texture(concreteMap, point.yz * tile) * weights.x
    + texture(concreteMap, point.zx * tile) * weights.y
    + texture(concreteMap, point.xy * tile) * weights.z;
}
float rearVisibility() {
  vec3 p = shadowPosition.xyz / shadowPosition.w * 0.5 + 0.5;
  vec2 pixel = 1.0 / vec2(textureSize(shadowMap, 0));
  const vec2 taps[7] = vec2[7](
    vec2(0.0), vec2(-0.93,-0.3), vec2(0.79,-0.51), vec2(-0.48,0.90),
    vec2(0.51,0.72), vec2(-0.16,-0.96), vec2(0.35,0.08)
  );
  float light = 0.0;
  for (int i = 0; i < 7; i++) {
    light += texture(shadowMap, vec3(p.xy + taps[i] * pixel * 9.0, p.z - 0.0010));
  }
  return light / 7.0;
}
vec3 bumpNormal(vec3 n, float height) {
  vec3 px = dFdx(world), py = dFdy(world);
  vec3 dx = cross(py, n), dy = cross(n, px);
  float determinant = dot(px, dx);
  vec3 slope = dFdx(height) * dx + dFdy(height) * dy;
  return normalize(max(abs(determinant), 0.000001) * n - sign(determinant) * slope * 0.015);
}
float vignette(vec2 uv) {
  return 1.0 - 0.28 * smoothstep(0.10, 0.68, length(uv - 0.5));
}

// Signed distances baked from the same mesh that supplies the visible front faces.
float solidDistance(vec3 point) {
  vec3 uv = point / 3.3 + 0.5;
  if (solidTiles.x > 1.0) {
    vec3 tile = vec3(mod(blockInfo.z, solidTiles.x), floor(blockInfo.z / solidTiles.x), 0.0);
    float inset = 0.5 / solidTileSize;
    uv = (tile + clamp(uv, inset, 1.0 - inset)) / solidTiles;
  }
  return (texture(solid, uv).r - 0.5) * 0.48;
}
vec3 surfaceNormal(vec3 point, float spacing) {
  vec2 epsilon = vec2(spacing, 0.0);
  vec3 gradient = vec3(
    solidDistance(point + epsilon.xyy) - solidDistance(point - epsilon.xyy),
    solidDistance(point + epsilon.yxy) - solidDistance(point - epsilon.yxy),
    solidDistance(point + epsilon.yyx) - solidDistance(point - epsilon.yyx)
  );
  return length(gradient) > 0.001 ? normalize(gradient) : normalize(point);
}
float distanceToExit(vec3 point, vec3 ray) {
  float travel = 0.032;
  float lastTravel = 0.0, lastGap = -0.020;
  for (int i = 0; i < 21; i++) {
    float gap = solidDistance(point + ray * travel);
    if (gap >= -0.003) {
      return max(0.023, mix(lastTravel, travel, clamp(-lastGap / max(0.001, gap - lastGap), 0.0, 1.0)));
    }
    lastTravel = travel;
    lastGap = gap;
    travel += clamp(-gap * 0.92, 0.017, 0.21);
  }
  return travel;
}
float inkDensity(vec3 point, float seed) {
  vec3 phase = vec3(seed * 0.81, seed * 1.7, seed * 0.23);
  vec3 drift = vec3(0.009, -0.011, 0.006) * inkTime;
  vec3 flow = point * 1.63 + phase + drift;
  float curl = stone(flow.yzx) - 0.5;
  float bloom = smoothstep(0.20, 0.90, stone(flow * vec3(1.18, 0.89, 1.12) + vec3(curl, -curl, curl * 0.4) * 0.32));
  return exp(-0.55 * dot(point, point)) * bloom * 0.77;
}
float integratedInk(vec3 from, vec3 ray, float distance, float seed) {
  float sum = 0.0;
  for (int i = 0; i < 6; i++) {
    sum += inkDensity(from + ray * (float(i) + 0.5) * distance / 6.0, seed);
  }
  return sum * distance / 6.0;
}
vec3 sceneLinear(vec3 captured, vec2 target) {
  vec3 linear = pow(captured, vec3(2.2));
  return linear / ((1.0 - 0.32 * linear) * vignette(target));
}
vec3 refractionSample(vec2 target, float frost) {
  target = clamp(target, 0.0, 1.0);
  vec2 blur = (0.75 + frost * 4.2) / viewport;
  vec3 captured = texture(sceneBehind, target).rgb * 0.28;
  captured += texture(sceneBehind, target + blur * vec2(0.92, 0.38)).rgb * 0.18;
  captured += texture(sceneBehind, target + blur * vec2(-0.35, 0.94)).rgb * 0.18;
  captured += texture(sceneBehind, target - blur * vec2(0.92, 0.38)).rgb * 0.18;
  captured += texture(sceneBehind, target - blur * vec2(-0.35, 0.94)).rgb * 0.18;
  return sceneLinear(captured, target);
}
// These directions all sample one area light centered on the camera's axis behind the scene.
vec2 rearPanelHit(vec3 point, vec3 ray, float alignment) {
  float distance = (rearDepth - dot(point, lightDirection)) / max(0.07, alignment);
  vec3 hit = point + ray * distance;
  vec3 right = normalize(cross(lightDirection, vec3(0.0, 1.0, 0.0)));
  return vec2(dot(hit, right), hit.y - rearHeight) / rearRadius;
}
float rearPanel(vec3 point, vec3 ray) {
  float alignment = dot(ray, lightDirection);
  vec2 p = rearPanelHit(point, ray, alignment);
  return (1.0 - smoothstep(0.12, 1.0, dot(p, p))) * smoothstep(0.0, 0.30, alignment);
}
vec3 rearCenter() {
  return lightDirection * rearDepth + vec3(0.0, rearHeight, 0.0);
}
vec3 rightFillDirection() {
  vec3 right = normalize(cross(lightDirection, vec3(0.0, 1.0, 0.0)));
  return normalize(right - lightDirection + vec3(0.0, 0.25, 0.0));
}
float rearDiffuse(vec3 normal) {
  vec3 center = rearCenter() - world;
  vec3 right = normalize(cross(lightDirection, vec3(0.0, 1.0, 0.0))) * rearRadius.x;
  vec3 up = vec3(0.0, rearRadius.y, 0.0);
  float light = max(0.0, dot(normal, normalize(center))) * 0.36;
  light += max(0.0, dot(normal, normalize(center + right * 0.68 + up * 0.21))) * 0.16;
  light += max(0.0, dot(normal, normalize(center - right * 0.68 - up * 0.21))) * 0.16;
  light += max(0.0, dot(normal, normalize(center + up * 0.68 - right * 0.17))) * 0.16;
  light += max(0.0, dot(normal, normalize(center - up * 0.68 + right * 0.17))) * 0.16;
  return light;
}
struct RefractedRay {
  vec3 normal;
  vec3 interior;
  vec3 exitPoint;
  vec3 outside;
  float distance;
  float escape;
};
RefractedRay traceRefraction(vec3 toEye, float ior, float exitSmoothing) {
  vec3 localView = normalize(transpose(worldFromLocal) * toEye);
  vec3 frontNormal = normalize(mix(normalize(localNormal), surfaceNormal(local, 0.041), 0.24));
  vec3 n = normalize(worldFromLocal * frontNormal);
  vec3 insideRay = refract(-localView, frontNormal, 1.0 / ior);
  float distance = distanceToExit(local, insideRay);
  vec3 exitPoint = local + insideRay * distance;
  vec3 backNormal = surfaceNormal(exitPoint, exitSmoothing);
  vec3 outgoing = refract(insideRay, -backNormal, ior);
  float exitAngle = dot(insideRay, backNormal);
  float criticalAngle = sqrt(1.0 - 1.0 / (ior * ior));
  float escape = smoothstep(criticalAngle, criticalAngle + 0.21, exitAngle);
  vec3 exitRay = dot(outgoing, outgoing) > 0.01 ? normalize(worldFromLocal * outgoing) : -toEye;
  return RefractedRay(n, insideRay, world + worldFromLocal * (exitPoint - local), exitRay, distance, escape);
}
vec2 refractedUV(vec3 point, vec3 ray, float compression) {
  vec4 projected = view * vec4(point + ray * 2.9, 1.0);
  vec2 uv = gl_FragCoord.xy / viewport;
  vec2 shift = projected.xy / projected.w * 0.5 + 0.5 - uv;
  return uv + shift / (1.0 + compression * length(shift));
}
vec3 inkIce(float scale, vec3 toEye) {
  RefractedRay ray = traceRefraction(toEye, 1.31, 0.079);
  float rayWeight = ray.escape * smoothstep(-0.10, 0.67, dot(ray.outside, lightDirection)) * 0.58;
  vec3 sampleRay = normalize(mix(-toEye, ray.outside, rayWeight));
  float lamp = rearPanel(ray.exitPoint, sampleRay);
  float facing = max(0.0, dot(ray.normal, toEye));
  float thickness = scale * mix(ray.distance, 0.66 * sqrt(facing), 0.12);
  float ink = integratedInk(local, ray.interior, ray.distance, blockInfo.y);
  vec3 innerPoint = local + ray.interior * ray.distance * 0.28;
  float frost = smoothstep(0.20, 0.88, stone(innerPoint * 2.3 + blockInfo.y));
  vec3 background = refractionSample(refractedUV(ray.exitPoint, sampleRay, 6.9), frost * 0.46);
  vec3 absorbed = exp(-(vec3(2.80, 0.90, 1.00) * thickness + vec3(5.16, 3.36, 3.18) * ink));
  float clearLayer = exp(-thickness * 1.92);
  float source = lamp * mix(0.56, 1.0, ray.escape);
  vec3 backlit = rearTint * source * mix(0.15, 1.27, clearLayer);
  float haze = (1.0 - exp(-thickness * 1.8)) * exp(-thickness * 1.17 - ink * 2.1);
  float dispersed = rearPanel(world, normalize(rearCenter() - world));
  float scatteredLight = mix(dispersed, lamp, 0.58);
  vec3 scatter = vec3(0.027, 0.14, 0.137) * haze * (0.26 + frost * 0.52) * scatteredLight;
  float shallowScatter = (exp(-thickness * 2.60) - exp(-thickness * 9.0)) * exp(-ink * 4.6);
  scatter += vec3(0.089, 0.27, 0.30) * shallowScatter * scatteredLight;
  vec3 transmitted = background * absorbed + (backlit * absorbed + scatter) * rearLightPower;

  float fresnel = 0.018 + 0.982 * pow(1.0 - facing, 5.0);
  vec3 reflection = reflect(-toEye, ray.normal);
  vec3 reflected = rearTint * rearPanel(world, reflection) * (1.36 * rearLightPower)
    + neighboringReflection * 0.65;
  float weight = mix(fresnel, 0.32, (1.0 - ray.escape) * 0.50);
  return mix(transmitted, reflected, weight);
}
vec4 glassTap(vec2 point, float depth) {
  // Test the color tap's own bilinear footprint before including it in the refraction filter.
  float coverage = texture(sceneDepth, vec3(point, depth));
  float weight = smoothstep(0.985, 1.0, coverage);
  return vec4(texture(sceneBehind, point).rgb, 1.0) * weight;
}
vec4 sampleGlassColor(vec2 point, vec2 spread, float depth) {
  if (polishedGlass) return glassTap(point, depth);
  vec2 a = vec2(0.92, 0.38) * spread;
  vec2 b = vec2(-0.38, 0.92) * spread;
  return glassTap(point, depth) * 0.40
    + (glassTap(point + a, depth) + glassTap(point - a, depth)
      + glassTap(point + b, depth) + glassTap(point - b, depth)) * 0.15;
}
float reflectedStrip(vec3 ray, vec3 direction, vec2 halfSpan) {
  vec3 horizontal = normalize(cross(vec3(0.0, 1.0, 0.0), direction));
  vec3 vertical = cross(direction, horizontal);
  float front = dot(ray, direction);
  vec2 p = vec2(dot(ray, horizontal), dot(ray, vertical)) / max(0.15, front);
  vec2 edge = clamp(fwidth(p) * 0.65, vec2(0.007), vec2(0.034));
  vec2 pane = 1.0 - smoothstep(halfSpan - edge, halfSpan + edge, abs(p));
  return pane.x * pane.y * smoothstep(0.15, 0.5, front);
}

vec3 polishedReflection(vec3 ray, float rearGlint) {
  vec3 right = normalize(cross(lightDirection, vec3(0.0, 1.0, 0.0)));
  vec3 tallStrip = normalize(-lightDirection + 0.54 * right + vec3(0.0, 0.31, 0.0));
  vec3 upperStrip = normalize(-0.62 * lightDirection - 0.58 * right + vec3(0.0, 0.73, 0.0));
  float key = reflectedStrip(ray, tallStrip, vec2(0.14, 0.50));
  float rim = reflectedStrip(ray, upperStrip, vec2(0.43, 0.073));
  vec3 reflected = rearTint * rearGlint * (0.56 + 0.48 * rearGlint);
  reflected += vec3(0.94, 0.97, 1.0) * 1.12 * key + vec3(0.80, 0.91, 0.98) * 0.78 * rim;
  return reflected * rearLightPower + neighboringReflection * 0.64;
}

vec3 clearGlass(float scale, vec3 toEye) {
  // Keep the lens continuous where the arms overlap behind a pixel.
  vec3 smoothedNormal = surfaceNormal(local, polishedGlass ? 0.098 : 0.125);
  vec3 entrance = mix(normalize(localNormal), smoothedNormal, polishedGlass ? 0.34 : 0.62);
  vec3 normal = normalize(worldFromLocal * entrance);
  float facing = clamp(dot(normal, toEye), 0.0, 1.0);
  float grazing = 1.0 - facing;
  float bevel = smoothstep(0.18, 0.87, grazing);
  vec3 sampleRay = refract(-toEye, normal, 1.0 / 1.45);
  float thickness = scale * (0.29 + 0.45 * facing);
  vec3 exitPoint = world + sampleRay * thickness;
  vec2 uv = gl_FragCoord.xy / viewport;
  vec2 rayShift = refractedUV(exitPoint, sampleRay, 5.0) - uv;
  vec2 displacement = rayShift * (0.68 + bevel * 0.25);
  vec2 lens = clamp(uv + displacement, 0.0, 1.0);

  vec2 bendPixels = (lens - uv) * viewport;
  float pixelWidth = clamp(viewport.y / 700.0, 1.0, 2.2);
  vec2 dispersion = bendPixels / max(6.0, length(bendPixels))
    * (0.44 + 1.50 * bevel) * pixelWidth / viewport;
  vec2 footprint = fwidth(lens) * viewport;
  vec2 spread = clamp(0.65 + footprint * 0.34, 0.85, 3.0) / viewport;
  float glassDepth = min(gl_FragCoord.z + 0.00065, 0.9999);
  vec4 center = sampleGlassColor(lens, spread, glassDepth);
  vec3 behind = center.rgb;
  vec2 target = lens;
  float throughBlock = center.a * (1.0 - texture(sceneDepth, vec3(lens, 0.9999)));
  if (center.a < 0.999) {
    // Fill rejected taps with a shorter valid ray.
    vec2 middle = clamp(uv + displacement * 0.48, 0.0, 1.0);
    vec4 shorter = sampleGlassColor(middle, spread, glassDepth);
    vec4 straight = glassTap(uv, glassDepth);
    vec3 fallback = straight.rgb + exposedBackdrop(uv, rearLightPower) * (1.0 - straight.a);
    fallback = shorter.rgb + fallback * (1.0 - shorter.a);
    behind += fallback * (1.0 - center.a);
    target = mix(mix(uv, middle, shorter.a), lens, center.a);
    float middleGeometry = shorter.a * (1.0 - texture(sceneDepth, vec3(middle, 0.9999)));
    throughBlock = mix(middleGeometry, throughBlock, center.a);
  }
  float colorDetail = 1.0 - smoothstep(2.8, 7.0, max(footprint.x, footprint.y));
  if (!polishedGlass && center.a > 0.96 && colorDetail > 0.0) {
    // Split colors only when all three rays are clear.
    vec4 red = sampleGlassColor(lens - dispersion, spread, glassDepth);
    vec4 blue = sampleGlassColor(lens + dispersion, spread, glassDepth);
    float clearPath = min(center.a, min(red.a, blue.a));
    float fringe = smoothstep(0.96, 1.0, clearPath) * colorDetail;
    behind = mix(behind, vec3(red.r, center.g, blue.b), 0.84 * fringe);
  }
  vec3 background = sceneLinear(behind, target);
  float transmission = exp(-thickness * 0.008);
  float backlight = rearPanel(exitPoint, sampleRay);
  float bounce = rearLightPower * rearLightPower;
  float throughLight = (0.0070 * pow(backlight, 2.0) + 0.016 * pow(backlight, 4.0) * bevel) * rearLightPower
    + 0.0014 * bounce;
  if (polishedGlass) throughLight *= 0.30;
  vec3 transmitted = (background * (1.31 + 0.32 * throughBlock) + vec3(throughLight)) * transmission;

  vec3 reflectionRay = reflect(-toEye, normal);
  float rearGlint = rearPanel(world, reflectionRay);
  if (polishedGlass) {
    float fresnel = 0.075 + 0.86 * pow(grazing, 4.8);
    return mix(transmitted, polishedReflection(reflectionRay, rearGlint), fresnel);
  }
  float sideGlint = pow(max(0.0, dot(reflectionRay, rightFillDirection())), 12.0);
  float rearReflection = rearGlint * (0.32 + 0.28 * rearGlint) + 0.085 * bevel * rearDiffuse(normal);
  vec3 reflected = vec3(rearReflection * rearLightPower + (sideGlint * 0.065 + 0.010 * bevel) * bounce)
    + neighboringReflection;
  float fresnel = 0.034 + 0.71 * pow(grazing, 4.8);
  float reflectionWeight = fresnel + bevel * 0.03;
  return mix(transmitted, reflected, reflectionWeight);
}
void main() {
  vec3 toEye = normalize(cameraPosition - world);
  vec3 shaded;
  if (materialPass == ${tetrapodMaterials.inkIce}) {
    shaded = inkIce(blockInfo.x, toEye);
  } else if (materialPass == ${tetrapodMaterials.clearGlass}) {
    shaded = clearGlass(blockInfo.x, toEye);
  } else {
    vec3 coord = local + vec3(blockInfo.y * 8.21, blockInfo.y * 13.7, 0.0);
    vec3 normal = normalize(worldNormal);
    vec4 material = castSurface(coord * 0.67, normalize(localNormal));
    vec3 n = bumpNormal(normal, material.a);
    vec3 albedo = pow(material.rgb, vec3(2.2)) * vec3(0.92, 0.890, 0.829);
    float key = rearDiffuse(n) * rearVisibility() * rearLightPower;
    float crevice = mix(0.50, 1.0, smoothstep(0.34, 0.99, length(local)));
    float fill = max(0.0, dot(n, rightFillDirection())) * fillStrength;
    float ambient = 0.012 + 0.006 * max(0.0, n.y);
    float bounce = rearLightPower * rearLightPower;
    shaded = albedo * crevice * (rearTint * key * 2.18 + vec3((ambient + fill) * bounce));
  }
  vec3 exposed = shaded * vignette(gl_FragCoord.xy / viewport);
  color = vec4(pow(max(exposed / (1.0 + 0.32 * exposed), vec3(0.0)), vec3(1.0 / 2.2)), 1.0);
}`;

const normalize = vector => {
  const length = Math.hypot(...vector);
  return vector.map(value => value / length);
};
const cross = ([x, y, z], [u, v, w]) => [y * w - z * v, z * u - x * w, x * v - y * u];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

function smoothStep(low, high, value) {
  const progress = Math.min(1, Math.max(0, (value - low) / (high - low)));
  return progress * progress * (3 - 2 * progress);
}

function lightIntensity(elapsed, delay, duration) {
  return smoothStep(delay, delay + duration, elapsed) ** 2.2;
}

function basis(back) {
  const right = normalize(cross([0, 1, 0], back));
  return { right, up: cross(back, right), back };
}

function perspective(axes, eye, focalX, focalY) {
  const { right, up, back } = axes;
  const near = 0.35, far = 35;
  const depth = (far + near) / (near - far);
  return Float32Array.of(
    right[0] * focalX, up[0] * focalY, back[0] * depth, -back[0],
    right[1] * focalX, up[1] * focalY, back[1] * depth, -back[1],
    right[2] * focalX, up[2] * focalY, back[2] * depth, -back[2],
    -dot(eye, right) * focalX, -dot(eye, up) * focalY,
    -dot(eye, back) * depth + 2 * near * far / (near - far), dot(eye, back),
  );
}

function program(gl, sourceVertex, sourceFragment) {
  const result = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, sourceVertex], [gl.FRAGMENT_SHADER, sourceFragment]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
    gl.attachShader(result, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(result);
  if (!gl.getProgramParameter(result, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(result));
  return result;
}

const instanceFloats = 19;
const frameInterval = 1000 / 120;
const reflectionColors = [
  [0.14, 0.13, 0.12],
  [0.040, 0.34, 0.33],
  [0.17, 0.18, 0.20],
];

const instanceStride = instanceFloats * Float32Array.BYTES_PER_ELEMENT;

function instanceAttributes(gl, byteOffset = 0) {
  for (let column = 0; column < 4; column++) {
    gl.vertexAttribPointer(2 + column, 4, gl.FLOAT, false, instanceStride, byteOffset + column * 16);
  }
  gl.vertexAttribPointer(6, 3, gl.FLOAT, false, instanceStride, byteOffset + 64);
}

function materialGroups(gl, { vertices, indices }) {
  const verticesBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, verticesBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
  const indexBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
  const groups = Object.values(tetrapodMaterials).map(material => {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, verticesBuffer);
    for (let attribute = 0; attribute < 2; attribute++) {
      gl.enableVertexAttribArray(attribute);
      gl.vertexAttribPointer(attribute, 3, gl.FLOAT, false, 24, attribute * 12);
    }
    const instances = new Float32Array(blockCapacity * instanceFloats);
    const modelBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, modelBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, instances.byteLength, gl.DYNAMIC_DRAW);
    for (let attribute = 2; attribute <= 6; attribute++) {
      gl.enableVertexAttribArray(attribute);
      gl.vertexAttribDivisor(attribute, 1);
    }
    instanceAttributes(gl);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
    return { material, vao, modelBuffer, instances, count: 0 };
  });
  gl.bindVertexArray(null);
  return groups;
}

const camera = basis(normalize([.37, 0, .59]));
const eyeHeight = 3.20;
const lightDirection = camera.back.map(value => -value);
const shadowAxes = basis(lightDirection);
const shadowView = Float32Array.of(
  shadowAxes.right[0] / 8.6, 0, -lightDirection[0] / 14, 0,
  0, 1 / 5.1, 0, 0,
  shadowAxes.right[2] / 8.6, 0, -lightDirection[2] / 14, 0,
  0, -eyeHeight / 5.1, 0, 1,
);

function writeBlock(out, offset, body) {
  const { right, back } = camera;
  const { center: [u, y, v], rotation, scale } = body;
  for (let column = 0; column < 3; column++) {
    const local = column * 3;
    const world = offset + column * 4;
    out[world] = (right[0] * rotation[local] + back[0] * rotation[local + 2]) * scale;
    out[world + 1] = rotation[local + 1] * scale;
    out[world + 2] = (right[2] * rotation[local] + back[2] * rotation[local + 2]) * scale;
  }
  out[offset + 12] = right[0] * u + back[0] * v;
  out[offset + 13] = y;
  out[offset + 14] = right[2] * u + back[2] * v;
  out[offset + 15] = 1;
}

async function loadConcreteTexture(gl) {
  const url = new URL('assets/architecture/concrete-034-2048.webp', import.meta.url);
  const response = await fetch(url);
  if (!response.ok) throw new Error('The concrete material could not be loaded.');
  const bitmap = await createImageBitmap(await response.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
  bitmap.close();
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.generateMipmap(gl.TEXTURE_2D);
  const anisotropic = gl.getExtension('EXT_texture_filter_anisotropic');
  if (anisotropic) {
    const maximum = gl.getParameter(anisotropic.MAX_TEXTURE_MAX_ANISOTROPY_EXT);
    gl.texParameterf(gl.TEXTURE_2D, anisotropic.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, maximum));
  }
  return texture;
}

async function loadTetrapodDistance() {
  const size = tetrapodDistanceSize;
  const url = new URL(`assets/architecture/tetrapod-distance-${size}.bin`, import.meta.url);
  const response = await fetch(url);
  if (!response.ok) throw new Error('The Tetrapod distance field could not be loaded.');
  const distances = new Uint8Array(await response.arrayBuffer());
  return { distances, size, tiles: [1, 1, 1] };
}

function distanceTexture(gl, { distances, size, tiles }) {
  const [width, height, depth] = tiles.map(count => count * size);
  if (distances.length !== width * height * depth) throw new Error('Unexpected model distance field size.');
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_3D, texture);
  gl.texImage3D(gl.TEXTURE_3D, 0, gl.R8, width, height, depth, 0, gl.RED, gl.UNSIGNED_BYTE, distances);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  for (const axis of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) {
    gl.texParameteri(gl.TEXTURE_3D, axis, gl.CLAMP_TO_EDGE);
  }
  return texture;
}

function depthTarget(gl, unit) {
  const texture = gl.createTexture();
  gl.activeTexture(unit);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const buffer = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, texture, 0);
  gl.drawBuffers([gl.NONE]);
  gl.readBuffer(gl.NONE);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return { texture, buffer, unit };
}

function sizeDepthTarget(gl, target, width, height) {
  gl.activeTexture(target.unit);
  gl.bindTexture(gl.TEXTURE_2D, target.texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, width, height, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
  gl.bindFramebuffer(gl.FRAMEBUFFER, target.buffer);
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
    throw new Error('The depth buffer could not be created.');
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
}

function createSolidModelPainter(gl, mesh, concrete, field, polishedGlass) {
  const solid = distanceTexture(gl, field);
  const main = program(gl, vertex, fragment);
  const depthProgram = program(gl, depthVertex, depthFragment);
  const uniforms = Object.fromEntries([
    'view', 'lightView', 'shadowMap', 'lightDirection', 'cameraPosition', 'viewport', 'rearLightPower',
    'concreteMap', 'solid', 'solidTiles', 'solidTileSize', 'sceneBehind', 'sceneDepth', 'inkTime', 'materialPass', 'polishedGlass',
    'reflectorCenters', 'reflectorArms', 'reflectorColors', 'closestReflectors', 'reflectorWeights',
  ].map(name => [name, gl.getUniformLocation(main, name)]));
  const reflectorCenters = new Float32Array(blockCapacity * 4);
  const reflectorArms = new Float32Array(blockCapacity * 4 * 3);
  const reflectorColors = new Float32Array(blockCapacity * 3);
  const closestReflectors = new Int32Array(blockCapacity * reflectionSlots);
  const reflectorWeights = new Float32Array(blockCapacity * reflectionSlots);
  const reflectorGaps = new Float32Array(blockCapacity * blockCapacity);
  const groups = materialGroups(gl, mesh);
  const concreteGroup = groups[tetrapodMaterials.concrete];
  const iceGroup = groups[tetrapodMaterials.inkIce];
  const shadowSize = 1536;
  const shadowTarget = depthTarget(gl, gl.TEXTURE0);
  const sceneDepthTarget = depthTarget(gl, gl.TEXTURE4);
  sizeDepthTarget(gl, shadowTarget, shadowSize, shadowSize);
  const depthView = gl.getUniformLocation(depthProgram, 'depthView');
  gl.useProgram(main);
  gl.uniform3fv(uniforms.lightDirection, lightDirection);
  gl.uniformMatrix4fv(uniforms.lightView, false, shadowView);
  gl.uniform1i(uniforms.shadowMap, 0);
  gl.uniform1i(uniforms.concreteMap, 1);
  gl.uniform1i(uniforms.sceneBehind, 2);
  gl.uniform1i(uniforms.solid, 3);
  gl.uniform3fv(uniforms.solidTiles, field.tiles);
  gl.uniform1f(uniforms.solidTileSize, field.size);
  gl.uniform1i(uniforms.sceneDepth, 4);
  gl.uniform1i(uniforms.polishedGlass, polishedGlass ? 1 : 0);
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, concrete);
  gl.activeTexture(gl.TEXTURE3);
  gl.bindTexture(gl.TEXTURE_3D, solid);
  gl.activeTexture(gl.TEXTURE2);
  const sceneBehind = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, sceneBehind);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  function drawGroup(group) {
    gl.bindVertexArray(group.vao);
    if (!mesh.ranges) {
      gl.drawElementsInstanced(gl.TRIANGLES, mesh.indices.length, gl.UNSIGNED_SHORT, 0, group.count);
      return;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, group.modelBuffer);
    for (let index = 0; index < group.count; index++) {
      const { start, count } = mesh.ranges[group.instances[index * instanceFloats + 18]];
      instanceAttributes(gl, index * instanceStride);
      gl.drawElementsInstanced(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, start * Uint16Array.BYTES_PER_ELEMENT, 1);
    }
  }

  return {
    resize(width, height) {
      sizeDepthTarget(gl, sceneDepthTarget, width, height);
      gl.activeTexture(gl.TEXTURE2);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, width, height, 0, gl.RGB, gl.UNSIGNED_BYTE, null);
    },
    reset() { reflectorGaps.fill(NaN); },
    draw({ blocks, reflectionBlend, view, eye, rearLightPower, inkTime, width, height, backdrop }) {
      for (const group of groups) group.count = 0;
      blocks.forEach((block, index) => {
        const group = groups[block.material];
        const offset = group.count++ * instanceFloats;
        writeBlock(group.instances, offset, block);
        group.instances[offset + 16] = block.scale;
        group.instances[offset + 17] = index;
        group.instances[offset + 18] = block.shape ?? 0;
        const matrix = group.instances;
        reflectorCenters.set(matrix.subarray(offset + 12, offset + 15), index * 4);
        reflectorCenters[index * 4 + 3] = block.scale;
        reflectorColors.set(reflectionColors[block.material], index * 3);
        const reflectorTips = mesh.ranges?.[block.shape].tips ?? tetrapodAxes;
        reflectorTips.forEach(([x, y, z], arm) => {
          const start = (index * 4 + arm) * 3;
          for (let axis = 0; axis < 3; axis++) {
            reflectorArms[start + axis] = matrix[offset + 12 + axis]
              + 1.26 * (matrix[offset + axis] * x + matrix[offset + 4 + axis] * y + matrix[offset + 8 + axis] * z);
          }
        });
        const neighbors = blocks.flatMap((other, id) => {
          if (other === block) return [];
          const [x, y, z] = other.center;
          const distance = Math.hypot(x - block.center[0], y - block.center[1], z - block.center[2]);
          const pair = index * blockCapacity + id;
          const gap = distance - 1.15 * (block.scale + other.scale);
          const previousGap = reflectorGaps[pair];
          const easedGap = Number.isNaN(previousGap) ? gap : previousGap + (gap - previousGap) * reflectionBlend;
          reflectorGaps[pair] = easedGap;
          return [{ id, gap: easedGap }];
        });
        neighbors.sort((a, b) => a.gap - b.gap);
        const cutoff = neighbors[reflectionSlots]?.gap ?? Infinity;
        for (let i = 0; i < Math.min(reflectionSlots, neighbors.length); i++) {
          const { id, gap } = neighbors[i];
          const slot = index * reflectionSlots + i;
          closestReflectors[slot] = id;
          // A neighbor reaches zero contribution as it crosses the boundary of the shortlist.
          const proximity = 1 - smoothStep(0.18, 2.65, gap);
          reflectorWeights[slot] = proximity * smoothStep(0, 0.72, cutoff - gap);
        }
      });
      for (const group of groups) {
        gl.bindBuffer(gl.ARRAY_BUFFER, group.modelBuffer);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, group.instances, 0, group.count * instanceFloats);
      }

      gl.bindFramebuffer(gl.FRAMEBUFFER, shadowTarget.buffer);
      gl.viewport(0, 0, shadowSize, shadowSize);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.useProgram(depthProgram);
      gl.uniformMatrix4fv(depthView, false, shadowView);
      drawGroup(concreteGroup);

      gl.bindFramebuffer(gl.FRAMEBUFFER, sceneDepthTarget.buffer);
      gl.viewport(0, 0, width, height);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.uniformMatrix4fv(depthView, false, view);
      drawGroup(concreteGroup);
      drawGroup(iceGroup);

      backdrop(rearLightPower);
      gl.useProgram(main);
      gl.uniformMatrix4fv(uniforms.view, false, view);
      gl.uniform3fv(uniforms.cameraPosition, eye);
      gl.uniform2f(uniforms.viewport, width, height);
      gl.uniform1f(uniforms.inkTime, inkTime);
      gl.uniform1f(uniforms.rearLightPower, rearLightPower);
      gl.uniform4fv(uniforms.reflectorCenters, reflectorCenters);
      gl.uniform3fv(uniforms.reflectorArms, reflectorArms);
      gl.uniform3fv(uniforms.reflectorColors, reflectorColors);
      gl.uniform4iv(uniforms.closestReflectors, closestReflectors);
      gl.uniform4fv(uniforms.reflectorWeights, reflectorWeights);
      gl.activeTexture(gl.TEXTURE2);
      // Capture concrete for ice, then capture the ice as well for the clearer glass.
      for (const group of groups) {
        if (group !== concreteGroup) {
          gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, width, height);
        }
        gl.uniform1i(uniforms.materialPass, group.material);
        drawGroup(group);
      }
    },
  };
}

async function startScene(gl, surface, canvas, {
  loadMesh = loadTetrapodMesh,
  loadDistance = loadTetrapodDistance,
  createMotion = ({ narrow }) => createBlockMotion(narrow),
  motionRate = () => 1,
  createModelPainter,
  polishedGlass = false,
} = {}) {
  const [mesh, concrete, field] = await Promise.all([
    loadMesh(), createModelPainter ? null : loadConcreteTexture(gl), createModelPainter ? null : loadDistance(),
  ]);
  const models = createModelPainter
    ? createModelPainter(gl, mesh, { program, writeBlock, lightDirection, camera, blockCapacity })
    : createSolidModelPainter(gl, mesh, concrete, field, polishedGlass);
  const background = program(gl, backdropVertex, backdropFragment);
  const backdropLight = gl.getUniformLocation(background, 'rearLightPower');
  const maxBufferSize = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), gl.getParameter(gl.MAX_RENDERBUFFER_SIZE));
  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.CULL_FACE);
  gl.clearColor(0, 0, 0, 1);

  let scene;
  let narrow;
  let layout;
  let eyeDepth, eye, focalX, focalY, view;
  let frame = 0;
  let lastRender = 0;
  let nextRender = 0;
  let renderScale = 1;
  let pixelScale = 1;
  let gpuFence = null;
  let gpuFenceTime = 0;
  let gpuFenceLate = false;
  let gpuPressure = 0;
  let framesUntilSample = 16;
  let lightingStart;
  let inkTime = 0;
  let dirty = true;
  let visible = true;
  let contextLost = false;
  let previous;

  function schedule() {
    if (!frame && visible && !contextLost && !document.hidden) frame = requestAnimationFrame(draw);
  }

  function resetFrameTiming() {
    if (gpuFence) gl.deleteSync(gpuFence);
    gpuFence = null;
    gpuPressure = 0;
    framesUntilSample = 16;
    lastRender = 0;
  }

  function trackGpuProgress(now) {
    const elapsed = now - gpuFenceTime;
    if (!gpuFence || elapsed < frameInterval * 0.80) return;
    const status = gl.clientWaitSync(gpuFence, 0, 0);
    if (status === gl.TIMEOUT_EXPIRED) {
      // Allow a frame of pipeline latency before treating a GPU sample as backlogged.
      if (elapsed >= frameInterval * 1.5) gpuFenceLate = true;
      return;
    }
    gl.deleteSync(gpuFence);
    gpuFence = null;
    if (status === gl.WAIT_FAILED) return;
    gpuPressure = Math.max(0, gpuPressure + (gpuFenceLate ? 2 : -1));
    if (gpuPressure >= 6 && renderScale > 0.75) {
      renderScale = Math.max(0.75, renderScale * 0.90);
      gpuPressure = 0;
      resize();
    }
  }

  function resize() {
    const { clientWidth, clientHeight } = canvas;
    if (!clientWidth || !clientHeight) return;
    const aspect = clientWidth / clientHeight;
    const compact = aspect < 1.18;
    eyeDepth = compact ? Math.max(7.5, 4.55 + 1.55 / aspect) : Math.max(8.5, 1.65 + 11.4 / aspect);
    focalY = compact ? 1.71 : 2.07;
    focalX = focalY / aspect;
    layout = { narrow: compact, eyeDepth, eyeHeight, focalX, focalY };
    if (compact !== narrow) {
      narrow = compact;
      scene = createMotion(layout, mesh);
      models.reset();
      previous = null;
    } else {
      scene.fit?.(layout);
    }
    const pixelBudget = clientWidth <= 640 ? 1_320_000 : 2_400_000;
    const scale = Math.min(Math.max(1.20, devicePixelRatio || 1), 2.0,
      Math.sqrt(pixelBudget / (clientWidth * clientHeight)),
      maxBufferSize / Math.max(clientWidth, clientHeight)) * renderScale;
    const width = Math.max(1, Math.round(clientWidth * scale));
    const height = Math.max(1, Math.round(clientHeight * scale));
    pixelScale = width / clientWidth;
    if (!view || canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      models.resize?.(width, height);
    }
    eye = [camera.back[0] * eyeDepth, eyeHeight, camera.back[2] * eyeDepth];
    view = perspective(camera, eye, focalX, focalY);
    dirty = true;
    schedule();
  }

  function backdrop(power) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(background);
    gl.uniform1f(backdropLight, power);
    gl.disable(gl.DEPTH_TEST);
    gl.bindVertexArray(null);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.DEPTH_TEST);
  }

  function draw(now) {
    frame = 0;
    if (!scene || !view || !visible || document.hidden) return;
    const animated = !motionPreference.matches;
    if (!dirty && !animated) return;
    let reflectionBlend = 1;
    let simulationStep = 0;
    if (animated) {
      trackGpuProgress(now);
      // Keep pointer updates on the same display schedule as idle motion.
      if (lastRender && now < nextRender - 1.1) {
        schedule();
        return;
      }
      if (!lastRender) nextRender = now;
      nextRender += frameInterval * Math.max(1, 1 + Math.floor((now - nextRender) / frameInterval));
      const dt = Math.min(.05, Math.max(.001, (now - (lastRender || now - 16)) / 1000));
      simulationStep = dt * motionRate(dt);
      scene.step(simulationStep);
      inkTime += simulationStep;
      reflectionBlend = 1 - Math.exp(-dt / 0.14);
    }
    lightingStart ??= now;
    const rearLightPower = animated ? lightIntensity(now - lightingStart, 320, 1500) : 1;
    lastRender = now;
    dirty = false;
    models.draw({
      blocks: scene.blocks, reflectionBlend, view, eye, rearLightPower, inkTime, simulationStep,
      width: canvas.width, height: canvas.height, pixelScale, backdrop,
    });
    if (animated && rearLightPower === 1 && renderScale > 0.75 && !gpuFence && --framesUntilSample === 0) {
      gpuFence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gpuFenceTime = now;
      gpuFenceLate = false;
      framesUntilSample = 16;
    }
    surface.classList.add('is-live');
    canvas.removeAttribute('aria-hidden');
    if (animated) schedule();
  }

  function interactionPoint(event) {
    const box = canvas.getBoundingClientRect();
    return [
      (2 * (event.clientX - box.left) / box.width - 1) / focalX,
      (1 - 2 * (event.clientY - box.top) / box.height) / focalY,
    ];
  }

  function pointer(event) {
    if (!scene || motionPreference.matches || !event.isPrimary) return;
    const point = interactionPoint(event);
    const now = performance.now();
    if (event.type === 'pointermove' && previous && now - previous.time < 145) {
      const { position, time: before } = previous;
      const speed = Math.hypot(point[0] - position[0], point[1] - position[1]) / Math.max(.015, (now - before) / 1000);
      const strength = event.pointerType === 'touch' ? 1 : 2.45;
      const disturbed = models.push?.(scene.blocks, position, point, speed, eyeDepth, eyeHeight, strength);
      const moved = scene.push(position, point, speed, eyeDepth, eyeHeight, strength * (models.push ? .38 : 1));
      if (disturbed || moved) {
        dirty = true;
        schedule();
      }
    }
    previous = { position: point, time: now };
  }

  for (const type of ['pointerdown', 'pointermove']) canvas.addEventListener(type, pointer, { passive: true });
  for (const type of ['pointerleave', 'pointercancel', 'pointerup']) {
    canvas.addEventListener(type, () => { previous = null; }, { passive: true });
  }
  motionPreference.addEventListener('change', () => {
    if (layout) scene = createMotion(layout, mesh);
    models.reset();
    resetFrameTiming();
    previous = null;
    dirty = true;
    schedule();
  });
  new ResizeObserver(resize).observe(canvas);
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible) {
      dirty = true;
      schedule();
    } else {
      resetFrameTiming();
    }
  }).observe(surface);
  document.addEventListener('visibilitychange', () => {
    resetFrameTiming();
    if (!document.hidden) {
      dirty = true;
      schedule();
    }
  });
  window.addEventListener('pageshow', event => {
    if (!event.persisted) return;
    resetFrameTiming();
    lightingStart = undefined;
    dirty = true;
    schedule();
  });
  canvas.addEventListener('webglcontextlost', () => {
    contextLost = true;
    gpuFence = null;
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    surface.classList.remove('is-live');
    canvas.setAttribute('aria-hidden', 'true');
  });
  resize();
}

export async function mountArchitectureScene(surface, options) {
  const canvas = surface.querySelector('canvas');
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: true });
  if (!gl) return false;
  await startScene(gl, surface, canvas, options);
  return true;
}

const architectureSurface = document.querySelector('.architecture-surface');
if (architectureSurface) {
  try {
    await mountArchitectureScene(architectureSurface, { polishedGlass: true });
  } catch (error) {
    console.warn('The tetrapod scene could not load.', error);
  }
}
