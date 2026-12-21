// A failed parse may still have in-flight sibling decodes. Observe only
// already-started dependencies and close each shared bitmap once.
export async function disposePendingDecode(parser) {
  const pending = [];
  for (const kind of ["mesh", "material", "texture"]) {
    const field = kind === "mesh" ? "meshes" : `${kind}s`;
    for (let i = 0; i < (parser.json[field] ?? []).length; i++) {
      const promise = parser.cache.get(`${kind}:${i}`);
      if (promise) {
        pending.push(promise);
      }
    }
  }
  for (const value of Object.values(parser.primitiveCache)) {
    pending.push(value.promise);
  }
  const settled = await Promise.allSettled(pending);
  disposeResources(settled.filter(result => result.status === "fulfilled").map(result => result.value));
}

export function disposeDecoded(gltf) {
  disposeResources(gltf.scenes ?? [gltf.scene]);
}

function disposeResources(values) {
  const resources = new Set();
  const images = new Set();
  function collect(value) {
    if (Array.isArray(value)) {
      value.forEach(collect);
    } else if (value?.isObject3D) {
      value.traverse(node => {
        if (node.geometry) resources.add(node.geometry);
        if (node.skeleton) resources.add(node.skeleton);
        collect(node.material);
      });
    } else if (value?.isMaterial && !resources.has(value)) {
      resources.add(value);
      for (const texture of Object.values(value)) {
        if (texture?.isTexture) collect(texture);
      }
    } else if (value?.isTexture || value?.isBufferGeometry) {
      resources.add(value);
      if (value.image?.close) images.add(value.image);
    }
  }
  values.forEach(collect);
  for (const resource of resources) resource.dispose();
  for (const image of images) image.close();
}
