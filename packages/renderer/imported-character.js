import {copyBytes, loadCharacterRuntime, renderImportedCharacterInstances} from "./character-runtime.js"
import {sha256Hex} from "./content-hash.js"
import {assembleGlb, bundleEntry, referencedResources} from "./bundle-glb.js"
import {loadImportedItem, loadDecodedItem} from "./imported-item.js"
import {bindSharedAnimations, loadDownloadBundle, loadKtx2BundleEntry, downloadEntry} from "./download-bundle.js"

function fail(message) { throw new Error(`imported character: ${message}`) }
function provenanceOf(bytes, provenance) {
  const output = provenance?.result?.outputs?.output
  if (!output || output.byteLength !== bytes.byteLength || output.sha256 !== sha256Hex(bytes)) fail("output integrity does not match provenance")
  if (output.metadata?.operation !== "scene.import.gltf" || output.metadata?.operationVersion !== "2" || provenance.analysis?.observations?.accepted !== true ||
      provenance.result.observations?.validatorWarnings?.length !== 0 || provenance.result.observations?.outputValidatorWarnings?.length !== 0 ||
      !provenance.source?.metadata?.license || !provenance.source?.metadata?.provider || output.metadata.sourceSha256 !== provenance.source.sha256 ||
      JSON.stringify(provenance.identity?.inputs?.source) !== JSON.stringify(provenance.source)) fail("validated import provenance is required")
  return structuredClone(provenance)
}
/** Decode GPU resources once; the real Rust bridge owns all rig/clip/pose meaning. */
export async function adaptImportedCharacter(source, options = {}) {
  const bytes = copyBytes(source, fail)
  const provenance = provenanceOf(bytes, options.provenance)
  const runtime = await loadCharacterRuntime(bytes, fail)
  const {metadata} = runtime
  if (metadata.clips.length === 0) { runtime.dispose(); fail("character has no animation clips") }
  const retained = {
    resourceKey: `glb-sha256:${sha256Hex(bytes)}`,
    provenance: Object.freeze(provenance),
    // Authored skin slots remain distinct from full structural scene nodes.
    skinNodes: Object.freeze([...metadata.skinNodes]),
    morphTargets: runtime.morphTargets,
    clips: Object.freeze(metadata.clips.map(clip => Object.freeze(clip))),
    createInstance: runtime.createInstance,
    dispose: runtime.dispose,
  }
  return Object.freeze(retained)
}
function toBytes(value, what) {
  if (value instanceof ArrayBuffer) return new Uint8Array(value)
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
  return fail(`${what} must resolve to bytes`)
}
/**
 * Load one character from an unpacked asset-tooling `gltf-resources-v1` bundle. Only the
 * entry's glTF, its `<key>.clips/<family>` clip libraries and the resources they declare are read, through the caller's
 * `readResource(path)`; there is no implicit network access. Byte lengths are checked;
 * content verification (asset-tooling `verifyAssetBundle`) stays the consumer's choice.
 */
export async function adaptImportedCharacterBundle(bundle, options = {}) {
  const onProgress = typeof options.onProgress === "function" ? options.onProgress : () => {}
  const {entry, key, variant, glb, gltf} = bundle?.manifest?.schema === "asset-downloads-v1"
    ? await loadDownloadBundle(bundle, options, fail, true)
    : await readBundleGlb(bundle, onProgress, options, true)
  const manifest = bundle.manifest
  const runtime = await loadCharacterRuntime(glb, fail, gltf)
  const {metadata} = runtime
  if (metadata.clips.length === 0) { runtime.dispose(); fail("character has no animation clips") }
  return Object.freeze({
    resourceKey: `bundle:${key}/${variant}:${entry.sha256 ?? sha256Hex(glb)}`,
    provenance: Object.freeze(structuredClone({bundle: {profile: manifest.profile ?? manifest.schema, key, variant, sha256: entry.sha256, source: entry.source}})),
    skinNodes: Object.freeze([...metadata.skinNodes]),
    morphTargets: runtime.morphTargets,
    clips: Object.freeze(metadata.clips.map(clip => Object.freeze(clip))),
    createInstance: runtime.createInstance,
    dispose: runtime.dispose,
  })
}
/**
 * Read one bundle entry's glTF and declared resources into in-memory GLB bytes. An entry with KTX2 textures
 * (`KHR_texture_basisu`) is decoded once by Three.js, like a download entry, and also returns that `gltf`.
 * A character also takes the bundle's shared clip libraries, `<key>.clips/<family>` (asset-tooling #775:
 * skeleton nodes and one family's clips, no mesh), bound by unique joint name like the download path's clips.
 */
