const vertexSource = `
  attribute vec2 position;
  uniform sampler2D depth;
  uniform vec2 camera;
  varying vec2 uv;

  void main() {
    uv = position;
    vec2 disparity = texture2D(depth, position).rg - 0.43;
    vec2 projection = (position - 0.5 - camera * disparity) * vec2(2.0, -2.0) / 0.944;
    gl_Position = vec4(projection, 0.0, 1.0);
  }
`;

const cameraVertexSource = `
  attribute vec2 position;
  uniform sampler2D depth;
  uniform vec2 camera;
  uniform float approach;
  uniform vec2 foreground;
  varying vec2 uv;

  void main() {
    uv = position;
    float subject = foreground.x + 0.30 * smoothstep(foreground.y, 1.0, position.y);
    float inverseDepth = foreground.x > 0.0 ? subject : texture2D(depth, position).r;
    vec2 view = (position - 0.5 - camera * (inverseDepth + 0.05)) * vec2(2.0, -2.0) / 0.944;
    gl_Position = vec4(view, 0.0, 1.0 - approach * inverseDepth);
  }
`;

const fragmentSource = `
  precision highp float;
  uniform sampler2D photo;
  varying vec2 uv;

  void main() {
    gl_FragColor = texture2D(photo, uv);
  }
`;

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  return shader;
}

// The depth field is smooth enough that neighbouring cells stay connected as they move.
function makeMesh(columns, rows) {
  const vertices = new Float32Array((columns + 1) * (rows + 1) * 2);
  const indices = new Uint16Array(columns * rows * 6);
  let vertex = 0;
  let index = 0;
  for (let y = 0; y <= rows; y++) {
    for (let x = 0; x <= columns; x++) {
      vertices[vertex++] = x / columns;
      vertices[vertex++] = y / rows;
      if (x === columns || y === rows) continue;
      const top = y * (columns + 1) + x;
      const bottom = top + columns + 1;
      indices.set([top, bottom, top + 1, top + 1, bottom, bottom + 1], index);
      index += 6;
    }
  }
  return { vertices, indices };
}

const mesh = makeMesh(128, 84);

export function createDepthView(canvas, depthMap, lens) {
  const gl = canvas.getContext('webgl', {
    alpha: false,
    antialias: false,
    depth: false,
    preserveDrawingBuffer: true,
  });
  if (!gl || !gl.getParameter(gl.MAX_VERTEX_TEXTURE_IMAGE_UNITS)) return null;

  const program = gl.createProgram();
  const vertex = compile(gl, gl.VERTEX_SHADER, lens ? cameraVertexSource : vertexSource);
  const fragment = compile(gl, gl.FRAGMENT_SHADER, fragmentSource);
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices, gl.STATIC_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, 'position');
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

  function configureTexture(unit, name) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.uniform1i(gl.getUniformLocation(program, name), unit);
    return texture;
  }

  configureTexture(1, 'depth');
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, depthMap);
  const photoTexture = configureTexture(0, 'photo');
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.BROWSER_DEFAULT_WEBGL);
  const camera = gl.getUniformLocation(program, 'camera');
  const approach = lens && gl.getUniformLocation(program, 'approach');
  const foreground = lens && gl.getUniformLocation(program, 'foreground');
  let foregroundTexture;
  if (lens?.background) {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, lens.background);
    foregroundTexture = configureTexture(0, 'photo');
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, lens.foreground);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }
  let source;

  return (photo, x, y) => {
    if (gl.isContextLost()) return false;
    gl.bindTexture(gl.TEXTURE_2D, photoTexture);
    if (!foregroundTexture && photo.currentSrc !== source && photo.complete && photo.naturalWidth) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, photo);
      source = photo.currentSrc;
    }
    if ((!foregroundTexture && !source) || !photo.clientWidth || !photo.clientHeight) return false;
    const width = Math.min(1600, Math.round(photo.clientWidth * Math.min(devicePixelRatio, 2)));
    const height = Math.round(width * photo.clientHeight / photo.clientWidth);
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    gl.viewport(0, 0, width, height);
    if (lens) {
      gl.uniform2f(camera, x * lens.x, y * lens.y);
      gl.uniform1f(approach, lens.dolly * Math.min(1, x * x * 0.65 + y * y * 0.6));
      gl.uniform2f(foreground, 0, 0);
    } else {
      gl.uniform2f(camera, x * 0.046, y * 0.031);
    }
    gl.drawElements(gl.TRIANGLES, mesh.indices.length, gl.UNSIGNED_SHORT, 0);
    if (foregroundTexture) {
      gl.bindTexture(gl.TEXTURE_2D, foregroundTexture);
      gl.enable(gl.BLEND);
      gl.uniform2f(foreground, lens.subjectDepth, lens.ground);
      gl.drawElements(gl.TRIANGLES, mesh.indices.length, gl.UNSIGNED_SHORT, 0);
      gl.disable(gl.BLEND);
    }
    return true;
  };
}
