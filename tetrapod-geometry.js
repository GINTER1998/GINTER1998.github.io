// Directions of the casting's four arms, in the normalized asset's local frame.
export const tetrapodAxes = [
  [0, 1, 0],
  [2 * Math.sqrt(2) / 3, -1 / 3, 0],
  [-Math.sqrt(2) / 3, -1 / 3, Math.sqrt(2 / 3)],
  [-Math.sqrt(2) / 3, -1 / 3, -Math.sqrt(2 / 3)],
];
export const tetrapodDistanceSize = 88;

export async function loadTetrapodMesh() {
  const response = await fetch(new URL('assets/architecture/tetrapod-lali.glb', import.meta.url));
  if (!response.ok) throw new Error('The Tetrapod model could not be loaded.');
  const data = await response.arrayBuffer();
  const header = new DataView(data);
  if (header.getUint32(0, true) !== 0x46546c67 || header.getUint32(4, true) !== 2) {
    throw new Error('The Tetrapod file must be a glTF 2.0 binary.');
  }
  const jsonSize = header.getUint32(12, true);
  const model = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 20, jsonSize)));
  const binaryOffset = 28 + jsonSize;
  const primitive = model.meshes[0].primitives[0];
  const position = model.accessors[primitive.attributes.POSITION];
  const normal = model.accessors[primitive.attributes.NORMAL];
  const elements = model.accessors[primitive.indices];
  const vertexView = model.bufferViews[position.bufferView];
  const elementView = model.bufferViews[elements.bufferView];

  // This asset uses the renderer's interleaved position/normal layout.
  if (vertexView.byteStride !== 24 || normal.bufferView !== position.bufferView
    || (position.byteOffset || 0) !== 0 || normal.byteOffset !== 12 || elements.componentType !== 5123) {
    throw new Error('Unexpected Tetrapod vertex layout.');
  }

  return {
    vertices: new Float32Array(data, binaryOffset + (vertexView.byteOffset || 0), position.count * 6),
    indices: new Uint16Array(data, binaryOffset + (elementView.byteOffset || 0) + (elements.byteOffset || 0), elements.count),
  };
}
