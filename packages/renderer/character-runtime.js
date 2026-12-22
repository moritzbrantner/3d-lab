// Internal shared character runtime for `./imported-character` and
// `./inspection-character`: one GPU decode, one Rust WASM pose authority, one
// instance shape. Not a public export; entry points own their admission gates.
import * as THREE from "three"
import {GLTFLoader} from "three/examples/jsm/loaders/GLTFLoader.js"
import {clone as cloneSkeleton} from "three/examples/jsm/utils/SkeletonUtils.js"
import init, {CharacterAsset} from "./imported-character-wasm/character.js"
import {disposeDecoded} from "./decoded-resources.js"
import {attachToJoint, matrixFrom} from "./imported-item.js"

/** Copy caller bytes so later caller mutation cannot change what is checked and parsed. */
export function copyBytes(source, fail) {
  if (source instanceof ArrayBuffer) return new Uint8Array(source.slice(0))
  if (ArrayBuffer.isView(source)) return new Uint8Array(source.buffer.slice(source.byteOffset, source.byteOffset + source.byteLength))
  return fail("source must be GLB bytes")
}
/**
 * Decode GPU resources once; the real Rust bridge owns all rig/clip/pose meaning.
 * `fail` throws with the caller's message prefix. Returns the unfrozen runtime
 * parts; the caller composes and freezes its public asset.
 */
