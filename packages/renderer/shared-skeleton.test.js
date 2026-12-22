// Skinned meshes of one glTF skin share one skeleton per instance, so three computes and uploads
// that skin's bone texture once per frame instead of once per mesh.
import {expect, test} from "bun:test"
import {readFile} from "node:fs/promises"
import {adaptImportedCharacterBundle} from "./imported-character.js"
import {splitGlbToBundle} from "../../scripts/lib/gltf-resources-bundle.ts"

const fox = new Uint8Array(await readFile(new URL("../../fixtures/imported-character/fox.glb", import.meta.url)))

/** The Fox, texture-free for Bun, with its one skinned primitive split into `count` primitives. */
function foxWithPrimitives(count) {
  const {manifest, files, json} = splitGlbToBundle(fox)
  const [entry] = manifest.assets
  delete json.images; delete json.textures; delete json.samplers
  for (const material of json.materials ?? []) delete material.pbrMetallicRoughness?.baseColorTexture
  entry.resources = entry.resources.filter(resource => resource.uri === json.buffers[0].uri)
  const [primitive] = json.meshes[0].primitives
  json.meshes[0].primitives = Array.from({length: count}, () => structuredClone(primitive))
  files.set(entry.path, new TextEncoder().encode(JSON.stringify(json)))
  return {manifest, key: "fixture.character", readResource: async path => files.get(path)}
}

function skeletonsOf(instance) {
  const skeletons = []
  instance.root.traverse(node => { if (node.isSkinnedMesh) skeletons.push(node.skeleton) })
  return skeletons
}

test("meshes of one skin share a skeleton within an instance, never across instances", async () => {
  const asset = await adaptImportedCharacterBundle(foxWithPrimitives(3))
  try {
    const a = asset.createInstance(), b = asset.createInstance()
    const [first, ...others] = skeletonsOf(a)
    expect(others).toHaveLength(2)
    for (const other of others) expect(other).toBe(first)
    expect(new Set(skeletonsOf(b)).size).toBe(1)
    expect(skeletonsOf(b)[0]).not.toBe(first)

    // The shared skeleton is bound to this instance's own bones.
    for (const bone of first.bones) expect(a.root.getObjectById(bone.id)).toBe(bone)
    a.seek("Run", 0.2); b.seek("Run", 0.5)
    first.update(); skeletonsOf(b)[0].update()
    expect([...first.boneMatrices]).not.toEqual([...skeletonsOf(b)[0].boneMatrices])
  } finally { asset.dispose() }
})
