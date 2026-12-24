"use client";

import { PrecisionRange } from "./PrecisionRange";
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { buildCharacterModel } from "@/lib/character-model";
import { disposeRenderableResources, viewportGrid } from "@/lib/three-resources";
import {
  CHARACTER_CYCLE_SECONDS,
  createCharacterPose,
  sampleCharacterPoseInto,
  stepCharacterPhase,
  type CharacterMotion,
  type CharacterPose,
} from "@/lib/character-rig";
import { Button } from "@moritzbrantner/ui/components/stable/button";
import { Check, Choice, Lab, Note, viewportClass } from "./lab";
import {
  ORBIT_HINT,
  Viewport,
  createRenderer,
  letTouchScroll,
  prefersReducedMotion,
} from "./viewport";

type Runtime = ReturnType<typeof buildCharacterModel> & {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  resizeObserver: ResizeObserver;
  frameId: number;
  pose: CharacterPose;
  bindPose: CharacterPose;
};

type RigState = {
  motion: CharacterMotion;
  playing: boolean;
  phase: number;
  speed: number;
  showSkeleton: boolean;
  transparentSkin: boolean;
  bindPose: boolean;
};

const DEFAULT_STATE: RigState = {
  motion: "walk",
  playing: true,
  phase: 0.08,
  speed: 1,
  showSkeleton: true,
  transparentSkin: false,
  bindPose: false,
};

function applyPose(runtime: Runtime, state: RigState) {
  const pose = state.bindPose
    ? runtime.bindPose
    : sampleCharacterPoseInto(state.motion, state.phase, runtime.pose);
  runtime.model.position.x = pose.rootX;
  runtime.model.position.y = 1.9 + pose.rootY;
  runtime.bones.hips.rotation.y = pose.rootYaw;
  runtime.bones.spine.rotation.z = pose.spineZ;
  runtime.bones.leftUpperArm.rotation.x = pose.leftShoulderX;
  runtime.bones.rightUpperArm.rotation.x = pose.rightShoulderX;
  runtime.bones.rightUpperArm.rotation.z = pose.rightShoulderZ;
  runtime.bones.leftLowerArm.rotation.x = pose.leftElbowX;
  runtime.bones.rightLowerArm.rotation.x = pose.rightElbowX;
  runtime.bones.leftUpperLeg.rotation.x = pose.leftHipX;
  runtime.bones.rightUpperLeg.rotation.x = pose.rightHipX;
  runtime.bones.leftLowerLeg.rotation.x = pose.leftKneeX;
  runtime.bones.rightLowerLeg.rotation.x = pose.rightKneeX;
  runtime.skeletonHelper.visible = state.showSkeleton;
  // Clearing the cached bounds makes three.js recompute them for the posed skeleton;
  // @types/three declares the fields non-nullable.
  const bounds = runtime.mesh as {
    boundingBox: THREE.Box3 | null;
    boundingSphere: THREE.Sphere | null;
  };
  bounds.boundingBox = null;
  bounds.boundingSphere = null;
  for (const material of runtime.materials) {
    if (material.transparent === state.transparentSkin) continue;
    material.transparent = state.transparentSkin;
    material.opacity = state.transparentSkin ? 0.42 : 1;
    material.depthWrite = !state.transparentSkin;
    material.needsUpdate = true;
  }
}

