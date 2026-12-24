"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import * as THREE from "three";
import { cubeMesh, validateMesh } from "@/lib/mesh";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@moritzbrantner/ui/components/stable/table";
import { Surface, SurfaceContent, SurfaceHeader, SurfaceTitle } from "@moritzbrantner/ui/shell";
import { cn } from "@moritzbrantner/ui/lib/cn";
import { Facts, Lab, Note, Notes, viewportClass } from "./lab";
import { Viewport, createRenderer, prefersReducedMotion } from "./viewport";

const comparisonRows = [
  {
    concept: "Vertex data",
    three: "Float32BufferAttribute → geometry.position",
    wgpu: "Packed GpuVertex bytes → VERTEX buffer",
  },
  {
    concept: "Index data",
    three: "geometry.setIndex(indices)",
    wgpu: "u32 bytes → INDEX buffer, Uint32 format",
  },
  {
    concept: "Camera matrices",
    three: "camera.matrixWorldInverse + projectionMatrix",
    wgpu: "three-d-camera view_projection → UNIFORM buffer",
  },
  {
    concept: "Shader / pipeline",
    three: "MeshNormalMaterial chooses and configures renderer programs",
    wgpu: "WGSL module + explicit RenderPipelineDescriptor + bind group",
  },
  {
    concept: "Submission",
    three: "renderer.render(scene, camera)",
    wgpu: "render pass → bind uniform/buffers → draw_indexed → queue.submit",
  },
] as const;

function createCubeGeometry(): THREE.BufferGeometry {
  validateMesh(cubeMesh);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(cubeMesh.vertices.flat(), 3));
  geometry.setIndex([...cubeMesh.indices]);
  geometry.computeVertexNormals();
  return geometry;
}

export function RendererComparisonLab() {
  const viewportRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
    camera.position.set(2.7, 2.0, 3.1);
    camera.lookAt(0, 0, 0);

    const renderer = createRenderer(viewport);
    if (!renderer) return;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    viewport.appendChild(renderer.domElement);

    const geometry = createCubeGeometry();
    const material = new THREE.MeshNormalMaterial({ flatShading: true });
    const cube = new THREE.Mesh(geometry, material);
    const wireGeometry = new THREE.WireframeGeometry(geometry);
    const wireMaterial = new THREE.LineBasicMaterial({ transparent: true, opacity: 0.45 });
    const wireframe = new THREE.LineSegments(wireGeometry, wireMaterial);
    cube.add(wireframe);
    scene.add(cube);

    const resize = () => {
      const width = viewport.clientWidth;
      const height = viewport.clientHeight;
      if (width === 0 || height === 0) return;
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height, false);
    };
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(viewport);
    resize();

    const step = prefersReducedMotion() ? 0 : 0.004;
    let frame = 0;
    const animate = () => {
      cube.rotation.y += step;
      cube.rotation.x = -0.22;
      renderer.render(scene, camera);
      frame = requestAnimationFrame(animate);
    };
    animate();

    return () => {
      cancelAnimationFrame(frame);
      resizeObserver.disconnect();
      wireGeometry.dispose();
      wireMaterial.dispose();
      geometry.dispose();
      material.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, []);

  return (
    <>
      <Lab
        id="same-mesh-heading"
        title="Three.js"
        viewport={
          <Viewport>
            <div
              ref={viewportRef}
              className={cn(viewportClass, "touch-auto h-80 sm:h-80 [&_canvas]:size-full")}
              role="img"
              aria-label="Three.js rendering of the shared indexed cube"
            />
          </Viewport>
        }
        controls={
          <>
            <Facts
              title="The mesh both renderers get"
              facts={[
                { label: "Positions", value: cubeMesh.vertices.length },
                { label: "Indices", value: cubeMesh.indices.length },
                { label: "positions[0]", value: `[${cubeMesh.vertices[0].join(", ")}]` },
                { label: "indices[0..6]", value: `[${cubeMesh.indices.slice(0, 6).join(", ")}]` },
              ]}
            />
            <Note title="Geometry only">
              <p>
                <code>Mesh::unit_cube()</code> in <code>three-d-core</code> holds the same data. It
                knows nothing about buffers, shaders or windows.
              </p>
            </Note>
          </>
        }
      />
    </>
  );
}

/** What each API needs for the same indexed draw. */
export function RendererApiMapping() {
  return (
    <>
      <Surface aria-labelledby="api-mapping-heading" className="grid gap-4">
        <SurfaceHeader>
          <SurfaceTitle id="api-mapping-heading">
            The same steps in Three.js and native wgpu
          </SurfaceTitle>
        </SurfaceHeader>
        <SurfaceContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Step</TableHead>
                <TableHead scope="col">Three.js</TableHead>
                <TableHead scope="col">Native wgpu</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {comparisonRows.map((row) => (
                <TableRow key={row.concept} className="[&>*]:min-w-44 [&>*]:whitespace-normal">
                  <TableHead scope="row">{row.concept}</TableHead>
                  <TableCell>
                    <code className="font-mono text-xs">{row.three}</code>
                  </TableCell>
                  <TableCell>
                    <code className="font-mono text-xs">{row.wgpu}</code>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </SurfaceContent>
      </Surface>
      <Notes>
        <Note title="Order of a native draw">
          <ol className="grid list-decimal gap-1 pl-5 text-muted-foreground">
            <li>
              Pack each <code>Vec3</code> into one <code>Float32x3</code> vertex.
            </li>
            <li>Upload vertices, indices and one camera matrix.</li>
            <li>Describe the vertex layout and the WGSL entry points in a pipeline.</li>
            <li>
              Begin a render pass, bind everything and call <code>draw_indexed</code>.
            </li>
            <li>Finish the encoder and submit it to the queue.</li>
          </ol>
        </Note>
        <Note title="Two depth ranges">
          <p>
            WebGL expects clip-space depth from -1 to 1, WebGPU from 0 to 1.{" "}
            <code>three-d-camera</code> uses the WebGPU range. The parity tests therefore ask
            Three.js for its WebGPU projection before they compare the matrices.
          </p>
        </Note>
        <Note title="Benchmarks">
          <p>
            Pull requests that change the renderer replay two fixed workloads:{" "}
            <Link className="text-primary underline" href="/renderer-performance/">
              object and resource reuse
            </Link>{" "}
            and{" "}
            <Link className="text-primary underline" href="/topology-performance/">
              topology edits
            </Link>
            .
          </p>
        </Note>
      </Notes>
    </>
  );
}
