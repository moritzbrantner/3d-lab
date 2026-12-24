"use client";

import { PrecisionRange } from "./PrecisionRange";
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { Button } from "@moritzbrantner/ui/components/stable/button";
import { Label } from "@moritzbrantner/ui/components/stable/label";
import { Check, Choice, Lab, Note, Pick, viewportClass } from "./lab";
import { ORBIT_HINT, Viewport, createRenderer, letTouchScroll } from "./viewport";

type Shape = "sphere" | "cube" | "torus";
type Pattern = "none" | "checker" | "stripes" | "dots";
type WrapMode = "repeat" | "mirror" | "clamp";

type MaterialState = {
  shape: Shape;
  baseColor: string;
  metallic: number;
  roughness: number;
  pattern: Pattern;
  repeat: number;
  wrap: WrapMode;
  doubleSided: boolean;
};

type Runtime = {
  renderer: THREE.WebGLRenderer;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  texture: THREE.Texture | null;
  resizeObserver: ResizeObserver;
  frameId: number;
};

const DEFAULT_STATE: MaterialState = {
  shape: "sphere",
  baseColor: "#91b7e5",
  metallic: 0.15,
  roughness: 0.48,
  pattern: "checker",
  repeat: 3,
  wrap: "repeat",
  doubleSided: false,
};

function geometryForShape(shape: Shape): THREE.BufferGeometry {
  if (shape === "cube") return new THREE.BoxGeometry(1.7, 1.7, 1.7, 4, 4, 4);
  if (shape === "torus") return new THREE.TorusKnotGeometry(0.78, 0.26, 140, 22);
  return new THREE.SphereGeometry(1.05, 48, 32);
}

function patternTexture(pattern: Exclude<Pattern, "none">): THREE.DataTexture {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const offset = (y * size + x) * 4;
      let value = 255;
      if (pattern === "checker")
        value = (Math.floor(x / 8) + Math.floor(y / 8)) % 2 === 0 ? 245 : 82;
      if (pattern === "stripes") value = Math.floor(x / 7) % 2 === 0 ? 245 : 94;
      if (pattern === "dots") {
        const dx = (x % 16) - 8;
        const dy = (y % 16) - 8;
        value = dx * dx + dy * dy < 18 ? 78 : 238;
      }
      data[offset] = value;
      data[offset + 1] = value;
      data[offset + 2] = value;
      data[offset + 3] = 255;
    }
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

function wrapping(mode: WrapMode): THREE.Wrapping {
  if (mode === "mirror") return THREE.MirroredRepeatWrapping;
  if (mode === "clamp") return THREE.ClampToEdgeWrapping;
  return THREE.RepeatWrapping;
}

function installTexture(runtime: Runtime, state: MaterialState) {
  runtime.texture?.dispose();
  runtime.texture = state.pattern === "none" ? null : patternTexture(state.pattern);
  if (runtime.texture) {
    const wrap = wrapping(state.wrap);
    runtime.texture.wrapS = wrap;
    runtime.texture.wrapT = wrap;
    runtime.texture.repeat.set(state.repeat, state.repeat);
    runtime.texture.needsUpdate = true;
  }
  runtime.mesh.material.map = runtime.texture;
  runtime.mesh.material.needsUpdate = true;
}

function applyMaterial(runtime: Runtime, state: MaterialState) {
  runtime.mesh.material.color.set(state.baseColor);
  runtime.mesh.material.metalness = state.metallic;
  runtime.mesh.material.roughness = state.roughness;
  runtime.mesh.material.side = state.doubleSided ? THREE.DoubleSide : THREE.FrontSide;
  runtime.mesh.material.needsUpdate = true;
}

