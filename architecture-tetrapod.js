import { loadTetrapodMesh, tetrapodDistanceSize } from './tetrapod-geometry.js?v=hd';
import { blockCapacity, createBlockMotion, tetrapodMaterials } from './tetrapod-motion.js?v=glass-mix';

const surface = document.querySelector('.architecture-surface');
const canvas = surface.querySelector('canvas');
const motionPreference = matchMedia('(prefers-reduced-motion: reduce)');

const vertex = `#version 300 es
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in mat4 instance;
uniform mat4 view;
uniform mat4 lightView;
out vec3 world;
out vec3 local;
out vec3 localNormal;
out vec3 worldNormal;
out vec4 shadowPosition;
flat out float block;
flat out mat3 worldFromLocal;
void main() {
  vec4 point = instance * vec4(position, 1.0);
  world = point.xyz;
  local = position;
  localNormal = normal;
  worldNormal = normalize(mat3(instance) * normal);
  shadowPosition = lightView * point;
  block = float(gl_InstanceID);
  worldFromLocal = mat3(instance);
  gl_Position = view * point;
}`;

const depthVertex = `#version 300 es
layout(location=0) in vec3 position;
layout(location=2) in mat4 instance;
uniform mat4 depthView;
flat out highp int blockID;
void main() {
  blockID = gl_InstanceID;
  gl_Position = depthView * instance * vec4(position, 1.0);
}
`;
const depthFragment = `#version 300 es
precision highp float;
flat in highp int blockID;
uniform vec2 materials[${blockCapacity}];
uniform float materialLimit;
void main() {
  if (materials[blockID].y >= materialLimit) discard;
}
`;

