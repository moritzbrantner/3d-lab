// Material admission for static items. Three.js owns sampling, tangent-space
// normal mapping and the glTF channel conventions after this check.
import * as THREE from "three"

const filters = [9728, 9729]
const minFilters = [...filters, 9984, 9985, 9986, 9987]
const wraps = [33071, 33648, 10497]

export function validateItemTexture(json, info, slot, label, fail) {
  function reference(entries, index, name) {
    const value = Number.isSafeInteger(index) && Array.isArray(entries) && entries[index]
    if (!value || typeof value !== "object" || Array.isArray(value)) fail(`${label} ${slot} has invalid ${name}`)
    return value
  }
  const texture = reference(json.textures, info?.index, "texture")
  if (info.texCoord !== undefined && info.texCoord !== 0) fail(`${label} ${slot} requires TEXCOORD_0`)
  if (slot === "normalTexture" && info.scale !== undefined && !Number.isFinite(info.scale)) {
    fail(`${label} normal scale must be finite`)
  }
  if (slot === "occlusionTexture" && info.strength !== undefined &&
      (!Number.isFinite(info.strength) || info.strength < 0 || info.strength > 1)) {
    fail(`${label} occlusion strength must be between 0 and 1`)
  }
  const image = reference(json.images, texture.source, "image")
  if (image.uri !== undefined ? image.bufferView !== undefined || !/^data:image\/(png|jpeg);base64,/i.test(image.uri)
    : image.bufferView === undefined || !["image/png", "image/jpeg"].includes(image.mimeType)) {
    fail(`${label} ${slot} requires an embedded PNG or JPEG`)
  }
  if (texture.sampler === undefined) return
  const sampler = reference(json.samplers, texture.sampler, "sampler")
  for (const [field, values] of [["magFilter", filters], ["minFilter", minFilters], ["wrapS", wraps], ["wrapT", wraps]]) {
    if (sampler[field] !== undefined && !values.includes(sampler[field])) fail(`${label} invalid sampler ${field}`)
  }
}

// GLTFLoader caches textures by image and sampler. A single image may serve
// both sRGB base color and linear data. Share one linear view per such texture.
export function separateColorAndDataMaps(gltf) {
  const linear = new Map()
  for (const scene of gltf.scenes) scene.traverse(node => {
    if (!node.isMesh) return
    const material = node.material
    for (const slot of ["normalMap", "metalnessMap", "roughnessMap", "aoMap"]) {
      const texture = material[slot]
      if (!texture || texture.colorSpace === THREE.NoColorSpace) continue
      if (!linear.has(texture)) {
        const view = texture.clone()
        view.colorSpace = THREE.NoColorSpace
        linear.set(texture, view)
      }
      material[slot] = linear.get(texture)
    }
  })
}
