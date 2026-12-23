# Reusable browser renderer frame contract

`@moritzbrantner/three-d-renderer` (`packages/renderer`) adapts caller-owned frames to Three.js. Callers own camera matrices, transforms, scene composition, and presentation policy such as time of day or which effects glow. The renderer owns validation at the GPU boundary, Three.js object and resource lifetime, caching, and the concrete lights and materials that realize the frame.

## Frames are declarative

`ThreeSceneRenderer.render(frame)` receives a complete `RendererFrame`:

- `camera` — explicit view and WebGPU-depth projection matrices;
- `nodes` — every scene node to draw, identified by stable ids. A node missing from the frame is removed;
- `instanceBatches` (optional) — many copies of one geometry drawn through one instanced mesh per batch, identified by batch ids (see [`performance-observability.md`](performance-observability.md#instance-batches)). A batch missing from the frame is removed;
- `environment` (optional) — background, lights, fog, and the sun's shadow frame; and
- `effects` (optional) — cosmetic baked-flipbook effects (see [Cosmetic flipbook effects](#cosmetic-flipbook-effects)). Omitting it releases every effect resource.

Nodes and instance batch instances share one transform composition (a `modelMatrix`, or a translation/rotation/scale `transform`), so both place geometry identically. The environment applies to batches exactly as to nodes: they are lit by the same sky and sun, fogged by the same fog, and cast and receive shadows inside the same shadow frame whenever the renderer `shadows` option is on.

The environment follows the same rule as nodes: it describes the whole frame. Every omitted environment field, or an omitted environment, renders that field's renderer default. Callers therefore resend their environment each frame (reusing the same object is fine) rather than issuing incremental commands. `renderCamera(camera)` redraws the last submitted nodes and environment with a new camera only, so it is valid only while both are unchanged: a frame whose environment may differ, such as each step of a day/night cycle or a shadow focus following the viewer, must go through `render(frame)`.

`prepare(frame, {roots})` submits a frame and imported roots exactly as `renderImportedRoots` and `render` would, without drawing. It resolves once every program they draw with is compiled (through the renderer's `prepare` option, by default `WebGLRenderer.compileAsync`, in parallel where the browser has `KHR_parallel_shader_compile`) and every material texture is uploaded, so the first `render` of that content does not stall on shader compilation or uploads. Its observations are those of the submission. The scene holds the prepared content at once, so callers render nothing else until it resolves: a different frame would evict its resources again. A renderer created with a `draw` option that sets its own materials or defines while it draws (a lighting pipeline with its own shadow and HDR passes) passes a matching `prepare(renderer, scene, camera)` option, such as render-engine's `Lighting.prepare`: `compileAsync` would compile variants that `draw` never uses and leave the ones it does use to link on the first frame.

`validateRenderFrame` rejects malformed input with `ThreeRendererContractError` before any Three.js state changes. It checks every mesh vertex and batch instance. `render(frame)` applies the same contract once per payload: a mesh payload is validated when its `resourceKey` is uploaded, and batch instances when their `revision` changes. Frames that reuse an uploaded `resourceKey` or an unchanged `revision` are checked by key and revision only, so per-frame validation work does not grow with static vertex or instance counts.

## Environment

| Field | Meaning | Default | Validation |
| --- | --- | --- | --- |
| `background` | Clear color | Renderer `background` option (`#0c111a`); transparent when the renderer was created with `alpha` | 24-bit integer or `#RRGGBB` |
| `sky` | Hemisphere light `{skyColor, groundColor, intensity}` | `#ffffff`, `#334433`, 1.7 | colors as above; intensity finite, `>= 0` |
| `sun` | Directional key light `{direction, color, intensity}` | direction (10, 18, 8), `#ffffff`, 2.2 | direction three finite numbers, non-zero; intensity finite, `>= 0` |
| `fog` | Linear fog `{color, near, far}`; `null` disables it | no fog | `0 <= near < far`, finite |
| `shadowFocus` | World point the sun's shadow camera is centred on | origin | three finite numbers |
| `shadowExtent` | Half-width of the square shadow region around the focus | 5 | finite, `> 0` |
| `shadowCasterReach` | How far beyond the shadow region, toward the sun, occluders still cast into it | `shadowExtent` | finite, `>= 0` |

`sun.direction` points from the scene toward the sun; only its direction is used. A supplied `sky`, `sun`, or `fog` must be complete.

### Sun placement and the shadow frame

The directional light's target is `shadowFocus`. The light sits on the ray from the focus toward the sun at distance `max(|(10, 18, 8)|, shadowExtent + shadowCasterReach + 0.5)`. Its orthographic shadow camera spans `±shadowExtent` across the light axis, with near 0.5 and far `max(500, distance + 2 * shadowExtent)`. Every point within `shadowExtent` of the focus therefore falls inside the shadow map, and so does every occluder within `±shadowExtent` of the light axis that lies less than `distance − 0.5` from the focus along the sun direction, which is at least `shadowCasterReach` beyond the region's sun-facing edge. Occluders farther toward the sun are behind the near plane: Three.js culls or clips them and they cast no shadow, so their shadows appear only once the focus moves close enough. With all shadow fields omitted (extent 5, reach 5) this is exactly Three.js's default directional shadow camera and the historical light position (10, 18, 8), so a frame without an environment renders as before; that default reaches only about 21.6 units from the focus toward the sun.

For worlds larger than one shadow map, move `shadowFocus` with the viewer each frame and choose an extent that covers the area where shadows matter. Choose `shadowCasterReach` independently from the tallest occluder and the lowest sun: an occluder of height `h` shades ground up to about `h / sin(elevation)` away along the sun direction, so a 10-unit tree under a 15° evening sun needs a reach of about 40. A larger reach does not change the shadow map's resolution across the region; it only lengthens the depth range. Shadows are drawn only when the renderer was created with `shadows: true`; the environment moves the shadow frame but does not enable shadow mapping. The renderer does not snap the focus to shadow texels, so a continuously moving focus can make shadow edges shimmer slightly; shadow map size and bias remain Three.js defaults.

### Change tracking

The renderer creates one hemisphere light, one directional light, one `Fog`, and one background `Color` for its lifetime and never replaces them. Each frame it compares the submitted values with the values it last applied and writes only what differs. An unchanged environment, including an equal environment submitted as a new object, performs no Three.js writes, and applying it allocates nothing. Colors compare by their submitted representation, so `0xffffff` after `"#ffffff"` counts as a change.

`RendererWorkObservations.environmentUpdateCount` reports how many of the five environment components had state rewritten in the frame: background, sky light, sun light (color/intensity), sun placement (direction, shadow focus, extent, and caster reach), and fog. It is 0 for an unchanged environment and for `renderCamera`.

Changing fog color or distances only updates uniforms. Turning fog on or off changes the shader variant of every material, lit or unlit, which costs a program switch (and a compile the first time). Toggle it rarely; fade fog by moving `near`/`far` instead.

## Scene node materials

A node's `color`, `opacity`, `wireframe`, and shading select its material:

- **lit** (default): Three.js `MeshStandardMaterial` with the historical roughness 0.86 and metalness 0.02;
- **emissive**: `emissive: color` adds self-illumination to the lit result. It is not scaled by lights, shadows, or vertex colors, so it keeps glowing spell effects visible at night; and
- **unlit**: `unlit: true` draws the flat node color (times vertex colors) with `MeshBasicMaterial`, ignoring lights and shadows. Use it for markers, selection circles, and similar elements that must read the same in any lighting.

Every node is single-sided (back faces culled) unless it sets `doubleSided: true`; instance batches take the same flag.

A node's or batch's optional `name` (a non-empty string) becomes its Three.js mesh `name`, for inspection and draw profiles that group by name; it defaults to the `id` and changes nothing that is drawn. An optional `userData` object replaces the mesh's Three.js `userData` while given (the renderer itself never reads it), so a consumer's `draw` can mark meshes, for example with its lighting's shadow opt-outs.

`unlit` and `emissive` are mutually exclusive; the types forbid the combination and validation rejects it. Fog applies to every material, so distant effects fade with the world. Shadow casting follows the renderer `shadows` option for all nodes, including emissive and unlit ones; unlit nodes never show received shadows.

Materials are cached by their parameters, not by node: nodes with equal color, opacity, wireframe mode, sidedness, vertex-color use, and shading (including the emissive color) share one material, and the material is evicted when no node uses it. Vertex-color use is read from the cached geometry bound to the node, not from the submitted payload, so the material and geometry always agree on whether a color attribute exists. Colors in the key compare by their submitted representation, like the environment. Adding emissive or unlit nodes therefore adds one material per distinct parameter set, visible through `materialCreateCount` and `liveMaterialCount`.

Instance batches always use the default **lit** material, in white, through the same material cache: the batch color and per-instance color overrides are uploaded as instance colors that multiply it. Batches take no `emissive` or `unlit` shading. Their material key holds opacity, wireframe mode, sidedness, and vertex-color use of the bound batch geometry, so batches that differ only in color share one material, a batch on a vertex-colored mesh never shares a material with a batch on a mesh without colors, and a batch may share its material with a white lit node of equal parameters. Vertex colors on a batch mesh multiply the instance color in linear space, just as they multiply a node color.

## Indexed mesh geometry and vertex colors

A `kind: "mesh"` geometry carries positions, triangle indices, optional aligned normals, optional aligned `uvs` (UV0, materialized as the `uv` attribute for future textured materials; no current material samples them), and optional aligned `colors`. The renderer validates structural safety when it uploads a `resourceKey` and materializes one Three.js `BufferGeometry` per `resourceKey`.

`resourceKey` identifies the exact payload: positions, indices, normals, uvs, and colors. The geometry cache is keyed on it alone and never compares buffers, so two payloads that differ in any attribute, such as the same terrain recolored for a season, must use different keys. A key reused with different contents keeps rendering the cached payload, including its colors or lack of them, until no node uses the key and it is evicted. Content-derived keys (for example a hash of the encoded payload) satisfy this by construction.

`colors` are per-vertex sRGB components in `0..1`, the same color space as `#RRGGBB` node colors: the vertex color `[0x5a/255, 0x8f/255, 0x3c/255]` renders like the node color `#5a8f3c`. They are converted to the linear Three.js working color space once at materialization. Interpolation across triangles and multiplication by the node color both happen in that linear space, like all Three.js shading. Terrain or props colored per vertex therefore normally use the neutral node color `#ffffff`, while any other node color tints the whole mesh (`#808080` times `#339966` renders as `#144a2f`, not the sRGB-space product `#1a4d33`).

## Static GLB assets

`@moritzbrantner/three-d-renderer/static-glb` turns one already validated, self-contained static GLB (for example an asset-tooling rock or tree) into the renderer descriptors above, so games consume such assets without a local glTF parser or lowering code.

- `adaptStaticGlb(bytes, {resourceKey?})` validates and lowers the GLB **once** and returns a deeply frozen `StaticGlbAsset`: the default scene's nodes (index, name, parent, children, local and asset-space matrices), factor-only materials, drawables (one per node × mesh primitive, each with its asset-space matrix, shared `IndexedMeshGeometry`, material, and local bounds), conservative asset-space bounds, and the optional extensions it did not apply.
- `staticGlbSceneNodes(asset, {id, modelMatrix | transform, filter?, ...})` produces scene nodes for one placement; `staticGlbInstanceBatches(asset, {id, instances, revision?, filter?, ...})` produces one instance batch per drawable for many placements. Both compose the placement with each drawable's matrix and reuse the asset's geometry objects. `filter` selects drawables (for example by node). Placements follow the renderer's `validateTransform` rules (finite values, positive scale, non-zero rotation quaternion) before composing, so a zero quaternion is rejected rather than normalized to identity, and a composed matrix that overflows is rejected; every rejection, including a malformed placement, filter, or asset, is a `StaticGlbContractError`. Neither reparses anything, so camera-only and transform-only frames create no geometry or material.

**Identity.** The asset `resourceKey` is the caller's content identity (such as asset-tooling's SHA-256) or, by default, `glb-sha256:<hex>` of the exact bytes. Each primitive's geometry key is `<resourceKey>#mesh=<m>/primitive=<p>`, so nodes reusing one glTF mesh, and every placement of the asset, share one renderer geometry, and different bytes never collide. Materials need no key: equal factors share one cached material through the normal material key.

For textured props, use `adaptImportedItemBundle` from the imported-character entry point. The immutable descriptor API below stays factor-only.

**Lowering.** Hierarchy and TRS/matrix transforms compose parent-first into column-major asset-space matrices. POSITION, NORMAL, TEXCOORD_0 and COLOR_0 become positions, normals, `uvs`, and `colors`; glTF's linear COLOR_0 (alpha dropped, since only OPAQUE is accepted) is converted to the sRGB components the mesh contract expects, and non-indexed primitives get sequential indices. TANGENT is checked for alignment and finiteness (like `three-d-core`'s `Tangent4` validation) but not carried, because it serves only normal maps, which are rejected. A material's linear `baseColorFactor` becomes the sRGB node `color` and `doubleSided` is applied; nothing else shapes shading, so lowered nodes and batches always use the default lit material. `metallicFactor` and `roughnessFactor` are preserved on the material for inspection but not rendered: the lit material keeps its fixed roughness/metalness for descriptor submissions. A primitive without a material uses the glTF default (white, single-sided).

**Deliberate failures.** `StaticGlbContractError` (a `ThreeRendererContractError`) rejects malformed containers (magic, version, length, JSON or BIN chunk), buffers with URIs, images with external (non-`data:`) URIs even when unused, every required extension (for example Draco or meshopt compression, or `KHR_materials_unlit`), any material texture, a non-zero `emissiveFactor`, non-OPAQUE alpha, skins, `JOINTS_0`/`WEIGHTS_0`, animations, morph targets, non-triangle primitives, attributes beyond POSITION/NORMAL/TANGENT/TEXCOORD_0/COLOR_0, missing POSITION or NORMAL (flat-normal generation is not implemented), malformed JSON entries (a non-object material, mesh, primitive, node, scene, buffer, bufferView, or accessor, a non-array list, or a missing byte count), zero-initialized accessors (no `bufferView` and no `sparse`) referenced by a primitive, accessor encodings outside glTF 2.0 core for their semantic (for example quantized POSITION, normalized floats, unnormalized integer colors/UVs, or non-integer indices), misaligned attributes, out-of-range indices, non-finite values in any read accessor (including TANGENT and the COLOR_0 alpha, which are checked before being dropped), zero or overflowing node rotations, asset-space matrices that overflow, nodes with both matrix and TRS or more than one parent, a default-scene root listed more than once (its drawables would repeat renderer node IDs), dangling references, and a default scene without mesh primitives. Optional extensions are ignored as glTF permits and listed in `ignoredExtensions`; every extension declaration is stripped before `GLTFLoader` decodes, so an optional extension such as Draco with core fallback attributes is read from the core accessors, as the Rust loader does. Placement and batch `opacity`, `wireframe`, `visible` and `revision` are validated like the renderer's own rules and fail as `StaticGlbContractError`. The separate imported-item path handles textures and alpha masks.

**Emissive and unlit.** The adapter deliberately does not map glTF emissive or `KHR_materials_unlit`, even though renderer nodes accept `emissive` and `unlit`. `three-d-formats` rejects any non-zero `emissiveFactor` (`UnsupportedMaterialFeature`) and enables no glTF extension, so it rejects a required `KHR_materials_unlit` and ignores an optional one; the `three-d-assets` material model has no emissive or unlit field. Interpreting either here would make the browser a second authority over which assets are supported and how they shade. The adapter therefore rejects a non-zero `emissiveFactor` and every required extension, and reports an optional `KHR_materials_unlit` in `ignoredExtensions` while rendering the material lit, exactly as the Rust loader treats it. Emissive or unlit GLB materials become supported only after the Rust material model owns those semantics (with #86 or a dedicated follow-up); the adapter then lowers them from that rule.

**Authority.** The descriptor adapter mirrors the supported boundary of the Rust `three-d-formats` glTF loader rather than defining a new semantic model: the browser cannot call the Rust crates (there is no WASM build), and `three-d-formats` lowers meshes and materials into `three-d-assets` but does not own a node hierarchy. Three.js `GLTFLoader` is therefore used **only** to decode the GLB container and accessors (strides, normalized and sparse data); hierarchy, transforms, materials, identity, and rejections are lowered from the glTF JSON here. Asset acquisition, provenance, and normalization stay in asset-tooling. Native parity is not claimed: the `wgpu` example does not consume GLB assets, and a native static-asset path would lower through `three-d-formats` plus a scene-layer node hierarchy.

## Cosmetic flipbook effects

`frame.effects` draws short cosmetic effects such as an impact puff as camera-facing quads that play a baked atlas. Effects are presentation only: the consumer supplies triggers, origins, and its cosmetic clock; the renderer never performs hit detection, owns game randomness, or feeds anything back into simulation. Dropping, disabling, or failing to draw an effect never changes a game outcome. The renderer had no sprite or billboard path before this; effects reuse the instanced-mesh and resource-observation patterns of instance batches instead of adding a particle engine.

```ts
effects: {
  time: number                 // cosmetic clock, same units as startTime/duration
  enabled?: boolean            // false: draw nothing and dispose every effect resource
  maxInstances?: number        // caller budget (e.g. reduced intensity), capped by the renderer option
  atlases: RendererEffectAtlas[]       // {resourceKey, width, height, pixels, columns, rows, frameCount?, filter?}
  instances: RendererEffectInstance[]  // {id, atlas, space: "world", origin, startTime, duration, loops?, scale, color?, opacity?}
  bursts?: RendererEffectBurst[]       // {id, atlas, space: "world", origin, startTime, seed, scale, color?, opacity?} & BurstPreset
}
```

Every drawn quad — a single effect or one burst particle — is a **billboard**; budgets and observation counts are in billboards.

### Atlas identity and resources

An atlas is RGBA sRGB `pixels` (top row first, `width * height * 4` bytes) divided into `columns x rows` cells; frames are numbered row-major from the top-left cell and `frameCount` (default `columns * rows`) may leave trailing cells unused. `width` and `height` must be multiples of `columns` and `rows`, so every texel belongs to exactly one cell.

`filter` defaults to `"linear"`. Bilinear filtering blends each sample with its neighboring texels, so a rectangle spanning a cell's exact boundaries would mix in the adjacent frame's color and alpha at the quad edges. Linear atlases therefore sample each frame through a rectangle inset by half a texel on every side (`flipbookFrameRect(layout, frame, target, {width, height})`): edge samples land on the outermost texel centers of their own cell, so atlases need no padding between frames. The outer half texel of each frame is clamped rather than stretched, which is invisible for the usual transparent or soft frame borders. `"nearest"` atlases sample the exact cell. Textures have no mipmaps, so minification never reaches beyond those neighbors either. `resourceKey` identifies the exact pixels and layout, like a mesh `resourceKey`: the renderer uploads one texture per key and never compares pixels again. Per declared atlas it owns one texture, one unlit transparent material (no depth writes; fog applies), one quad geometry with per-instance frame and opacity attributes, and one instanced mesh with fixed capacity `maxEffectInstances`. These are shared by every effect on that atlas and kept while the atlas stays declared, even with no active effect (the mesh is then hidden and costs no draw). An atlas missing from `effects.atlases`, an omitted `effects`, or `enabled: false` disposes all four resources in that frame. Consumers release GPU memory after a session or when effects are switched off by no longer declaring the atlas.

### Timing and frame selection

Sampling is stateless and lives in the renderer-independent `flipbook.js` module (package subpath `./flipbook`), which asset tooling can call to bake or check frames:

- `age = effects.time - startTime`. Negative ages are **pending** and draw nothing.
- `0 <= age < duration * loops` is **active**: `frame = min(frameCount - 1, floor((age mod duration) / duration * frameCount))`. `loops` defaults to 1 and must be a positive integer, so every effect has a bounded lifetime.
- `age >= duration * loops` is **expired** and draws nothing.

The frame depends only on the submitted time, never on previous frames, so seeking, pausing, replaying, and any partition of updates produce identical output. Replay or reset is a new `startTime`; cancellation is omitting the effect. Ages exactly on a frame boundary follow the IEEE double result of the formula (sample mid-frame in tests). Non-finite time, `startTime`, `duration`, or age are rejected.

### Seeded bursts

A burst (Zoo's keeper dust/leaf/splash is the first consumer) emits `count` independently moving particles on the same atlas resources. Its motion is a `BurstPreset` — `count` (1..`MAX_BURST_PARTICLES` = 256), `lifetime`, `emitDuration?` (0), `speed` (number or `[min, max]`), `direction?` (`[0, 1, 0]`), `spread?` (cone half-angle, PI), `gravity?` (`[0, 0, 0]`), `endScale?` (1), `fadeOut?` (false) — validated by `compileBurst` and sampled by `sampleBurstParticle(layout, burst, index, time)` in `./flipbook`, again without Three.js, so asset tooling can bake or preview the same particles:

- Particle `i` starts at `startTime + emitDuration * i / count` and is pending, active for `lifetime`, then expired, like a single effect with one loop of `duration = lifetime`.
- Its direction is uniform over the spherical cap of half-angle `spread` around `direction` and its speed uniform in `[min, max]`, both drawn once from a 32-bit integer hash of `(seed, i, channel)`. `offset = velocity * age + gravity * age² / 2` from `origin`; size multiplier `1 + (endScale - 1) * progress`; alpha multiplier `1 - progress` with `fadeOut`, else 1.

Every value is a closed form of `(burst, i, time)`, so seeking, update partitions, frame rate, and drops never change a particle; equal `seed` and `startTime` replay the same burst, and a new `startTime` or `seed` is a new one. The seed is a cosmetic value the consumer chooses (for example a hash of the trigger); it never comes from or advances game RNG. There is no drag, collision, rotation, or per-particle color.

### Space, appearance, and culling

`space` must be `"world"`; `origin` is the quad center in world space. Effects attached to a moving node are composed into a world origin by the consumer, which keeps transform authority outside the renderer. The quad is oriented in view space in the vertex shader, so it faces any camera, including a `renderCamera` redraw, with no CPU work or buffer upload per camera change. `scale` is the world-space quad size (one number for a square or `[width, height]`). `color` multiplies the atlas in linear space like instance colors, and `opacity` multiplies atlas alpha. Frustum culling uses each atlas mesh's bounding sphere over live effect origins with the unit quad's circumscribed radius, which bounds every orientation.

### Budget and drop policy

`ThreeSceneRendererOptions.maxEffectInstances` (default 64) caps active billboards per frame across all atlases and is each atlas mesh's capacity, so effects never grow GPU buffers. `effects.maxInstances` lowers the cap for one frame, for example for a reduced-intensity setting (`0` draws nothing but keeps atlas resources); `enabled: false` is the reduced-motion off switch and also releases them. When more billboards are active than the budget allows, the newest (start time — a particle's own start — descending, then `id` ascending, then particle index ascending) are kept and the rest are dropped for that frame; the kept set does not depend on submission order.

### Flipbook input from asset tooling

A flipbook produced by an effect recipe (asset-tooling#136) is consumed as a `RendererEffectAtlas`: the consumer decodes the atlas image to top-row-first RGBA bytes and passes them with the recipe's `columns`, `rows`, `frameCount`, and `filter`, using a `resourceKey` that names the exact released file (for example its content hash). A recipe's particle behavior is a `BurstPreset` passed through unchanged; per trigger the consumer adds `id`, `atlas`, `origin`, `startTime`, `seed`, `scale`, and optional `color`/`opacity`.

### Change tracking and observations

Each frame the renderer writes every active effect into its atlas's instance slots and marks a buffer (matrix, color, frame, opacity) for upload only if a value actually changed, so an unchanged frame or a camera-only change uploads nothing and advancing time usually uploads only the frame attribute. `RendererWorkObservations` reports `effectActiveCount`, `effectPendingCount`, `effectExpiredCount`, `effectDroppedCount`, `effectBufferUploadCount`, `effectAtlasCreateCount`, `effectAtlasReuseCount`, `effectAtlasDisposeCount`, and `liveEffectAtlasCount`. Effect meshes are not counted in the object, geometry, or material counters. `renderCamera` reports zero effect work and the live atlas count; it does not advance effect time.

### Not supported

No particle physics (drag, collision, forces beyond constant gravity), no persistent emitters (a burst is bounded; continuous effects are repeated bursts), no local/attached space, no image or compressed-texture atlases (pixels only), no additive blending, no soft particles or sorting between effects, and no native `wgpu` path: the native example draws no effects and claims no parity.

## Evidence

- `packages/renderer/*.test.js` (`bun test packages/renderer`) cover validation, the environment's defaults against a reference built like the pre-environment renderer, change tracking and object reuse, shadow-frame coverage including the caster reach toward the sun, vertex color conversion, material keys (including instance batch materials), and instance batch upload, revision, capacity, and contract behavior, flipbook fixed-time sampling (first/last frames, pending/expired ages, loops, seek/partition independence, replay, invalid input), seeded bursts (`burst.test.js`: stable seeded stream, cone/speed bounds, closed-form gravity/size/fade/emission, partition independence, caps and invalid input) and their shared billboard budget and release, half-texel frame insets for linear atlases and whole-texel cells, and cosmetic effect resource create/reuse/dispose, upload tracking, budget drop order, and release on disable/omission, and the static GLB adapter (`static-glb.test.js`): fixture drift, exact geometry/hierarchy/material lowering, strided, normalized and non-indexed data, shared-mesh and content identity, every rejection above including corrupted indices, positions, and UVs, and node/batch submission. The fixtures are generated by `scripts/static-glb-fixtures.mjs` in the shape of asset-tooling's Blender rock/tree exports.
- `scripts/renderer-presentation-smoke.mjs` bundles the renderer and checks rendered pixels in Chromium (SwiftShader): omitted, empty, explicit-default, and restored environments are pixel-identical; vertex colors round-trip sRGB and multiply in linear space; emissive and unlit nodes render in darkness; fog, background, and alpha defaults; a shadow focus far from the origin; a `shadowCasterReach` that brings a distant occluder's shadow under a low sun onto the focus; a `resourceKey` reused with colors added or removed keeps rendering its cached payload; equal emissive, unlit, and vertex-colored nodes share materials with exact `materialCreateCount`, `materialReuseCount`, `materialEvictCount`, and `liveMaterialCount`; and instance batches render vertex and batch colors like the equal lit node, never share a material across colored and uncolored meshes, take fog, and cast into a moved shadow focus exactly like a node occluder; the committed static GLB rock and tree adapt in Chromium to the same descriptors as under Bun, render green vertex-colored foliage, brown bark, and a lit rock, create exactly 4 geometries and 3 materials for 3 rocks plus a tree with a shared trunk mesh, create none on a transform-only frame, render as one instance batch like the equal rock nodes, and render the whole tree (bark and vertex-colored foliage) as instance batches like the equal tree nodes; and a generated 2x2 puff atlas (`scripts/fixtures/cosmetic-puff-atlas.mjs`) draws each sampled frame at its age, nothing while pending, expired, or disabled, keeps the default linear filter inside each cell at every internal cell edge, applies color and opacity, faces side and oblique cameras with zero buffer uploads on camera-only changes, and disposes its resources when disabled, and a seeded burst particle draws its sampled frame at its sampled position, then nothing once expired. It writes the effect pixels and observations to `cosmetic-effect-frames.json`. The renderer runtime evidence workflow runs it for renderer changes; run it locally with `bun scripts/renderer-presentation-smoke.mjs [OUTPUT_DIR]` after `bunx playwright install chromium`.

## Imported characters

`./imported-character` exposes `adaptImportedCharacter(bytes,{provenance})`, a retained
asset with `createInstance({modelMatrix?})`, and `renderImportedCharacterInstances`.
The import proof must identify accepted `scene.import.gltf@2` output, source identity,
license and warning-free validation; its exact SHA256/length must match the bytes.
Receipts are provenance records, not cryptographic attestations. Rust still validates
rig/clip data even when a caller supplies a matching integrity record.

The existing glTF decoder in `three-d-formats` lowers the entire source hierarchy,
rest transforms, skin slots/inverse binds/influences and named clips. It topologically
orders structural pose nodes and explicitly maps original scene indices and authored
skin palette slots. Non-joint ancestors participate in animation/world transforms;
structural skeleton entries are not fabricated authored joints or humanoid semantics.
This bounded imported-character adapter requires all canonical source nodes to be
reachable from the default scene (or scene zero when no default is declared), with
scene roots also roots of that canonical hierarchy. Other scene arrangements and
detached required nodes fail during Rust adaptation with a scene/hierarchy capability
error, before GPU acquisition or instance creation. Named clips must have positive
duration for this playback adapter; instantaneous clips fail adaptation with a
clip/duration error. The general animation library retains instantaneous sampling.
Existing encoded image/material/resource validation also precedes GPU acquisition;
external buffer/image URIs do not become implicit browser network dependencies.

The original skin slot order/inverse binds remain GPU metadata. Nonindexed triangle
primitives receive sequential indices through the existing format lowering rule.

`three-d-character-wasm` is a thin retained-asset/per-instance adapter. Existing
`AnimationClip`, `world_matrices`, `SkinInfluence`, `Skeleton`, `RiggedAsset`,
`PlaybackClock` and `CrossFade` own validation/sampling/composition/timing. Instances
seek named clips, transition with the existing linear crossfade and advance measured
nonnegative deltas. A transition started while another one runs blends from the pose
shown at that moment, held still. Invalid calls preserve the previously valid pose/clock. JS applies
Rust local matrices to decoded Three objects; GLTFLoader/SkeletonUtils only decode
GPU resources and clone distinct scene/skeleton instances sharing geometry, materials,
textures and influences. No AnimationMixer or JavaScript keyframe sampler is used.
Model placement composes outside the complete imported scene. Gameplay remains external.

Submission uses the same `createThreeSceneRenderer` scene/context through
`renderImportedRoots`; static submissions remain unchanged. As with weighted-skin,
culling stays disabled until #66 supplies conservative animated bounds. Pose updates
do not rebuild immutable GPU resources or publish React state. Per-instance disposal
releases its Rust handle; asset disposal releases instances/shared resources once.

Build/distribution: `bun run build:imported-character-wasm` uses the real Rust wasm32
artifact and pinned wasm-bindgen0.2.130 web adapter. The generated JS/types/WASM are
not tracked on `main`; they ship inside the renderer package published to the
fast-forward-only `dist/three-d-renderer` branch, built from the same source commit
(`scripts/publish-renderer-dist.ts`). Consumers pin a commit of that branch. The mandatory Chromium contract observes actual compiled
WASM bytes and rendered textured geometry. This path requires browser texture facilities;
Bun tests cover framing/provenance/export, not fake image decoding.

The native renderer-independent hierarchy/clip/rig lowering is available to consumers,
but submitting the same embedded-texture character through the native wgpu adapter is
an explicit #87-permitted gap alongside #86 material coverage. This technical Fox proof
is not approved ARPG Knight content, gameplay state, asset acquisition or normalization.

### asset-tooling bundles

`adaptImportedCharacterBundle({manifest, key, variant = "default", readResource}, {onProgress})`
loads one entry of an unpacked asset-tooling `gltf-resources-v1` (schema 4) bundle (#132).
Only the entry's glTF and the resources it declares are read through the caller's
`readResource(path)`. Every glTF buffer/image URI must be a declared resource, each
declared byte length must match, and `onProgress({loadedBytes,totalBytes})` reports
resource bytes. The resources are assembled into one in-memory GLB and use the same Rust
runtime as `adaptImportedCharacter`. Provenance is the bundle entry (profile, key, variant,
sha256, source AssetRef). Content hashing is asset-tooling's `verifyAssetBundle`, which
stays the consumer's choice.

A character also takes every `<key>.clips/<family>` entry of the same manifest, in
manifest order (asset-tooling #775: a rigged clip library with the skeleton's nodes and
one clip family, no mesh; a humanoid's `default` carries no clips of its own). Their
declared resources are read once each, and their clips bind to the character by unique
authored node name with the same rules as the compressed path's shared clips below. The
provenance `sha256` then also covers the libraries' entry hashes. Items never read clip
libraries.

A character may consist of several skinned mesh nodes, each with its own skin (outfit
pieces, head, eyes). Rust validates every skinned primitive and reports it by glTF
mesh/primitive index (`primitives`, `meshNodes`); the browser matches decoded meshes
through the loader's associations. Per-skin inverse binds remain GPU metadata. The
canonical rig takes each joint's bind from the first skin naming it. Extra colour and UV
sets are skipped unless a material samples a UV set other than 0, which is still
unsupported.

Rigid, node-animated characters (#184) — asset-tooling `quadruped-rigid` /
`biped-rigid` entries such as the `zoo-animals` release — have no skin: unskinned mesh
parts sit on, or under, clip-targeted joint nodes. They load through the same two entry
points and Rust runtime. Rust admits a character without a skinned mesh only when at
least one unskinned mesh node is a clip-targeted node or descends from one; otherwise
it still fails with "requires a skinned mesh node or a rigid mesh node driven by an
animated node". Every unskinned mesh node's POSITION must be finite and its indices in
range (`rigidMeshNodes` in the Rust metadata, which the browser checks against the
decoded scene). Rigid parts follow their node's Rust local matrix exactly as non-joint
ancestors do, so `seek`/`transition`/`advance`, shared geometry/materials,
`attach`/`jointPosition` by node name and `renderImportedCharacterInstances` are
unchanged; `skinNodes` is empty. Clip semantics (no clips, zero-duration clips,
detached nodes) are rejected as for skinned characters. `fixtures/zoo-animals` is a
byte-identical subset (zebra/expressive, penguin/expressive) of the pinned release tar.

### Compressed per-entry downloads

The same bundle entry points accept the producer's existing `asset-downloads-v1`
index as `manifest` (#157), with the same key/variant and `readResource` callback.
There is no new envelope or renderer. Only the selected entry's declared glTF,
referenced buffers/textures and (for a character) shared clips are acquired.
`readBundleAttachment` also accepts the index and reads only a declared JSON attachment.

Pass `{renderer, transcoderPath}` when KTX2 textures are present. `renderer` exposes
`configureTextureLoader`; that hook runs KTX2Loader.detectSupport on the actual drawing
renderer. The consumer serves the matching Three.js `basis_transcoder.js` and
`basis_transcoder.wasm` under `transcoderPath` (including its trailing slash).
GLTFLoader uses the upstream MeshoptDecoder and KTX2Loader. GPU resources are decoded
once. Decoded accessors are expanded to standard glTF for the existing Rust validator
and pose runtime; textures stay in Three.js and the Rust pose copy retains material
factors. This does not widen the standalone static-GLB or native-import contracts.
Shared clips bind to each entry by unique authored node names, rejecting missing or
ambiguous targets and duplicate clip names. Embedded clips keep working unchanged.

Index byte totals are estimates; download progress uses actual bytes read and closes
with the exact acquired total. Resource keys include acquired content hashes.
Loader-created object URLs and Basis workers are released after decoding. Assets own
shared geometry, materials and textures; instances own cloned skeleton resources.
`dispose` is idempotent; failed admission after decoding releases acquired resources.

`bun test packages/renderer` includes an offline real meshopt sword and name-binding
regressions. The existing renderer Chromium workflow explicitly acquires the rolling
generic male body, then runs `scripts/compressed-bundle-browser-acceptance.ts`: default and
light-skin entries, all shared clips against plain Three.js, texture decoding, equipment, disposal,
and measured full-versus-compact transfer and first-frame observations. The inputs'
actual hashes, browser/network settings and screenshots are retained as evidence.
These timings are observations of the controlled workload, not a production latency SLA.

### Attachable items

`adaptImportedItemBundle(bundle, {onProgress})` loads a static, unskinned bundle entry, such as a weapon, shield or prop (#134). An uncompressed entry goes through the static GLB checks for container, hierarchy, accessors and bounds. Opaque factor-only items retain the existing descriptor path. Every named node is an item **frame** (for example `grip`, or `grip.offhand` on a two-handed weapon), exposed in item space.

**Textured static items (#179).** Supply a `gltf-resources-v1` bundle with declared PNG or JPEG images. For textured or alpha-masked items, the browser keeps the standard Three.js glTF scene. Create one asset per bundle identity and call `createInstance()` for each placement. Instances share geometry, materials and textures. Dispose the asset after its last use to release those resources and close the decoded images. Independent loads have independent lifetimes.

- Base color samples sRGB. Normal and metallic-roughness/occlusion maps sample linear data. A packed ORM uses red for occlusion, green for roughness and blue for metallic. A source shared between color and data gets separate texture views over the same image.
- All maps require UV0. Three.js uses authored tangents when provided and derivative tangents otherwise, including its matching normal-map Y convention. The loader applies factors, normal scale, occlusion strength, double-sidedness, core glTF sampler settings and `OPAQUE` or `MASK` with the authored cutoff (default 0.5).
- External GLB URLs, broken images, invalid bindings, additional UV sets, blend mode and emissive maps remain unsupported. The existing compressed KTX2 route still requires the renderer and Basis transcoder. Native rendering and textured descriptor batches are outside this contract.

To exercise another material combination, extend the `texturedRockDocument` fixture and the bundle browser acceptance test. It checks rendered color and mask coverage, tangent orientation, sampler settings, shared resources, corrupt-image rejection and disposal.

`ImportedCharacterInstance.attach(item, {joint, socket, frame = "grip"})` parents an item instance under a named character joint. The item's `frame` lands on `socket`, a column-major transform in the joint's frame (identity when omitted): holder = socket × inverse(frame). The item then follows the Rust-sampled pose. `detach()` removes it, and disposing the character instance detaches all of its items. `readBundleAttachment` reads a JSON attachment of a bundle entry, such as asset-tooling's `humanoid-sockets` descriptor.

Skinned primitives may carry morph targets, such as asset-tooling humanoid face variants. Rust checks that their POSITION/NORMAL/TANGENT deltas are finite and match the primitive's vertex count, then lowers the base mesh; three.js applies the targets on the GPU. Zero-initialized accessors (no `bufferView` and no `sparse`, which glTF 2.0 allows) are accepted. `ImportedCharacterAsset.morphTargets` lists the target names. `ImportedCharacterInstance.setMorphWeights({name: weight})` resets every influence of that instance to 0 and then sets each named target on every mesh that declares it. Unknown names and non-finite weights throw. The static `load_gltf` asset path still rejects morph targets.

The renderer composes only the given transforms. Which item goes to which joint, socket and frame (loadouts, handedness, stowed places, multi-grip items) is consumer data, so new items and places need no renderer change.

### Optional layered IK

Character instances (imported and inspection-only) expose the Rust `three_d_animation::ik`
solver (#65): `setIk(layers)`, `ikReport()` and `jointPosition(joint)`. Layers are
`{kind: "limb", joints: [root, mid, tip], target, pole?, maxReach?, orientation? | align?, weight?}`
or `{kind: "lookAt", joints: [[name, weight], …], forward, target, maxAngle, weight?}`, solved in
order (≤16), with named joints and character-space (scene root, before `modelMatrix`)
positions. The bridge keeps the sampled clip pose and applies the layers over it after every
`seek`/`transition`/`advance`; clips are never modified and `[]` restores the sampled pose.
Weight 0 is bit-identical to the sampled pose. Invalid layers or a failing solve throw and keep
the previous pose and layers. `ikReport()` gives `{status: "skipped" | "reached" | "clamped",
residual}` per layer. Targets, weights and fallbacks are consumer data: no ground, physics or
target-selection query happens here. The `skeletal-animation` lab drives the same API on
RiggedFigure with exact inputs, a gizmo and marker picking.

## Inspection-only characters

`./inspection-character` exposes `adaptPinnedCharacterSource(bytes,{sha256,byteLength},{resources?})`
for **original** character source bytes (GLB, `.gltf` with embedded data URIs, or `.gltf`
with external buffers/images) that are pinned only by hash and length, for example a
catalog viewer. It is inspection-only:
it is not a production import, implies no asset-tooling acceptance and never substitutes
for an `ImportedCharacterAsset`. The `./imported-character` boundary and its provenance
gate are unchanged.

The bytes are copied first; the pin (lowercase 64-hex SHA-256, non-negative integer
byte length) is verified over exactly that copy before any parsing, and a mismatch or
malformed pin fails closed. The verified copy is what gets parsed. A `.gltf` with external
URIs needs `resources`: every referenced buffer/image URI, exactly as written, mapped to
`{bytes, sha256, byteLength}`. All resource pins are verified before parsing; a missing,
unreferenced or mispinned resource and any `data:` buffer fail closed. Images stored in a
bufferView travel with their buffer. Unparsable sources are rejected with a clear error.

A source that ships no animation clips (for example a body or outfit whose motion comes
from a separate animation library) loads with `clips: []` and shows only its rest pose;
seeking it throws. The production `./imported-character` adapters still reject characters
without clips.

The result is a frozen asset with `validation: "inspection-only"`, no `provenance`,
`clips: {index, duration, name?}[]` (`name` only for authored names), `createInstance`
and `dispose`. Instances `seek(clip, seconds)` by index or authored name; a non-integer
or out-of-range index or an unknown name throws and leaves the pose unchanged. They also
`advance` and `dispose`. A fresh instance is the rest pose (no clip applied).

Decode, rig/clip lowering, pose sampling and GPU resources are the same internal runtime
as `./imported-character` (`character-runtime.js`, the same `three-d-character-wasm`
bridge and GLTFLoader/SkeletonUtils decode); there is no second skin or animation stack.
Unnamed clips keep the `three-d-formats` substitute identity internally and are addressed
by index. The module re-exports the identical `renderImportedCharacterInstances`.

Evidence: `bun test packages/renderer/acceptance/inspection-character.test.ts` and the
Chromium script `bun scripts/inspection-character-browser-acceptance.ts [OUTPUT_DIR]`
(run by the renderer runtime evidence workflow after building the WASM bridge); see
[`docs/specs/inspection-character-acceptance.md`](../specs/inspection-character-acceptance.md).


## External texture loaders

`configureTextureLoader(loader)` delegates `loader.detectSupport` to the actual
Three.js WebGLRenderer used by this adapter. Consumers can configure Three.js's
`KTX2Loader` and pass it to their ordinary GLTFLoader without creating a second
renderer or duplicating GPU capability detection. Callers retain loader ownership,
transcoder paths, workers and disposal; this method exposes no renderer handle and
adds no decoder or asset pipeline. Existing frame/material APIs are unchanged.
MMORPG #272 consumes this hook for the rolling humanoids' Basis textures.