const backdropVertex = `#version 300 es
out vec2 uv;
void main() {
  uv = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(uv * 2.0 - 1.0, 1.0, 1.0);
}
`;
const backdropColor = `
vec3 exposedBackdrop(vec2 uv, float illumination) {
  vec2 p = (uv - vec2(0.61, 0.57)) * vec2(2.3, 2.65);
  float spill = exp(-1.7 * dot(p, p));
  vec3 shade = vec3(0.012, 0.018, 0.020) + vec3(0.039, 0.077, 0.083) * spill;
  return shade * pow(illumination, 1.0 / 2.2);
}
`;
const backdropFragment = `#version 300 es
precision highp float;
in vec2 uv;
uniform float lightLevel;
out vec4 color;
${backdropColor}
void main() {
  color = vec4(exposedBackdrop(uv, lightLevel), 1.0);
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
flat in float block;
flat in mat3 worldFromLocal;
uniform sampler2D concreteMap;
uniform sampler2D sceneBehind;
uniform sampler3D solid;
uniform highp sampler2DShadow shadowMap;
uniform highp sampler2DShadow sceneDepth;
uniform vec2 materials[${blockCapacity}];
uniform vec3 lightDirection, cameraPosition;
uniform mat4 view;
uniform vec2 viewport;
uniform float inkTime;
uniform float lightLevel;
uniform int materialPass;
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
  return (texture(solid, point / 3.3 + 0.5).r - 0.5) * 0.48;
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
  float ink = integratedInk(local, ray.interior, ray.distance, block);
  vec3 innerPoint = local + ray.interior * ray.distance * 0.28;
  float frost = smoothstep(0.20, 0.88, stone(innerPoint * 2.3 + block));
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
  vec3 transmitted = (background + backlit * lightLevel) * absorbed + scatter * lightLevel;

  float fresnel = 0.018 + 0.982 * pow(1.0 - facing, 5.0);
  vec3 reflection = reflect(-toEye, ray.normal);
  vec3 reflected = rearTint * rearPanel(world, reflection) * 1.36 * lightLevel;
  float weight = mix(fresnel, 0.32, (1.0 - ray.escape) * 0.50);
  return mix(transmitted, reflected, weight);
}
vec4 glassTap(vec2 point, float depth) {
  // Test the color tap's own bilinear footprint before including it in the refraction filter.
  float coverage = texture(sceneDepth, vec3(point, depth));
  float weight = smoothstep(0.985, 1.0, coverage);
  return vec4(texture(sceneBehind, point).rgb, 1.0) * weight;
}
vec4 filteredGlassColor(vec2 point, vec2 spread, float depth) {
  vec2 a = vec2(0.92, 0.38) * spread;
  vec2 b = vec2(-0.38, 0.92) * spread;
  return glassTap(point, depth) * 0.40
    + (glassTap(point + a, depth) + glassTap(point - a, depth)
      + glassTap(point + b, depth) + glassTap(point - b, depth)) * 0.15;
}
vec3 clearGlass(float scale, vec3 toEye) {
  // A smoothed entrance normal drives a continuous lens. Following individual exit
  // surfaces makes the sampled image jump where the arms overlap behind a pixel.
  vec3 smoothedNormal = surfaceNormal(local, 0.125);
  vec3 normal = normalize(worldFromLocal * mix(normalize(localNormal), smoothedNormal, 0.62));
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
  vec4 center = filteredGlassColor(lens, spread, glassDepth);
  vec3 behind = center.rgb;
  vec2 target = lens;
  float throughBlock = center.a * (1.0 - texture(sceneDepth, vec3(lens, 0.9999)));
  if (center.a < 0.999) {
    // Fill rejected taps with a shorter valid ray.
    vec2 middle = clamp(uv + displacement * 0.48, 0.0, 1.0);
    vec4 shorter = filteredGlassColor(middle, spread, glassDepth);
    vec4 straight = glassTap(uv, glassDepth);
    vec3 fallback = straight.rgb + exposedBackdrop(uv, lightLevel) * (1.0 - straight.a);
    fallback = shorter.rgb + fallback * (1.0 - shorter.a);
    behind += fallback * (1.0 - center.a);
    target = mix(mix(uv, middle, shorter.a), lens, center.a);
    float middleGeometry = shorter.a * (1.0 - texture(sceneDepth, vec3(middle, 0.9999)));
    throughBlock = mix(middleGeometry, throughBlock, center.a);
  }
  float colorDetail = 1.0 - smoothstep(2.8, 7.0, max(footprint.x, footprint.y));
  if (center.a > 0.96 && colorDetail > 0.0) {
    // Split colors only when all three rays are clear.
    vec4 red = filteredGlassColor(lens - dispersion, spread, glassDepth);
    vec4 blue = filteredGlassColor(lens + dispersion, spread, glassDepth);
    float clearPath = min(center.a, min(red.a, blue.a));
    float fringe = smoothstep(0.96, 1.0, clearPath) * colorDetail;
    behind = mix(behind, vec3(red.r, center.g, blue.b), 0.84 * fringe);
  }
  vec3 background = sceneLinear(behind, target);
  float transmission = exp(-thickness * 0.008);
  float backlight = rearPanel(exitPoint, sampleRay);
  float throughLight = (0.0014 + 0.0070 * pow(backlight, 2.0) + 0.016 * pow(backlight, 4.0) * bevel) * lightLevel;
  vec3 transmitted = (background * (1.31 + 0.32 * throughBlock) + vec3(throughLight)) * transmission;

  vec3 reflectionRay = reflect(-toEye, normal);
  float rearGlint = rearPanel(world, reflectionRay);
  float sideGlint = pow(max(0.0, dot(reflectionRay, rightFillDirection())), 12.0);
  float rim = bevel * (0.010 + 0.085 * rearDiffuse(normal));
  vec3 reflected = vec3(rearGlint * (0.32 + 0.28 * rearGlint) + sideGlint * 0.065 + rim) * lightLevel;
  float fresnel = 0.034 + 0.71 * pow(grazing, 4.8);
  float reflectionWeight = fresnel + bevel * 0.03;
  return mix(transmitted, reflected, reflectionWeight);
}
void main() {
  int id = int(block);
  vec2 material = materials[id];
  if (int(material.y) != materialPass) discard;
  vec3 toEye = normalize(cameraPosition - world);
  vec3 shaded;
  if (materialPass == ${tetrapodMaterials.inkIce}) {
    shaded = inkIce(material.x, toEye);
  } else if (materialPass == ${tetrapodMaterials.clearGlass}) {
    shaded = clearGlass(material.x, toEye);
  } else {
    vec3 coord = local + vec3(block * 8.21, block * 13.7, 0.0);
    vec3 normal = normalize(worldNormal);
    vec4 material = castSurface(coord * 0.67, normalize(localNormal));
    vec3 n = bumpNormal(normal, material.a);
    vec3 albedo = pow(material.rgb, vec3(2.2)) * vec3(0.92, 0.890, 0.829);
    float key = rearDiffuse(n) * rearVisibility();
    float crevice = mix(0.50, 1.0, smoothstep(0.34, 0.99, length(local)));
    float fill = max(0.0, dot(n, rightFillDirection())) * fillStrength;
    float ambient = 0.012 + 0.006 * max(0.0, n.y);
    shaded = albedo * crevice * (rearTint * key * 2.18 + vec3(ambient + fill)) * lightLevel;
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

function geometry(gl, { vertices, indices }, instance, usage) {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
  for (let attribute = 0; attribute < 2; attribute++) {
    gl.enableVertexAttribArray(attribute);
    gl.vertexAttribPointer(attribute, 3, gl.FLOAT, false, 24, attribute * 12);
  }
  const modelBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, modelBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, instance, usage);
  for (let column = 0; column < 4; column++) {
    const attribute = 2 + column;
    gl.enableVertexAttribArray(attribute);
    gl.vertexAttribPointer(attribute, 4, gl.FLOAT, false, 64, column * 16);
    gl.vertexAttribDivisor(attribute, 1);
  }
  const indexBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  return { vao, modelBuffer, count: indices.length };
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

async function loadTetrapodDistance(gl) {
  const size = tetrapodDistanceSize;
  const url = new URL(`assets/architecture/tetrapod-distance-${size}.bin`, import.meta.url);
  const response = await fetch(url);
  if (!response.ok) throw new Error('The Tetrapod distance field could not be loaded.');
  const distances = new Uint8Array(await response.arrayBuffer());
  if (distances.length !== size ** 3) throw new Error('Unexpected Tetrapod distance field size.');
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_3D, texture);
  gl.texImage3D(gl.TEXTURE_3D, 0, gl.R8, size, size, size, 0, gl.RED, gl.UNSIGNED_BYTE, distances);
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

async function startScene(gl) {
  const [mesh, concrete, solid] = await Promise.all([
    loadTetrapodMesh(), loadConcreteTexture(gl), loadTetrapodDistance(gl),
  ]);
  const main = program(gl, vertex, fragment);
  const backdrop = program(gl, backdropVertex, backdropFragment);
  const depthProgram = program(gl, depthVertex, depthFragment);
  const uniforms = Object.fromEntries([
    'view', 'lightView', 'shadowMap', 'lightDirection', 'cameraPosition', 'viewport', 'lightLevel',
    'concreteMap', 'materials', 'solid', 'sceneBehind', 'sceneDepth', 'inkTime', 'materialPass',
  ].map(name => [name, gl.getUniformLocation(main, name)]));
  const transforms = new Float32Array(16 * blockCapacity);
  const materialData = new Float32Array(2 * blockCapacity);
  const blocks = geometry(gl, mesh, transforms, gl.DYNAMIC_DRAW);
  const shadowSize = 1536;
  const shadowTarget = depthTarget(gl, gl.TEXTURE0);
  const sceneDepthTarget = depthTarget(gl, gl.TEXTURE4);
  sizeDepthTarget(gl, shadowTarget, shadowSize, shadowSize);
  const depthView = gl.getUniformLocation(depthProgram, 'depthView');
  const depthMaterials = gl.getUniformLocation(depthProgram, 'materials');
  const materialLimit = gl.getUniformLocation(depthProgram, 'materialLimit');
  const backdropLight = gl.getUniformLocation(backdrop, 'lightLevel');
  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.CULL_FACE);
  gl.clearColor(0, 0, 0, 1);
  gl.useProgram(main);
  gl.uniform3fv(uniforms.lightDirection, lightDirection);
  gl.uniformMatrix4fv(uniforms.lightView, false, shadowView);
  gl.uniform1i(uniforms.shadowMap, 0);
  gl.uniform1i(uniforms.concreteMap, 1);
  gl.uniform1i(uniforms.sceneBehind, 2);
  gl.uniform1i(uniforms.solid, 3);
  gl.uniform1i(uniforms.sceneDepth, 4);
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, concrete);
  gl.activeTexture(gl.TEXTURE3);
  gl.bindTexture(gl.TEXTURE_3D, solid);
  gl.activeTexture(gl.TEXTURE2);
  const sceneBehind = gl.createTexture();
  const maxBufferSize = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), gl.getParameter(gl.MAX_RENDERBUFFER_SIZE));
  gl.bindTexture(gl.TEXTURE_2D, sceneBehind);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  let scene;
  let narrow;
  let eyeDepth, eye, focalX, focalY, view;
  let frame = 0;
  let lastRender = 0;
  let lightingStart;
  let inkTime = 0;
  let dirty = true;
  let visible = true;
  let contextLost = false;
  let previous;

  function schedule() {
    if (!frame && visible && !contextLost && !document.hidden) frame = requestAnimationFrame(draw);
  }

  function resize() {
    const { clientWidth, clientHeight } = canvas;
    if (!clientWidth || !clientHeight) return;
    const aspect = clientWidth / clientHeight;
    const compact = aspect < 1.18;
    if (compact !== narrow) {
      narrow = compact;
      scene = createBlockMotion(narrow);
      previous = null;
    }
    const pixelBudget = clientWidth <= 640 ? 1_650_000 : 3_400_000;
    const scale = Math.min(Math.max(1.20, devicePixelRatio || 1), 2.0,
      Math.sqrt(pixelBudget / (clientWidth * clientHeight)),
      maxBufferSize / Math.max(clientWidth, clientHeight));
    const width = Math.max(1, Math.round(clientWidth * scale));
    const height = Math.max(1, Math.round(clientHeight * scale));
    if (!view || canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      sizeDepthTarget(gl, sceneDepthTarget, width, height);
      gl.activeTexture(gl.TEXTURE2);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, width, height, 0, gl.RGB, gl.UNSIGNED_BYTE, null);
    }
    eyeDepth = narrow ? Math.max(7.5, 4.55 + 1.55 / aspect) : Math.max(8.5, 1.65 + 11.4 / aspect);
    eye = [camera.back[0] * eyeDepth, eyeHeight, camera.back[2] * eyeDepth];
    focalY = narrow ? 1.71 : 2.07;
    focalX = focalY / aspect;
    view = perspective(camera, eye, focalX, focalY);
    dirty = true;
    schedule();
  }

  function draw(now) {
    frame = 0;
    if (!scene || !view || !visible || document.hidden) return;
    const animated = !motionPreference.matches;
    if (!dirty && !animated) return;
    if (!dirty && lastRender && now - lastRender < 15) {
      schedule();
      return;
    }
    if (animated) {
      const dt = Math.min(.05, Math.max(.001, (now - (lastRender || now - 16)) / 1000));
      scene.step(dt);
      inkTime += dt;
    }
    lightingStart ??= now;
    const progress = animated ? Math.min(1, (now - lightingStart) / 1500) : 1;
    const ramp = progress * progress * (3 - 2 * progress);
    const lightLevel = ramp ** 2.2;
    lastRender = now;
    dirty = false;
    scene.blocks.forEach((block, index) => {
      const transform = index * 16;
      writeBlock(transforms, transform, block);
      materialData[index * 2] = block.scale;
      materialData[index * 2 + 1] = block.material;
    });
    gl.bindBuffer(gl.ARRAY_BUFFER, blocks.modelBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, transforms);

    gl.bindFramebuffer(gl.FRAMEBUFFER, shadowTarget.buffer);
    gl.viewport(0, 0, shadowSize, shadowSize);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(depthProgram);
    gl.uniformMatrix4fv(depthView, false, shadowView);
    gl.uniform2fv(depthMaterials, materialData);
    gl.uniform1f(materialLimit, tetrapodMaterials.inkIce);
    gl.bindVertexArray(blocks.vao);
    gl.drawElementsInstanced(gl.TRIANGLES, blocks.count, gl.UNSIGNED_SHORT, 0, scene.blocks.length);

    gl.bindFramebuffer(gl.FRAMEBUFFER, sceneDepthTarget.buffer);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.uniformMatrix4fv(depthView, false, view);
    gl.uniform1f(materialLimit, tetrapodMaterials.clearGlass);
    gl.drawElementsInstanced(gl.TRIANGLES, blocks.count, gl.UNSIGNED_SHORT, 0, scene.blocks.length);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(backdrop);
    gl.uniform1f(backdropLight, lightLevel);
    gl.disable(gl.DEPTH_TEST);
    gl.bindVertexArray(null);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.DEPTH_TEST);
    gl.useProgram(main);
    gl.uniformMatrix4fv(uniforms.view, false, view);
    gl.uniform3fv(uniforms.cameraPosition, eye);
    gl.uniform2f(uniforms.viewport, canvas.width, canvas.height);
    gl.uniform2fv(uniforms.materials, materialData);
    gl.uniform1f(uniforms.inkTime, inkTime);
    gl.uniform1f(uniforms.lightLevel, lightLevel);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindVertexArray(blocks.vao);
    // Capture concrete for ice, then capture the ice as well for the clearer glass.
    for (const material of [tetrapodMaterials.concrete, tetrapodMaterials.inkIce, tetrapodMaterials.clearGlass]) {
      if (material !== tetrapodMaterials.concrete) {
        gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, canvas.width, canvas.height);
      }
      gl.uniform1i(uniforms.materialPass, material);
      gl.drawElementsInstanced(gl.TRIANGLES, blocks.count, gl.UNSIGNED_SHORT, 0, scene.blocks.length);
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
      if (scene.push(position, point, speed, eyeDepth, eyeHeight, strength)) {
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
    scene = createBlockMotion(narrow);
    lastRender = 0;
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
      lastRender = 0;
    }
  }).observe(surface);
  document.addEventListener('visibilitychange', () => {
    lastRender = 0;
    if (!document.hidden) {
      dirty = true;
      schedule();
    }
  });
  window.addEventListener('pageshow', event => {
    if (!event.persisted) return;
    lightingStart = undefined;
    dirty = true;
    schedule();
  });
  canvas.addEventListener('webglcontextlost', () => {
    contextLost = true;
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    surface.classList.remove('is-live');
    canvas.setAttribute('aria-hidden', 'true');
  });
  resize();
}

try {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: true, preserveDrawingBuffer: true });
  if (gl) await startScene(gl);
} catch (error) {
  console.warn('The tetrapod scene could not load.', error);
}