export function MaterialTextureLab() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const runtimeRef = useRef<Runtime | null>(null);
  const [state, setState] = useState<MaterialState>(DEFAULT_STATE);

  const patchState = (patch: Partial<MaterialState>) =>
    setState((current) => ({ ...current, ...patch }));

  useEffect(() => {
    const runtime = runtimeRef.current;
    if (!runtime) return;
    applyMaterial(runtime, state);
  }, [state.baseColor, state.doubleSided, state.metallic, state.roughness]);

  useEffect(() => {
    const runtime = runtimeRef.current;
    if (!runtime) return;
    installTexture(runtime, state);
  }, [state.pattern, state.repeat, state.wrap]);

  useEffect(() => {
    const runtime = runtimeRef.current;
    if (!runtime) return;
    const next = geometryForShape(state.shape);
    runtime.mesh.geometry.dispose();
    runtime.mesh.geometry = next;
  }, [state.shape]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const renderer = createRenderer(canvas);
    if (!renderer) return;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(46, 1, 0.05, 100);
    camera.position.set(3.3, 2.4, 4.4);

    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.target.set(0, 0.1, 0);
    letTouchScroll(canvas);
    controls.update();

    scene.add(new THREE.HemisphereLight(0xe6efff, 0x273044, 2.1));
    const key = new THREE.DirectionalLight(0xffffff, 4.2);
    key.position.set(4, 5, 4);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0x8bb8ff, 2.1);
    rim.position.set(-4, 2, -3);
    scene.add(rim);

    const material = new THREE.MeshStandardMaterial();
    const mesh = new THREE.Mesh(geometryForShape(state.shape), material);
    scene.add(mesh);

    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(2.7, 64),
      new THREE.MeshStandardMaterial({ color: 0x8b95a7, roughness: 0.95, metalness: 0 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -1.25;
    scene.add(floor);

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
      camera,
      controls,
      mesh,
      texture: null,
      resizeObserver,
      frameId: 0,
    };
    runtimeRef.current = runtime;
    applyMaterial(runtime, state);
    installTexture(runtime, state);

    const clock = new THREE.Clock();
    const render = () => {
      const delta = Math.min(clock.getDelta(), 0.05);
      mesh.rotation.y += delta * 0.18;
      controls.update();
      renderer.render(scene, camera);
      runtime.frameId = requestAnimationFrame(render);
    };
    runtime.frameId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(runtime.frameId);
      resizeObserver.disconnect();
      controls.dispose();
      runtime.texture?.dispose();
      mesh.geometry.dispose();
      material.dispose();
      floor.geometry.dispose();
      (floor.material as THREE.Material).dispose();
      renderer.dispose();
      runtimeRef.current = null;
    };
  }, []);

  return (
    <Lab
      id="material-lab-heading"
      title="Surface"
      viewport={
        <>
          <Viewport hint={ORBIT_HINT}>
            <canvas
              ref={canvasRef}
              className={viewportClass}
              aria-label="Interactive material and texture preview"
            />
          </Viewport>
          <Choice
            label="Shape"
            hideLabel
            value={state.shape}
            options={[
              { value: "sphere", label: "Sphere" },
              { value: "cube", label: "Cube" },
              { value: "torus", label: "Torus knot" },
            ]}
            onChange={(shape) => patchState({ shape })}
          />
        </>
      }
      controls={
        <>
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="base-color">Base color</Label>
            <span className="flex items-center gap-3">
              <code className="font-mono text-xs">{state.baseColor}</code>
              <input
                id="base-color"
                type="color"
                className="h-9 w-12 rounded-md border border-input bg-transparent p-1"
                value={state.baseColor}
                onChange={(event) => patchState({ baseColor: event.target.value })}
              />
            </span>
          </div>
          <PrecisionRange
            label="Metallic"
            value={state.metallic}
            min={0}
            max={1}
            step={0.01}
            onChange={(metallic) => patchState({ metallic })}
          />
          <PrecisionRange
            label="Roughness"
            value={state.roughness}
            min={0}
            max={1}
            step={0.01}
            onChange={(roughness) => patchState({ roughness })}
          />
          <Pick
            label="Texture"
            value={state.pattern}
            onChange={(event) => patchState({ pattern: event.target.value as Pattern })}
          >
            <option value="none">None</option>
            <option value="checker">Checker</option>
            <option value="stripes">Stripes</option>
            <option value="dots">Dots</option>
          </Pick>
          <PrecisionRange
            label="UV repeat"
            value={state.repeat}
            min={0.5}
            max={8}
            step={0.5}
            unit="×"
            disabled={state.pattern === "none"}
            onChange={(repeat) => patchState({ repeat })}
          />
          <Pick
            label="Texture wrap"
            value={state.wrap}
            disabled={state.pattern === "none"}
            onChange={(event) => patchState({ wrap: event.target.value as WrapMode })}
          >
            <option value="repeat">Repeat</option>
            <option value="mirror">Mirrored repeat</option>
            <option value="clamp">Clamp to edge</option>
          </Pick>
          <Check
            label="Double-sided"
            checked={state.doubleSided}
            onChange={(doubleSided) => patchState({ doubleSided })}
          />
          <Button variant="outline" onClick={() => setState(DEFAULT_STATE)}>
            Reset material
          </Button>
          <Note title="Same fields as in Rust">
            <p>
              <code>three-d-assets</code> stores exactly these values: base color, metallic and
              roughness factors, the double-sided flag and the sampler wrapping. The textures are
              generated in the browser for this page.
            </p>
          </Note>
        </>
      }
    />
  );
}