export async function loadCharacterRuntime(bytes, fail, decoded) {
  let authority
  let gltf = decoded
  try {
    // `init` loads the WASM once and, after a failed load (for example offline), retries on the
    // next call. Caching its promise here would make that failure permanent.
    await init()
    authority = new CharacterAsset(bytes)
    gltf ??= await new GLTFLoader().parseAsync(bytes.buffer, "")
  } catch (error) {
    authority?.free()
    if (gltf) { disposeDecoded(gltf) }
    throw error
  }
  const metadata = JSON.parse(authority.metadata_json())
  const mapping = new Map()
  // Rust reports each skinned primitive by glTF mesh/primitive index; match decoded meshes
  // through the loader's own associations rather than traversal order.
  const primitiveOf = new Map(metadata.primitives.map((p, index) => [`${p.mesh}/${p.primitive}`, index]))
  let skinned = 0
  try {
    gltf.scene.traverse(node => { if (node.isSkinnedMesh) {
      const association = gltf.parser.associations.get(node)
      const primitive = primitiveOf.get(`${association?.meshes}/${association?.primitives ?? 0}`)
      if (primitive === undefined) { fail("decoded skinned mesh has no Rust-validated primitive") }
      // Existing weighted-skin policy: bind bounds are not conservative animated bounds (#66).
      node.frustumCulled = false
      if (!node.geometry.index) node.geometry.setIndex(new THREE.Uint32BufferAttribute(metadata.primitiveIndices[primitive], 1))
      // Consume Rust-normalized authored palette slots; never reinterpret active weights here.
      node.geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(metadata.gpuSkinIndices[primitive].flat(), 4))
      skinned += 1
    } })
    if (skinned !== metadata.primitives.length) { fail("decoded skinned meshes do not match the Rust-validated primitives") }
    gltf.scene.traverse(node => {
      const index = gltf.parser.associations.get(node)?.nodes
      if (index !== undefined) mapping.set(node, index)
    })
    // Rigid (unskinned) parts follow their decoded node's Rust local matrix like any other
    // scene node; each one Rust validated must have a decoded counterpart.
    const decodedNodes = new Set(mapping.values())
    if (!metadata.rigidMeshNodes.every(index => decodedNodes.has(index))) { fail("decoded scene is missing a Rust-validated rigid mesh node") }
  } catch (error) { disposeDecoded(gltf); authority.free(); throw error }
  const morphTargets = []
  gltf.scene.traverse(node => {
    for (const name of Object.keys(node.morphTargetDictionary ?? {})) if (!morphTargets.includes(name)) morphTargets.push(name)
  })
  Object.freeze(morphTargets)
  let disposed = false
  const instances = new Set()
  return {
    metadata,
    /** Morph target names across all meshes, in first-seen scene order. */
    morphTargets,
    // Authored glTF JSON (names as written, before any substitution).
    json: gltf.parser.json,
    createInstance({modelMatrix} = {}) {
      if (disposed) fail("asset disposed")
      if (modelMatrix !== undefined && (!Array.isArray(modelMatrix) || modelMatrix.length !== 16 || modelMatrix.some(v => !Number.isFinite(v)))) fail("model matrix must contain16 finite values")
      const scene = cloneSkeleton(gltf.scene)
      const root = new THREE.Group()
      if (modelMatrix) { root.matrix.fromArray(modelMatrix); root.matrixAutoUpdate = false }
      root.add(scene)
      const sourceNodes = new Map()
      // `cloneSkeleton` gives every skinned mesh its own skeleton. Meshes that share one glTF skin
      // keep sharing one here, so its bone texture is computed and uploaded once per frame.
      const skeletons = new Map()
      const pair = (original, copy) => {
        if (mapping.has(original)) sourceNodes.set(mapping.get(original), copy)
        if (original.isSkinnedMesh) {
          const shared = skeletons.get(original.skeleton)
          if (shared) copy.skeleton = shared
          else skeletons.set(original.skeleton, copy.skeleton)
        }
        original.children.forEach((child, i) => pair(child, copy.children[i]))
      }
      pair(gltf.scene, scene)
      // Cloned meshes own their influence arrays, so morph weights are per instance.
      const morphMeshes = []
      scene.traverse(node => { if (node.morphTargetDictionary && node.morphTargetInfluences) morphMeshes.push(node) })
      const pose = authority.create_instance()
      let instanceDisposed = false
      const apply = () => {
        const matrices = pose.local_matrices()
        metadata.sourceNodes.forEach((sourceIndex, canonical) => {
          const node = sourceNodes.get(sourceIndex)
          if (node) {
            node.matrix.fromArray(matrices, canonical * 16)
            node.matrixAutoUpdate = false
            node.matrixWorldNeedsUpdate = true
          }
        })
        root.updateMatrixWorld(true)
      }
      const update = (method, ...args) => {
        if (instanceDisposed || disposed) fail("instance disposed")
        pose[method](...args)
        apply()
      }
      const attachments = new Set()
      const jointNode = name => {
        const canonical = metadata.nodeNames.indexOf(name)
        if (canonical < 0 || metadata.nodeNames.lastIndexOf(name) !== canonical) fail(`character has no unique joint ${name}`)
        return sourceNodes.get(metadata.sourceNodes[canonical]) ?? fail(`joint ${name} has no decoded node`)
      }
      const instance = {root,
        /** Parent an item instance under `joint`; its `frame` lands on the `socket` transform. */
        attach(item, {joint, socket, frame = "grip"} = {}) {
          if (instanceDisposed || disposed) fail("instance disposed")
          if (typeof joint !== "string") fail("attachment joint must be a joint name")
          const handle = attachToJoint(jointNode(joint), item, {frame, socketMatrix: socket === undefined ? new THREE.Matrix4() : matrixFrom(socket, "socket", fail)}, fail)
          const attachment = Object.freeze({joint, frame, detach() { handle.detach(); attachments.delete(attachment) }})
          attachments.add(attachment)
          return attachment
        },
        /**
         * Replace every morph target influence: all reset to 0, then each named target in
         * `weights` ({name: weight}) is set on every mesh that declares it.
         */
        setMorphWeights(weights = {}) {
          if (instanceDisposed || disposed) fail("instance disposed")
          if (weights === null || typeof weights !== "object" || Array.isArray(weights)) fail("morph weights must be an object of name: weight")
          for (const [name, weight] of Object.entries(weights)) {
            if (!Number.isFinite(weight)) fail(`morph weight ${name} must be finite`)
            if (!morphTargets.includes(name)) fail(`character has no morph target ${name}`)
          }
          for (const mesh of morphMeshes) {
            mesh.morphTargetInfluences.fill(0)
            for (const [name, weight] of Object.entries(weights)) {
              const index = mesh.morphTargetDictionary[name]
              if (index !== undefined) mesh.morphTargetInfluences[index] = weight
            }
          }
        },
        seek: (clip, seconds) => update("seek", clip, seconds),
        transition: (clip, seconds) => update("transition", clip, seconds),
        advance: seconds => update("advance", seconds),
        /** Rust layered IK over every sampled pose; `[]` clears. Invalid layers throw, pose unchanged. */
        setIk: layers => {
          if (!Array.isArray(layers)) fail("IK layers must be an array")
          update("set_ik", JSON.stringify(layers))
        },
        ikReport() {
          if (instanceDisposed || disposed) fail("instance disposed")
          return JSON.parse(pose.ik_report_json())
        },
        jointPosition(name) {
          if (instanceDisposed || disposed) fail("instance disposed")
          return [...pose.joint_position(name)]
        },
        dispose() { if (instanceDisposed) return; for (const attachment of [...attachments]) attachment.detach(); instanceDisposed = true; root.removeFromParent(); scene.traverse(node => { if (node.skeleton) { node.skeleton.dispose() } }); pose.free(); instances.delete(instance) },
      }
      apply()
      instances.add(instance)
      return instance
    },
    dispose() {
      if (disposed) return
      disposed = true
      for (const instance of instances) instance.dispose()
      disposeDecoded(gltf)
      authority.free()
    },
  }
}
/** Submit through the existing public renderer; no separate context or animation loop. */
export function renderImportedCharacterInstances(renderer, {camera, instances}) {
  return renderer.renderImportedRoots({camera, roots:instances.map(instance => instance.root)})
}
