# 3D Lab Agent Instructions

3d-lab owns reusable 3D foundations plus interactive learning/authoring surfaces. Product-specific scene composition and gameplay interaction remain with consumers.

## Interactive lab and authoring UX

- Web lessons, authoring/inspection surfaces, and renderer workbenches apply the current shared `ui` conventions from `moritzbrantner/coding-agent-conventions`, especially `PRINCIPLE-009`, `UI-008`, `UI-012`, and `UI-013`.
- Treat the 3D viewport and represented scene objects as the primary work surface. Prefer direct picking and manipulation for scene nodes, vertices, transforms, camera inspection, and similar spatial operations when the lesson or authoring task supports them.
- Keep exact transform/position/rotation/scale values available for precision. Dragging, gizmos, orbiting, and other coarse interactions supplement exact values and must stay synchronized with the same authoritative state.
- Give camera, picking, selection, transform manipulation, and viewport gestures one owner. Do not reconstruct the same scene or interaction state in parallel DOM/CSS overlays or wrapper-level gesture handlers.
- Keep inspectors concise and contextual. They expose exact state and secondary operations; they do not displace the viewport with explanatory or dashboard-style chrome.
- Protect browser-dependent picking, clipping, gizmo placement, viewport alignment, and pointer behavior with focused browser evidence when those properties are part of the contract.

## Website

`web/` uses the stack shared by all labs: a Next.js static export with React, TypeScript, Tailwind 4 and `@moritzbrantner/ui`, and Bun for installs, scripts and unit tests. The shared frame is described in [project sites](https://github.com/moritzbrantner/ui/blob/main/docs/project-sites.md).

`web/app/renderer-performance`, `web/app/topology-performance` and their canary components are copied into older revisions by the runtime-evidence workflows. Keep them free of `ui` and site component imports.

## Authority boundaries

- Rust crates remain renderer-independent owners of their documented geometry, transform, animation, camera, asset, and LOD semantics.
- The browser renderer adapts those semantics to Three.js/GPU resources and must not become an alternate authority for simulation, camera, transforms, placement, or product scene composition.
- Interactive teaching surfaces may visualize and edit authoritative state but must not create a second semantic model merely for presentation.

## External reference and consumer-scoped parity

- For imported characters, use **plain three.js** (`GLTFLoader`, `AnimationMixer`, `SkeletonUtils`) running real, versioned asset-tooling character bundles as the independent behavior reference. Authored characters/clips are the content reference; their appearance is not a source of gameplay authority. Reuse the existing Fox reference and [the first real Ranger comparison](https://github.com/moritzbrantner/3d-lab/issues/141).
- Consumers continue using established runtimes while 3d-lab experiments. Do not block MMORPG, ARPG, or asset-tooling on a custom parser, skinning, animation, or renderer implementation, and do not switch their providers without their own acceptance and decision.
- Extend 3d-lab **one capability at a time** only for a named consumer requirement or demonstrated advantage. Check existing issues before opening a gap; state the consumer, reference case, smallest internal subset and unsupported behavior. Do not aim at wholesale Three.js feature parity.
- Compare equal inputs for supported semantics (clips, poses, joint/socket transforms, materials, picking) and relevant resource/performance costs; judge visual quality separately. Do not equate byte/pixel equality with correctness or describe missing evidence as parity.
- Keep first-party candidates opt-in and retain the external reference for comparison or fallback where useful. Remove superseded production adapters only after their consumers migrate; existing teaching and inspection surfaces may remain independently useful.

## Verification

Use the repository-owned Rust, browser renderer, and web validation commands documented in `README.md`, starting with the narrowest affected scope.

## Execution scope

These rules govern how work is sliced and when expensive checks run. They never relax the authority boundaries, the interactive UX rules or Verification above.

- **One task = one branch = one PR.** A task is one GitHub issue, typically an unchecked `ROADMAP.md` item or an explicitly specified Rust-model or renderer/web half of one. Deliver the task's complete declared scope on one branch, including the Rust model, renderer package, web lesson/authoring surface, fixtures, evidence and contract docs it requires, in small commits. Do not split a task into new issues or follow-up PRs on your own; if it cannot land as one PR, stop and propose the split on the issue instead of creating it.
- **Stay inside the task.** Do not start foundation, tooling, CI, dependency-bump, maintenance or budget work unless the task cannot be completed without it. Note unrelated findings as a TODO or one line in the PR description; do not open issues for them.
- **No new ratchets unless the task asks for one.** Do not add performance budgets, baselines, evidence collectors, calibration or gates on your own initiative. Existing ratchets stay; when a task legitimately moves one, update its baseline in the same PR.
- **One contract change per task.** Downstream consumers (mmorpg, zoo, raid-defense, asset-tooling, …) pin exact 3d-lab revisions. Settle changes to the public renderer package API, `docs/contracts/` semantics, fixture/envelope formats and snapshot versions before implementing; a task bumps each versioned format at most once and records breaking changes in the contract doc and the PR.
- **Validate in tiers.** While iterating, run the narrowest commands from `README.md` for the touched scope. GitHub Actions is the full gate: `ci.yml` runs Rust fmt/Clippy/tests, the catalog Avocado check, renderer package tests and the web typecheck/test/build; `pages.yml` builds the site; the path-scoped runtime-evidence jobs (`runtime-evidence.yml`, the shared Chromium renderer evidence in `ci.yml`, `editor-runtime-evidence.yml`, `topology-*-runtime-evidence.yml`, `renderer-variance-calibration.yml`) run on PRs that touch their surfaces. Before pushing, run locally only what CI does not cover: `cargo run -p three-d-wgpu-example` when the native `wgpu` example or the mesh/camera data it consumes changes (needs a GPU adapter), and a manual `bun run dev` check of picking, gizmos and viewport behaviour that no browser evidence covers yet. A red CI check blocks merge; fix it rather than re-proving it locally.
- **Codex reviews the PR.** Codex reviews automatically when a PR is opened or marked ready, so open it (or mark a draft ready) only once the branch is complete. Address or explicitly answer every Codex finding before merge; after substantial fixes, comment `@codex review` for another pass.
- **Decide and continue.** When a task leaves a design choice open, pick the simplest option consistent with this file, record it in the PR description (or in `docs/contracts/` when consequential) and keep going.
- **Short PR descriptions.** Cover only what changed, contract/format/compatibility changes, one line naming the checks that ran, and anything not verified. Leave detailed evidence to CI and the tests.

## Shared conventions

`conventions.json` selects this repository's modules from
[`coding-agent-conventions`](https://github.com/moritzbrantner/coding-agent-conventions).
No copy is kept here: read the current rules that cover your change at the source,
or list them with `coding-tooling conventions resolve`. This file wins where they
conflict.
