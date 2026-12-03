import * as THREE from '../vendor/three.module.js';

const HEAD_LAYER = 1;
const headParts = new Set(['HEAD', 'JAW']);

// TouchDesigner's saved Camera COMP uses Vulkan clip depth. Convert the depth
// row for WebGL while retaining the original framing, angle, and focal length.
function importCamera(data) {
  const camera = new THREE.Camera();
  camera.matrixAutoUpdate = false;
  camera.matrix.set(...data.camera.flat());
  camera.updateMatrixWorld(true);
  const projection = data.projection.map(row => [...row]);
  projection[2] = projection[2].map((value, index) => 2 * value - projection[3][index]);
  camera.projectionMatrix.set(...projection.flat());
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  return camera;
}

const printFragment = /* glsl */ `
  uniform sampler2D figure;
  uniform sampler2D nativeTone;
  uniform sampler2D depthImage;
  uniform mat4 inverseProjection;
  uniform vec2 pixel;
  uniform float stageFraction;
  uniform float exposure;
  uniform float ink;
  uniform float bands;
  uniform vec3 fog;
  uniform vec4 grade;
  varying vec2 uvScreen;

  float luma(vec3 color) { return dot(color, vec3(.2126, .7152, .0722)); }
  vec3 filmic(vec3 c) {
    c = max(c, vec3(0));
    return clamp((c * (2.51 * c + .03)) / (c * (2.43 * c + .59) + .14), 0., 1.);
  }
  float tone(vec2 uv) {
    return luma(pow(filmic(texture2D(figure, uv).rgb * exposure), vec3(1. / 2.2)));
  }
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3. - 2. * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
                mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  void main() {
    vec2 uv = uvScreen;
    vec4 surface = texture2D(figure, uv);
    if (surface.a == 0.) { gl_FragColor = vec4(0.); return; }
    float value = tone(uv);
    float shadow = 1. - smoothstep(.055, .38, value);
    float level = (floor(value * bands) + .5) / bands;
    vec3 printColor = vec3(value * clamp(level / max(value, .025), .78, 1.22));
    printColor = mix(printColor, printColor * vec3(.75, .89, 1.15), shadow * .33);
    printColor *= vec3(1.025, 1., .945);
    vec2 stageUV = vec2(uv.x, uv.y / stageFraction);
    vec2 imagePoint = stageUV * vec2(1920, 1080);
    float hatch = pow(.5 + .5 * sin(dot(imagePoint, vec2(.32, .45)) + noise(imagePoint * .013) * 2.), 18.);
    printColor *= 1. - hatch * shadow * ink * .19;
    float edge = length(vec2(tone(uv + vec2(pixel.x, 0)) - tone(uv - vec2(pixel.x, 0)),
                             tone(uv + vec2(0, pixel.y)) - tone(uv - vec2(0, pixel.y))));
    float stroke = smoothstep(.052, .23, edge) * ink;
    printColor = mix(printColor, vec3(.015, .022, .027), clamp(stroke * .82, 0., .75));

    vec3 color = pow(max(printColor, vec3(0)), vec3(2.2));
    float original = luma(color);
    color *= vec3(1. + grade.y * .16, 1., 1. - grade.y * .28);
    color *= original / max(luma(color), .00001);
    color = mix(vec3(original), color, grade.z);
    color *= pow(max(original, .0001) / .18, grade.w - 1.);
    color = mix(printColor, pow(max(color, vec3(0)), vec3(1. / 2.2)), grade.x);

    float z = texture2D(depthImage, uv).x;
    vec4 view = inverseProjection * vec4(uv * 2. - 1., z * 2. - 1., 1.);
    float distanceFog = smoothstep(fog.y, fog.z, abs(view.z / view.w));
    float mist = noise(stageUV * vec2(4.8, 3.2)) * .65 + noise(stageUV * vec2(11., 6.)) * .35;
    color *= exp(-1.35 * fog.x * distanceFog * (.78 + .32 * mist));
    vec4 native = texture2D(nativeTone, uv);
    color = mix(clamp(color, 0., 1.), native.rgb, native.a);
    gl_FragColor = vec4(color * surface.a, surface.a);
  }
`;

