// How an imported bundle loads: a failed WASM download can be retried, and declared resources are
// requested together instead of one round trip after another.
import {expect, test} from "bun:test"
import {readFile} from "node:fs/promises"
import {adaptImportedCharacterBundle} from "./imported-character.js"
import {splitGlbToBundle} from "../../scripts/lib/gltf-resources-bundle.ts"

const fox = new Uint8Array(await readFile(new URL("../../fixtures/imported-character/fox.glb", import.meta.url)))

/** The Fox, texture-free for Bun, with its one buffer split into two declared resources. */
function foxBundle() {
  const {manifest, files, json} = splitGlbToBundle(fox)
  const [entry] = manifest.assets
  delete json.images; delete json.textures; delete json.samplers
  for (const material of json.materials ?? []) delete material.pbrMetallicRoughness?.baseColorTexture
  const [buffer] = json.buffers
  const [resource] = entry.resources.filter(({uri}) => uri === buffer.uri)
  json.buffers = [buffer, {...buffer, uri: "second.bin"}]
  entry.resources = [resource, {...resource, uri: "second.bin", path: "resources/second.bin"}]
  files.set("resources/second.bin", files.get(resource.path))
  files.set(entry.path, new TextEncoder().encode(JSON.stringify(json)))
  return {manifest, key: "fixture.character", files, entry}
}

test("a character loads after an earlier WASM download failed", async () => {
  // Its own process: the test files of one run share the module, and with it a loaded WASM.
  const script = `
    import {adaptPinnedCharacterSource} from "./inspection-character.js"
    const bytes = new Uint8Array(await Bun.file("../../fixtures/imported-character/RiggedFigure.source.glb").arrayBuffer())
    const pin = {sha256: new Bun.CryptoHasher("sha256").update(bytes).digest("hex"), byteLength: bytes.byteLength}
    const load = () => adaptPinnedCharacterSource(bytes, pin).then(asset => { asset.dispose(); return "loaded" }, error => error.message)
    const fetch = globalThis.fetch
    globalThis.fetch = async () => { throw new TypeError("offline") }
    const first = await load()
    globalThis.fetch = fetch
    console.log(JSON.stringify([first, await load()]))`
  const {stdout} = Bun.spawnSync([process.execPath, "-e", script], {cwd: import.meta.dir})
  expect(JSON.parse(stdout.toString())).toEqual([expect.stringMatching(/offline$/), "loaded"])
})

test("declared resources are requested together", async () => {
  const {files, entry, ...bundle} = foxBundle()
  let waiting = 0
  let releaseAll
  const all = new Promise(resolve => { releaseAll = resolve })
  const progress = []
  const readResource = async path => {
    if (path === entry.path) return files.get(path)
    waiting += 1
    if (waiting === 2) releaseAll()
    // Resolves only once both reads are in flight.
    await Promise.race([all, Bun.sleep(500).then(() => { throw new Error("resources are read one by one") })])
    return files.get(path)
  }
  const asset = await adaptImportedCharacterBundle({...bundle, readResource}, {onProgress: value => progress.push(value)})
  asset.dispose()
  expect(progress.map(({loadedBytes}) => loadedBytes)).toEqual([0, 1, 2].map(count => count * entry.resources[0].byteLength))
})