async function readBundleGlb(bundle, onProgress, options = {}, character = false) {
  const {manifest, key, variant = "default", readResource} = bundle ?? {}
  if (typeof readResource !== "function") fail("bundle readResource must be a function")
  const entry = bundleEntry(manifest, key, variant, fail)
  const readJson = async source => {
    const bytes = toBytes(await readResource(source.path), "bundle glTF")
    try { return JSON.parse(new TextDecoder().decode(bytes)) } catch { return fail(`bundle glTF ${source.path} is not JSON`) }
  }
  const json = await readJson(entry)
  const libraries = character
    ? manifest.assets.filter(asset => asset?.key === `${key}.clips`).map(asset => bundleEntry(manifest, asset.key, asset.variant, fail))
    : []
  const libraryJson = await Promise.all(libraries.map(readJson))
  const declared = new Map()
  for (const resource of [
    ...referencedResources(json, entry, fail),
    ...libraries.flatMap((library, index) => referencedResources(libraryJson[index], library, fail)),
  ]) declared.set(resource.uri, resource)
  const resources = [...declared.values()]
  const totalBytes = resources.reduce((sum, resource) => sum + resource.byteLength, 0)
  let loadedBytes = 0
  onProgress({loadedBytes, totalBytes})
  const bytesByUri = new Map()
  await Promise.all(resources.map(async resource => {
    const bytes = toBytes(await readResource(resource.path), `bundle resource ${resource.path}`)
    if (bytes.byteLength !== resource.byteLength) fail(`bundle resource ${resource.path} has ${bytes.byteLength} bytes, declared ${resource.byteLength}`)
    bytesByUri.set(resource.uri, bytes)
    loadedBytes += bytes.byteLength
    onProgress({loadedBytes, totalBytes})
  }))
  for (const clips of libraryJson) bindSharedAnimations(json, clips, fail)
  const identity = libraries.length === 0 ? entry : {
    ...entry,
    sha256: sha256Hex(new TextEncoder().encode([entry.sha256, ...libraries.map(library => `${library.variant}:${library.sha256}`)].join("\n"))),
  }
  if ((json.extensionsUsed ?? []).includes("KHR_texture_basisu")) return {entry: identity, key, variant, ...await loadKtx2BundleEntry(json, bytesByUri, options, fail)}
  return {entry: identity, key, variant, glb: assembleGlb(json, bytesByUri, fail)}
}
/**
 * Load one static, unskinned item (weapon, shield, prop) from an unpacked asset-tooling
 * `gltf-resources-v1` bundle. Instances share geometry and materials and expose the item's
 * named frames (for example `grip`) for `ImportedCharacterInstance.attach`.
 */
export async function adaptImportedItemBundle(bundle, options = {}) {
  const onProgress = typeof options.onProgress === "function" ? options.onProgress : () => {}
  if (bundle?.manifest?.schema === "asset-downloads-v1") {
    const {gltf, key, variant, glb} = await loadDownloadBundle(bundle, options, fail, false)
    return loadDecodedItem(gltf, `bundle:${key}/${variant}:${sha256Hex(glb)}`, fail)
  }
  const {entry, key, variant, glb, gltf} = await readBundleGlb(bundle, onProgress, options)
  if (gltf) return loadDecodedItem(gltf, `bundle:${key}/${variant}:${entry.sha256}`, fail)
  return loadImportedItem(glb, `bundle:${key}/${variant}:${entry.sha256}`, fail)
}
/** Read one named attachment (for example `humanoid-sockets`) of a bundle entry as JSON. */
export async function readBundleAttachment({manifest, key, variant = "default", name, readResource}) {
  if (typeof readResource !== "function") fail("bundle readResource must be a function")
  if (manifest?.schema === "asset-downloads-v1") {
    const entry = downloadEntry(manifest, key, variant, fail)
    const path = `${key}.${variant}.${name}.json`
    if (!entry.files.includes(path)) { fail(`bundle entry ${key}/${variant} has no ${name} attachment`) }
    return JSON.parse(new TextDecoder().decode(toBytes(await readResource(path), `bundle attachment ${name}`)))
  }
  const entry = bundleEntry(manifest, key, variant, fail)
  const attachment = (entry.attachments ?? []).find(item => item?.name === name) ?? fail(`bundle entry ${key}/${variant} has no ${name} attachment`)
  if (attachment.mediaType !== "application/json") fail(`bundle attachment ${name} is not JSON`)
  const bytes = toBytes(await readResource(attachment.path), `bundle attachment ${name}`)
  if (bytes.byteLength !== attachment.byteLength) fail(`bundle attachment ${name} has ${bytes.byteLength} bytes, declared ${attachment.byteLength}`)
  try { return JSON.parse(new TextDecoder().decode(bytes)) } catch { return fail(`bundle attachment ${name} is not JSON`) }
}
export {renderImportedCharacterInstances}
