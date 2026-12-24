"use client";

import { useEffect, useRef, useState } from "react";
import { PrecisionRange } from "./PrecisionRange";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import {
  loadImportedSkinnedGltf,
  SIMPLE_SKIN_FIXTURE_URL,
  SIMPLE_SKIN_SOURCE,
  type ImportedSkinnedModel,
} from "@/lib/imported-skin";
import { Button } from "@moritzbrantner/ui/components/stable/button";
import { Facts, Lab, Note, viewportClass } from "./lab";
import {
  ORBIT_HINT,
  Viewport,
  createRenderer,
  letTouchScroll,
  prefersReducedMotion,
} from "./viewport";

type Runtime = ImportedSkinnedModel & {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  mixer: THREE.AnimationMixer;
  action: THREE.AnimationAction;
  frameId: number;
  resizeObserver: ResizeObserver;
  time: number;
  playing: boolean;
};

export function ImportedSkinLab() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const runtimeRef = useRef<Runtime | null>(null);
  const [ready, setReady] = useState(false);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [duration, setDuration] = useState(5.5);
  const [error, setError] = useState<string | null>(null);

  const seek = (next: number) => {
    const runtime = runtimeRef.current;
    if (!runtime) return;
    runtime.playing = false;
    runtime.time = next;
    runtime.mixer.setTime(next);
    runtime.root.updateMatrixWorld(true);
    runtime.skeleton.update();
    setPlaying(false);
    setTime(next);
  };

  const togglePlaying = () => {
    const runtime = runtimeRef.current;
    if (!runtime) return;
    runtime.playing = !runtime.playing;
    if (runtime.playing) runtime.action.play();
    setPlaying(runtime.playing);
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancelled = false;
    let runtime: Runtime | null = null;

    void (async () => {
      try {
        const renderer = createRenderer(canvas);
        if (!renderer) return;
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        const scene = new THREE.Scene();
        scene.add(new THREE.HemisphereLight(0xe6efff, 0x263044, 2.6));
        const key = new THREE.DirectionalLight(0xffffff, 3);
        key.position.set(3, 5, 4);
        scene.add(key);

        const camera = new THREE.PerspectiveCamera(42, 1, 0.05, 100);
        camera.position.set(3.1, 2.2, 4.6);
        const controls = new OrbitControls(camera, canvas);
        controls.enableDamping = true;
        controls.target.set(0, 1, 0);
        letTouchScroll(canvas);
        controls.update();

        const imported = await loadImportedSkinnedGltf(SIMPLE_SKIN_FIXTURE_URL);
        if (cancelled) {
          imported.dispose();
          renderer.dispose();
          controls.dispose();
          return;
        }
        imported.mesh.material.forEach((material) => {
          material.side = THREE.DoubleSide;
          material.needsUpdate = true;
        });
        scene.add(imported.root);
        imported.skeletonHelper.visible = true;

        const clip = imported.clips[0];
        if (!clip) throw new Error("canonical SimpleSkin fixture contains no animation clip");
        const mixer = new THREE.AnimationMixer(imported.root);
        const action = mixer.clipAction(clip);
        action.play();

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

        runtime = {
          ...imported,
          renderer,
          scene,
          camera,
          controls,
          mixer,
          action,
          frameId: 0,
          resizeObserver,
          time: 0,
          playing: !prefersReducedMotion(),
        };
        runtimeRef.current = runtime;
        canvas.dataset.importedReady = "true";
        canvas.dataset.joints = String(imported.skeleton.bones.length);
        canvas.dataset.clipCount = String(imported.clips.length);
        canvas.dataset.duration = String(clip.duration);
        canvas.dataset.sourceDraws = String(imported.sourceDraws);
        canvas.dataset.materialDraws = String(imported.materialDraws);
        canvas.dataset.skinIndexBytes = String(imported.skinIndexBytesPerVertex);
        setDuration(clip.duration);
        setPlaying(runtime.playing);
        setReady(true);

        let previous = performance.now();
        let lastUiUpdate = previous;
        const render = (now: number) => {
          if (!runtime) return;
          const delta = Math.max(0, Math.min((now - previous) / 1000, 0.1));
          previous = now;
          if (runtime.playing) {
            runtime.mixer.update(delta);
            runtime.time = runtime.mixer.time % clip.duration;
            if (now - lastUiUpdate >= 100) {
              lastUiUpdate = now;
              setTime(runtime.time);
            }
          }
          runtime.controls.update();
          renderer.render(scene, camera);
          runtime.frameId = requestAnimationFrame(render);
        };
        runtime.frameId = requestAnimationFrame(render);
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : String(caught));
      }
    })();

    return () => {
      cancelled = true;
      if (!runtime) return;
      cancelAnimationFrame(runtime.frameId);
      runtime.resizeObserver.disconnect();
      runtime.controls.dispose();
      runtime.mixer.stopAllAction();
      runtime.dispose();
      runtime.renderer.dispose();
      runtimeRef.current = null;
    };
  }, []);

  return (
    <Lab
      id="imported-skin-heading"
      title="The same skinning with an imported file"
      viewport={
        <>
          <Viewport
            hint={ORBIT_HINT}
            loading={ready || error ? undefined : "Loading the glTF file"}
          >
            <canvas
              ref={canvasRef}
              className={viewportClass}
              aria-label="Imported Khronos SimpleSkin animation"
            />
          </Viewport>
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
        </>
      }
      controls={
        <>
          <Facts
            facts={[
              { label: "Clip", value: ready ? "animation_0" : "Loading" },
              { label: "Length", value: `${duration.toFixed(3)} s` },
            ]}
          />
          <Button onClick={togglePlaying} disabled={!ready}>
            {playing ? "Pause imported animation" : "Play imported animation"}
          </Button>
          <PrecisionRange
            label="Imported animation time"
            value={time}
            min={0}
            max={duration}
            step={0.001}
            unit="seconds"
            disabled={!ready}
            onEditStart={() => {
              const runtime = runtimeRef.current;
              if (runtime) runtime.playing = false;
              setPlaying(false);
            }}
            onChange={seek}
          />
          <Note title="Khronos SimpleSkin">
            <p>
              {SIMPLE_SKIN_SOURCE.provider}, revision{" "}
              <code>{SIMPLE_SKIN_SOURCE.revision.slice(0, 12)}</code>, {SIMPLE_SKIN_SOURCE.license}.
              GLTFLoader reads the file; joints, weights and bind matrices then take the same path
              as the character above.
            </p>
          </Note>
        </>
      }
    />
  );
}
