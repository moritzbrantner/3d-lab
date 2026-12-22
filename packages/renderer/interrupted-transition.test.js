// Gameplay changes its mind mid-fade: a transition started while another one runs must continue
// from the pose on screen, not restart from the clip the first transition was leaving.
import {expect, test} from "bun:test"
import {readFile} from "node:fs/promises"
import {adaptImportedCharacterBundle} from "./imported-character.js"
import {splitGlbToBundle} from "../../scripts/lib/gltf-resources-bundle.ts"

const fox = new Uint8Array(await readFile(new URL("../../fixtures/imported-character/fox.glb", import.meta.url)))
const JOINTS = ["b_Head_05", "b_Tail03_014", "b_LeftHand_011"]

/** The Fox, texture-free for Bun. */
function foxBundle() {
  const {manifest, files, json} = splitGlbToBundle(fox)
  const [entry] = manifest.assets
  delete json.images; delete json.textures; delete json.samplers
  for (const material of json.materials ?? []) delete material.pbrMetallicRoughness?.baseColorTexture
  entry.resources = entry.resources.filter(resource => resource.uri === json.buffers[0].uri)
  files.set(entry.path, new TextEncoder().encode(JSON.stringify(json)))
  return {manifest, key: "fixture.character", readResource: async path => files.get(path)}
}

const positions = instance => JOINTS.flatMap(joint => instance.jointPosition(joint))
const largestMove = (a, b) => Math.max(...a.map((value, i) => Math.abs(value - b[i])))

test("a transition that interrupts another continues from the current pose", async () => {
  const asset = await adaptImportedCharacterBundle(foxBundle())
  try {
    const instance = asset.createInstance(), run = asset.createInstance()
    instance.seek("Survey", 0.5)
    instance.transition("Walk", 0.4)
    instance.advance(0.3)
    const shown = positions(instance)

    instance.transition("Run", 0.4)
    expect(positions(instance)).toEqual(shown)
    instance.advance(0.0001)
    // The Fox is about 80 units tall; a frame this short moves no joint visibly.
    expect(largestMove(positions(instance), shown)).toBeLessThan(0.1)

    // The interrupting fade still ends exactly on its own clip, and later fades start from clips.
    instance.advance(0.3999)
    run.seek("Run", 0.4)
    expect(largestMove(positions(instance), positions(run))).toBeLessThan(1e-3)
    instance.transition("Walk", 0.2); run.transition("Walk", 0.2)
    instance.advance(0.1); run.advance(0.1)
    expect(largestMove(positions(instance), positions(run))).toBeLessThan(1e-3)
  } finally { asset.dispose() }
})
