"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { ANATOMY_STEPS, MINIMAL_MODEL_GLTF } from "@/lib/model-pipeline";
import { Button } from "@moritzbrantner/ui/components/stable/button";
import { Lab, Note, viewportClass } from "./lab";
import { Viewport, createRenderer, prefersReducedMotion } from "./viewport";
import { cn } from "@moritzbrantner/ui/lib/cn";

export function ModelPipelineLab() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [selectedId, setSelectedId] = useState(ANATOMY_STEPS[0].id);
  const [loadState, setLoadState] = useState<"loading" | "loaded" | "error">("loading");
  const selected = useMemo(
    () => ANATOMY_STEPS.find((step) => step.id === selectedId) ?? ANATOMY_STEPS[0],
    [selectedId],
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const renderer = createRenderer(canvas);
    if (!renderer) return;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
    camera.position.set(0, 0.2, 3.1);

    const keyLight = new THREE.DirectionalLight(0xffffff, 3.2);
    keyLight.position.set(2.5, 3.5, 4);
    const fillLight = new THREE.DirectionalLight(0x9bbcff, 1.2);
    fillLight.position.set(-3, 1, 2);
    scene.add(keyLight, fillLight, new THREE.AmbientLight(0xffffff, 0.65));

    let root: THREE.Object3D | null = null;
    let frameId = 0;
    let disposed = false;
    const clock = new THREE.Clock();
    const speed = prefersReducedMotion() ? 0 : 0.42;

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

    new GLTFLoader().parse(
      MINIMAL_MODEL_GLTF,
      "",
      (gltf) => {
        if (disposed) return;
        root = gltf.scene;
        scene.add(root);
        setLoadState("loaded");
      },
      () => {
        if (!disposed) setLoadState("error");
      },
    );

    const render = () => {
      const delta = clock.getDelta();
      if (root) root.rotation.y += delta * speed;
      renderer.render(scene, camera);
      frameId = requestAnimationFrame(render);
    };
    render();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      resizeObserver.disconnect();
      root?.traverse((object) => {
        if (!(object instanceof THREE.Mesh)) return;
        object.geometry.dispose();
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        materials.forEach((material) => material.dispose());
      });
      renderer.dispose();
    };
  }, []);

  return (
    <Lab
      id="model-pipeline-heading"
      title="One triangle and every reference behind it"
      viewport={
        <>
          <Viewport>
            <canvas
              ref={canvasRef}
              className={cn(viewportClass, "touch-auto")}
              aria-label="Rotating triangle loaded from the minimal glTF asset"
            />
          </Viewport>
          <p role="status" className="text-sm text-muted-foreground">
            {loadState === "loading" && "Parsing the glTF file"}
            {loadState === "loaded" && "Loaded with GLTFLoader"}
            {loadState === "error" && "The glTF file could not be parsed"}
          </p>
        </>
      }
      controls={
        <>
          <ol className="grid gap-1">
            {ANATOMY_STEPS.map((step) => (
              <li key={step.id}>
                <Button
                  variant={selectedId === step.id ? "secondary" : "ghost"}
                  className="w-full justify-start"
                  aria-pressed={selectedId === step.id}
                  onClick={() => setSelectedId(step.id)}
                >
                  {step.title}
                </Button>
              </li>
            ))}
          </ol>
          <div aria-live="polite" className="grid min-h-40 content-start gap-2 text-sm leading-6">
            <h3 className="font-medium">{selected.title}</h3>
            <code className="rounded-md bg-muted px-3 py-2 font-mono text-xs break-words">
              {selected.reference}
            </code>
            <p className="text-muted-foreground">{selected.explanation}</p>
          </div>
          <Note title="What Rust keeps">
            <p>
              Accessors and buffers end at the file adapter. <code>three-d-assets</code> receives
              checked meshes and material references, without glTF indices or byte layouts.
            </p>
          </Note>
        </>
      }
    />
  );
}