export function CharacterRigLab() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const runtimeRef = useRef<Runtime | null>(null);
  // Runtime and React snapshots must not share a mutable object. React never
  // writes a delayed 10 Hz UI snapshot back into the animation clock.
  const stateRef = useRef<RigState>({ ...DEFAULT_STATE });
  const [state, setState] = useState<RigState>({ ...DEFAULT_STATE });

  const patchState = (patch: Partial<RigState>) => {
    const next = { ...stateRef.current, ...patch };
    stateRef.current = next;
    if (runtimeRef.current) applyPose(runtimeRef.current, next);
    setState({ ...next });
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const renderer = createRenderer(canvas);
    if (!renderer) return;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = true;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(44, 1, 0.05, 100);
    camera.position.set(4.8, 3.4, 6.4);
    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    // Frame the full 4.65-unit character, not only its hips.
    controls.target.set(0, 2.3, 0);
    letTouchScroll(canvas);
    controls.update();
    scene.add(new THREE.HemisphereLight(0xe6efff, 0x263044, 2.3));
    const key = new THREE.DirectionalLight(0xffffff, 3.4);
    key.position.set(4, 7, 5);
    key.castShadow = true;
    scene.add(key);
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(12, 12),
      new THREE.ShadowMaterial({ opacity: 0.35 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor, viewportGrid(12, 24));
    const character = buildCharacterModel();
    scene.add(character.model, character.skeletonHelper);
    canvas.dataset.sourceDraws = String(character.sourceDraws);
    canvas.dataset.materialDraws = String(character.materialDraws);
    canvas.dataset.skinMode = "weighted";
    canvas.dataset.blendedVertices = String(character.blendedVertexCount);
    canvas.dataset.skinIndexBytes = String(character.skinIndexBytesPerVertex);
    const resize = () => {
      const width = Math.max(canvas.clientWidth, 1);
      const height = Math.max(canvas.clientHeight, 1);
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    };
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(canvas);
    resize();
    const runtime: Runtime = {
      renderer,
      scene,
      camera,
      controls,
      resizeObserver,
      frameId: 0,
      pose: createCharacterPose(),
      bindPose: createCharacterPose(),
      ...character,
    };
    runtimeRef.current = runtime;
    if (prefersReducedMotion()) {
      stateRef.current = { ...stateRef.current, playing: false };
      setState({ ...stateRef.current });
    }
    applyPose(runtime, stateRef.current);
    let previous = performance.now();
    let lastUiUpdate = previous;
    const render = (now: number) => {
      const delta = Math.max(0, Math.min((now - previous) / 1000, 0.1));
      previous = now;
      const current = stateRef.current;
      if (current.playing && !current.bindPose) {
        current.phase = (current.phase + (delta * current.speed) / CHARACTER_CYCLE_SECONDS) % 1;
        applyPose(runtime, current);
        if (now - lastUiUpdate >= 100) {
          lastUiUpdate = now;
          setState({ ...current });
        }
      }
      controls.update();
      renderer.render(scene, camera);
      runtime.frameId = requestAnimationFrame(render);
    };
    runtime.frameId = requestAnimationFrame(render);
    return () => {
      cancelAnimationFrame(runtime.frameId);
      resizeObserver.disconnect();
      controls.dispose();
      character.skeleton.dispose();
      disposeRenderableResources(scene);
      renderer.dispose();
      runtimeRef.current = null;
    };
  }, []);

  const step = (frames: number) =>
    patchState({
      phase: stepCharacterPhase(stateRef.current.phase, frames),
      playing: false,
      bindPose: false,
    });
  return (
    <Lab
      id="character-rig-heading"
      title="Animated character"
      viewport={
        <Viewport hint={ORBIT_HINT}>
          <canvas
            ref={canvasRef}
            className={viewportClass}
            aria-label="Interactive animated humanoid rig"
          />
        </Viewport>
      }
      controls={
        <>
          <Choice
            label="Motion"
            value={state.motion}
            options={[
              { value: "idle", label: "Idle" },
              { value: "walk", label: "Walk" },
              { value: "wave", label: "Wave" },
            ]}
            onChange={(motion) => patchState({ motion, phase: 0, bindPose: false })}
          />
          <Button onClick={() => patchState({ playing: !state.playing, bindPose: false })}>
            {state.playing ? "Pause motion" : "Play motion"}
          </Button>
          <PrecisionRange
            label="Exact time"
            value={Number((state.phase * CHARACTER_CYCLE_SECONDS).toFixed(6))}
            min={0}
            max={CHARACTER_CYCLE_SECONDS}
            step={0.001}
            unit="seconds"
            onEditStart={() => patchState({ playing: false })}
            onChange={(value) =>
              patchState({
                phase: value / CHARACTER_CYCLE_SECONDS,
                playing: false,
                bindPose: false,
              })
            }
          />
          <div className="grid grid-cols-2 gap-2">
            <Button
              variant="outline"
              size="sm"
              aria-label="Previous frame (1/60 second)"
              onClick={() => step(-1)}
            >
              Previous frame
            </Button>
            <Button
              variant="outline"
              size="sm"
              aria-label="Next frame (1/60 second)"
              onClick={() => step(1)}
            >
              Next frame
            </Button>
          </div>
          <PrecisionRange
            label="Playback speed"
            value={state.speed}
            min={0.25}
            max={2}
            step={0.05}
            unit="×"
            onChange={(speed) => patchState({ speed })}
          />
          <div>
            <Check
              label="Show bind pose"
              checked={state.bindPose}
              onChange={(bindPose) => patchState({ bindPose, playing: false })}
            />
            <Check
              label="Show bone hierarchy"
              checked={state.showSkeleton}
              onChange={(showSkeleton) => patchState({ showSkeleton })}
            />
            <Check
              label="See skeleton through model"
              checked={state.transparentSkin}
              onChange={(transparentSkin) => patchState({ transparentSkin })}
            />
          </div>
          <Note title="One mesh, thirteen joints">
            <p>
              Vertices at the spine, neck, elbows and knees follow two joints at once, so the skin
              bends instead of breaking. <code>three-d-renderer</code> checks and packs those
              weights.
            </p>
          </Note>
        </>
      }
    />
  );
}