// Retain the existing print tones on the body. The head and jaw write
// depth in this pass so projected body tones can't cross their silhouette.
function createReferencePass(reference, rest) {
  return new THREE.ShaderMaterial({
    uniforms: {
      nativeImage: { value: reference },
      nativeDepth: { value: rest.depthTexture },
      nativeParts: { value: rest.texture },
      nativePixel: { value: new THREE.Vector2(1 / rest.width, 1 / rest.height) },
      partId: { value: 0 },
      restClip: { value: new THREE.Matrix4() },
      restView: { value: new THREE.Matrix4() },
    },
    vertexShader: /* glsl */ `
      uniform mat4 restClip;
      uniform mat4 restView;
      varying vec4 restPosition;
      varying vec3 restNormal;
      varying vec3 poseNormal;
      void main() {
        restPosition = restClip * vec4(position, 1.);
        restNormal = mat3(restView) * normal;
        poseNormal = normalMatrix * normal;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D nativeImage;
      uniform sampler2D nativeDepth;
      uniform sampler2D nativeParts;
      uniform vec2 nativePixel;
      uniform float partId;
      varying vec4 restPosition;
      varying vec3 restNormal;
      varying vec3 poseNormal;
      float samePart(vec2 uv) {
        return 1. - step(.5 / 255., abs(texture2D(nativeParts, uv).r - partId));
      }
      vec4 sampleRest() {
        if (partId == 0.) return vec4(0.);
        vec3 samplePoint = (restPosition.xyz / restPosition.w) * .5 + .5;
        float depthSlope = fwidth(samplePoint.z);
        if (any(lessThan(samplePoint, vec3(0.))) || any(greaterThan(samplePoint, vec3(1.)))) {
          return vec4(0.);
        }
        vec2 uv = samplePoint.xy;
        if (samePart(uv) == 0.) {
          return vec4(0.);
        }
        float storedDepth = texture2D(nativeDepth, uv).r;
        float change = abs(samplePoint.z - storedDepth);
        float tolerance = clamp(depthSlope, .000028, .00012);
        float sameSurface = 1. - smoothstep(tolerance, tolerance * 2., change);
        vec2 dx = vec2(nativePixel.x, 0.);
        vec2 dy = vec2(0., nativePixel.y);
        float neighbors = (samePart(uv - dx) + samePart(uv + dx)
          + samePart(uv - dy) + samePart(uv + dy)) * .25;
        float alignment = dot(normalize(restNormal), normalize(poseNormal));
        float confidence = sameSurface * mix(.35, 1., neighbors) * smoothstep(.60, .98, alignment);
        vec3 tone = texture2D(nativeImage, uv).rgb;
        return vec4(tone, confidence);
      }
      void main() {
        if (partId != 0. && !gl_FrontFacing) discard;
        gl_FragColor = sampleRest();
      }
    `,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
}

function readGeometry(data, buffer) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(buffer, data.positions, data.vertices * 3), 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(new Int16Array(buffer, data.normals, data.vertices * 3), 3, true));
  geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(buffer, data.uv, data.vertices * 2), 2));
  const IndexArray = data.wide ? Uint32Array : Uint16Array;
  geometry.setIndex(new THREE.BufferAttribute(new IndexArray(buffer, data.indices, data.elements), 1));
  return geometry;
}

function importLight(record, strength) {
  const { params: p, world } = record;
  const color = new THREE.Color(p.cr, p.cg, p.cb);
  const position = new THREE.Vector3(world[0][3], world[1][3], world[2][3]);
  if (p.lighttype === 'point') {
    const light = new THREE.PointLight(color, p.dimmer * strength, 0, 0);
    light.position.copy(position);
    return light;
  }
  const light = new THREE.SpotLight(color, p.dimmer * strength, 0, THREE.MathUtils.degToRad(p.coneangle / 2), 0.05, 0);
  light.position.copy(position);
  light.target.position.set(position.x - world[0][2], position.y - world[1][2], position.z - world[2][2]);
  light.castShadow = true;
  light.shadow.mapSize.set(1024, 1024);
  light.shadow.camera.near = 0.5;
  light.shadow.camera.far = 40;
  light.shadow.bias = -0.0002;
  light.shadow.normalBias = 0.024;
  light.shadow.radius = 2.2;
  return light;
}

