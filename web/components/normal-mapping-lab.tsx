"use client";

import { PrecisionRange } from "./PrecisionRange";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { deriveTangents, uvQuadMesh } from "@/lib/mesh";
import { Check, Facts, Lab, Note, Notes, viewportClass } from "./lab";
import { Viewport, createRenderer } from "./viewport";
import { cn } from "@moritzbrantner/ui/lib/cn";

function createNormalMap(): THREE.DataTexture {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  const frequency = Math.PI * 8;

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const u = (x + 0.5) / size;
      const v = (y + 0.5) / size;
      const dx = Math.cos(u * frequency) * Math.sin(v * frequency) * 1.35;
      const dy = Math.sin(u * frequency) * Math.cos(v * frequency) * 1.35;
      const normal = new THREE.Vector3(-dx, -dy, 1).normalize();
      const offset = (y * size + x) * 4;
      data[offset] = Math.round((normal.x * 0.5 + 0.5) * 255);
      data[offset + 1] = Math.round((normal.y * 0.5 + 0.5) * 255);
      data[offset + 2] = Math.round((normal.z * 0.5 + 0.5) * 255);
      data[offset + 3] = 255;
    }
  }

  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.colorSpace = THREE.NoColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.needsUpdate = true;
  return texture;
}

export function NormalMappingLab() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const materialRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const normalMapRef = useRef<THREE.DataTexture | null>(null);
  const basisRef = useRef<THREE.Group | null>(null);
  const [normalMapEnabled, setNormalMapEnabled] = useState(true);
  const [showBasis, setShowBasis] = useState(true);
  const [strength, setStrength] = useState(1);
  const tangents = useMemo(() => deriveTangents(uvQuadMesh), []);
  const tangent = tangents[0];
  const normal = uvQuadMesh.attributes?.normals?.[0] ?? ([0, 0, 1] as const);
  const bitangent = useMemo(() => {
    const normalVector = new THREE.Vector3(normal[0], normal[1], normal[2]);
    const tangentVector = new THREE.Vector3(tangent[0], tangent[1], tangent[2]);
    return normalVector.cross(tangentVector).multiplyScalar(tangent[3]).toArray();
  }, [normal, tangent]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const renderer = createRenderer(canvas);
    if (!renderer) return;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
    camera.position.set(0, 0.15, 3.7);

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(uvQuadMesh.vertices.flat(), 3),
    );
    geometry.setAttribute(
      "normal",
      new THREE.Float32BufferAttribute(uvQuadMesh.attributes?.normals?.flat() ?? [], 3),
    );
    geometry.setAttribute(
      "uv",
      new THREE.Float32BufferAttribute(uvQuadMesh.attributes?.uvs?.flat() ?? [], 2),
    );
    geometry.setAttribute("tangent", new THREE.Float32BufferAttribute(tangents.flat(), 4));
    geometry.setIndex([...uvQuadMesh.indices]);

    const normalMap = createNormalMap();
    normalMapRef.current = normalMap;
    const material = new THREE.MeshStandardMaterial({
      color: 0xa9b8d5,
      roughness: 0.58,
      metalness: 0.02,
      normalMap,
      normalScale: new THREE.Vector2(strength, strength),
      side: THREE.DoubleSide,
    });
    materialRef.current = material;

    const root = new THREE.Group();
    root.rotation.set(-0.12, 0.28, 0);
    root.add(new THREE.Mesh(geometry, material));

    const basis = new THREE.Group();
    const origin = new THREE.Vector3(-0.76, -0.76, 0.035);
    const tangentDirection = new THREE.Vector3(tangent[0], tangent[1], tangent[2]);
    const normalDirection = new THREE.Vector3(normal[0], normal[1], normal[2]);
    const bitangentDirection = new THREE.Vector3(bitangent[0], bitangent[1], bitangent[2]);
    basis.add(
      new THREE.ArrowHelper(tangentDirection, origin, 0.72, 0xff887a, 0.12, 0.07),
      new THREE.ArrowHelper(bitangentDirection, origin, 0.72, 0x8ee0a1, 0.12, 0.07),
      new THREE.ArrowHelper(normalDirection, origin, 0.72, 0x8db8ff, 0.12, 0.07),
    );
    basis.visible = showBasis;
    basisRef.current = basis;
    root.add(basis);
    scene.add(root);

    const key = new THREE.DirectionalLight(0xffffff, 3.6);
    key.position.set(2.6, 2.2, 3.5);
    const rim = new THREE.DirectionalLight(0x9bbcff, 1.1);
    rim.position.set(-2.4, 1.2, 2);
    scene.add(key, rim, new THREE.AmbientLight(0xffffff, 0.42));

    const resize = () => {
      const width = Math.max(canvas.clientWidth, 1);
      const height = Math.max(canvas.clientHeight, 1);
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    resize();

    let frameId = 0;
    const render = () => {
      renderer.render(scene, camera);
      frameId = requestAnimationFrame(render);
    };
    render();

    return () => {
      cancelAnimationFrame(frameId);
      observer.disconnect();
      geometry.dispose();
      normalMap.dispose();
      material.dispose();
      renderer.dispose();
      materialRef.current = null;
      normalMapRef.current = null;
      basisRef.current = null;
    };
  }, [bitangent, normal, tangent, tangents]);

  useEffect(() => {
    const material = materialRef.current;
    if (!material) return;
    material.normalScale.set(strength, strength);
    material.normalMap = normalMapEnabled ? normalMapRef.current : null;
    material.needsUpdate = true;
  }, [normalMapEnabled, strength]);

  useEffect(() => {
    if (basisRef.current) basisRef.current.visible = showBasis;
  }, [showBasis]);

  const vector = (values: readonly number[]) => `[${values.join(", ")}]`;
  return (
    <>
      <Lab
        id="normal-mapping-heading"
        title="Flat quad, bumpy light"
        viewport={
          <Viewport>
            <canvas
              ref={canvasRef}
              className={cn(viewportClass, "touch-auto")}
              aria-label="Flat quad shaded with a procedural tangent-space normal map"
            />
          </Viewport>
        }
        controls={
          <>
            <Check
              label="Apply normal map"
              checked={normalMapEnabled}
              onChange={setNormalMapEnabled}
            />
            <PrecisionRange
              label="Normal strength"
              value={strength}
              min={0}
              max={2}
              step={0.05}
              onChange={setStrength}
            />
            <Check label="Show tangent basis" checked={showBasis} onChange={setShowBasis} />
            <Facts
              title="Basis at one vertex"
              facts={[
                { label: "Tangent T (red)", value: vector(tangent.slice(0, 3)) },
                {
                  label: "Bitangent B (green)",
                  value: vector(bitangent.map((value) => Number(value.toFixed(0)))),
                },
                { label: "Normal N (blue)", value: vector(normal) },
                { label: "Handedness w", value: tangent[3] },
              ]}
            />
          </>
        }
      />
      <Notes>
        <Note title="What the texture stores">
          <p>
            Each RGB value encodes a direction around the local normal. The renderer maps the
            channels to the range -1 to 1 and turns the direction with the tangent basis before it
            computes the light.
          </p>
        </Note>
        <Note title="Why a tangent has four components">
          <p>
            The fourth value is a sign. With it, <code>B = w × cross(N, T)</code> gives the
            bitangent even when the UVs are mirrored, without storing three more numbers per vertex.
          </p>
        </Note>
        <Note title="Where it lives in Rust">
          <p>
            <code>three-d-core</code> derives the tangents, <code>three-d-formats</code> keeps glTF{" "}
            <code>TANGENT</code> attributes and <code>three-d-assets</code> binds normal maps to
            materials.
          </p>
        </Note>
      </Notes>
    </>
  );
}