function addHeadLights(scene, data) {
  for (const name of ['LIGHT_KEY', 'LIGHT_FILL', 'LIGHT_REAR']) {
    const light = importLight(data[name], 1);
    light.layers.set(HEAD_LAYER);
    scene.add(light);
    if (!light.target) continue;
    light.shadow.mapSize.set(2048, 2048);
    light.shadow.camera.far = 50;
    light.shadow.bias = -0.00045;
    light.shadow.normalBias = 0;
    light.shadow.radius = 2.8;
    scene.add(light.target);
  }
}

export function createSkeletonRenderer(renderer, sceneData, buffer, albedo, roughness, reference) {
  const figure = new THREE.Scene();
  const output = new THREE.Scene();
  const camera = importCamera(sceneData);
  const renderCamera = camera.clone();
  const canvasTransform = new THREE.Matrix4();
  const screen = new THREE.Camera();
  const p = sceneData.params;
  const parts = {};

  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const bone = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(.96, .90, .80), map: albedo, roughnessMap: roughness,
    roughness: p.Boneroughness, metalness: 0, specularIntensity: .12,
  });
  const headBone = bone.clone();
  // The approved OBJ includes visible exterior surfaces with back-facing
  // winding. Render both sides and let Three orient the normals per face.
  headBone.side = THREE.DoubleSide;

  for (const [name, record] of Object.entries(sceneData.parts)) {
    const isHead = headParts.has(name);
    const mesh = new THREE.Mesh(readGeometry(record, buffer), isHead ? headBone : bone);
    const transform = new THREE.Matrix4().set(...record.matrix.flat());
    transform.decompose(mesh.position, mesh.quaternion, mesh.scale);
    mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = true;
    if (isHead) mesh.layers.enable(HEAD_LAYER);
    figure.add(mesh);
    parts[name] = mesh;
  }

  for (const [name, strength] of [['LIGHT_KEY', 1.6], ['LIGHT_FILL', 1.23], ['LIGHT_REAR', 1.23]]) {
    const light = importLight(sceneData.lights[name], strength);
    figure.add(light);
    if (light.target) figure.add(light.target);
  }
  figure.add(new THREE.AmbientLight(0x9c968a, 0.038));
  addHeadLights(figure, sceneData.lights);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.NoToneMapping;

  const { width, height } = reference.image;
  const rest = new THREE.WebGLRenderTarget(width, height, {
    depthTexture: new THREE.DepthTexture(width, height, THREE.UnsignedIntType),
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
  });
  const partMask = new THREE.ShaderMaterial({
    uniforms: {
      partId: { value: 0 },
      twoSided: { value: false },
      restClip: { value: new THREE.Matrix4() },
    },
    vertexShader: 'uniform mat4 restClip; void main() { gl_Position = restClip * vec4(position, 1.); }',
    fragmentShader: /* glsl */ `
      uniform float partId;
      uniform bool twoSided;
      void main() {
        if (!twoSided && !gl_FrontFacing) discard;
        gl_FragColor = vec4(partId, 0., 0., 1.);
      }
    `,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const native = createReferencePass(reference, rest);
  const projected = new THREE.WebGLRenderTarget(1, 1);
  const restCamera = camera.matrixWorldInverse.clone();
  const restClip = camera.projectionMatrix.clone().multiply(restCamera);
  Object.values(parts).forEach((mesh, index) => {
    mesh.updateMatrixWorld(true);
    const id = (index + 1) / 255;
    const clip = restClip.clone().multiply(mesh.matrixWorld);
    const view = restCamera.clone().multiply(mesh.matrixWorld);
    const isHead = headParts.has(mesh.name);
    mesh.onBeforeRender = (_renderer, _scene, _camera, _geometry, material) => {
      if (material === partMask) {
        partMask.uniforms.partId.value = id;
        partMask.uniforms.twoSided.value = isHead;
        partMask.uniforms.restClip.value.copy(clip);
        partMask.uniformsNeedUpdate = true;
      } else if (material === native) {
        native.uniforms.partId.value = isHead ? 0 : id;
        native.uniforms.restClip.value.copy(clip);
        native.uniforms.restView.value.copy(view);
        native.uniformsNeedUpdate = true;
      }
    };
  });

  function renderRestMask() {
    for (const mesh of Object.values(parts)) mesh.frustumCulled = false;
    renderer.shadowMap.enabled = false;
    renderer.setClearColor(0x000000, 0);
    renderer.setRenderTarget(rest);
    figure.overrideMaterial = partMask;
    renderer.render(figure, camera);
    figure.overrideMaterial = null;
    renderer.setRenderTarget(null);
    renderer.shadowMap.enabled = true;
    for (const mesh of Object.values(parts)) mesh.frustumCulled = true;
  }
  renderRestMask();
  renderer.domElement.addEventListener('webglcontextrestored', renderRestMask);

  const depth = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
  const hdr = renderer.extensions.has('EXT_color_buffer_float');
  const target = new THREE.WebGLRenderTarget(1, 1, {
    type: hdr ? THREE.HalfFloatType : THREE.UnsignedByteType,
    depthTexture: depth,
  });
  const shader = new THREE.ShaderMaterial({
    uniforms: {
      figure: { value: target.texture },
      nativeTone: { value: projected.texture },
      depthImage: { value: depth },
      inverseProjection: { value: renderCamera.projectionMatrixInverse },
      pixel: { value: new THREE.Vector2() },
      stageFraction: { value: 1 },
      exposure: { value: p.Exposure },
      ink: { value: p.Ink },
      bands: { value: p.Bands },
      fog: { value: new THREE.Vector3(p.Fogdensity, p.Fogstart, p.Fogend) },
      grade: { value: new THREE.Vector4(p.Colourgrade, p.Warmth, p.Coloursaturation, p.Colourcontrast) },
    },
    vertexShader: 'varying vec2 uvScreen; void main() { uvScreen = uv; gl_Position = vec4(position.xy, 0, 1); }',
    fragmentShader: printFragment,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), shader);
  quad.frustumCulled = false;
  output.add(quad);

  return {
    camera, parts,
    resize(width, height, stageFraction) {
      renderer.setSize(width, height, false);
      target.setSize(width, height);
      projected.setSize(width, height);
      shader.uniforms.pixel.value.set(1 / width, 1 / height);
      shader.uniforms.stageFraction.value = stageFraction;
      // Add space above the stage while keeping its original camera and
      // pointer mapping anchored to the bottom of the expanded canvas.
      canvasTransform.elements[5] = stageFraction;
      canvasTransform.elements[13] = stageFraction - 1;
      renderCamera.projectionMatrix.multiplyMatrices(canvasTransform, camera.projectionMatrix);
      renderCamera.projectionMatrixInverse.copy(renderCamera.projectionMatrix).invert();
    },
    render() {
      renderer.setClearColor(0x000000, 0);
      renderer.setRenderTarget(target);
      renderer.render(figure, renderCamera);
      // Relight the rigid head against the same depth buffer. Its own
      // shadow maps preserve the sockets without moving arm shadows.
      renderCamera.layers.set(HEAD_LAYER);
      renderer.autoClear = false;
      renderer.render(figure, renderCamera);
      renderer.autoClear = true;
      renderCamera.layers.set(0);
      renderer.shadowMap.enabled = false;
      renderer.setRenderTarget(projected);
      figure.overrideMaterial = native;
      renderer.render(figure, renderCamera);
      figure.overrideMaterial = null;
      renderer.shadowMap.enabled = true;
      renderer.setRenderTarget(null);
      renderer.render(output, screen);
    },
  };
}
