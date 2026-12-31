"use client";

import { PrecisionRange } from "./PrecisionRange";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import * as THREE from "three";
import { viewportGrid } from "@/lib/three-resources";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { VertexNormalsHelper } from "three/examples/jsm/helpers/VertexNormalsHelper.js";
import {
  buildAdvancedLessonScene,
  type AdvancedSceneRuntime,
} from "@/components/advanced-three-lessons";
import { DEFAULT_ADVANCED_STATE, type AdvancedLessonState } from "@/lib/animation-data";
import {
  coloredTriangleMesh,
  cubeMesh,
  subdividedPlane,
  triangleMesh,
  triangleNormal,
  uvQuadMesh,
  validateMesh,
  type IndexedMesh,
} from "@/lib/mesh";
import { lessons, type LessonId } from "@/lib/lessons";
import { useQuery } from "@/lib/query";
import { Button } from "@moritzbrantner/ui/components/stable/button";
import { cn } from "@moritzbrantner/ui/lib/cn";
import { Surface, SurfaceContent, useShowcaseTheme } from "@moritzbrantner/ui/shell";
import { Choice, Facts, Note, Pick, viewportClass } from "./lab";
import {
  ORBIT_HINT,
  Viewport,
  createRenderer,
  letTouchScroll,
  prefersReducedMotion,
} from "./viewport";

type TransformState = {
  rotateY: number;
  scale: number;
  lift: number;
};

type ProjectionMode = "perspective" | "orthographic";
type CullMode = "front" | "double";

type SceneRuntime = {
  root: THREE.Group;
  animated: THREE.Object3D | null;
  transformTarget: THREE.Object3D | null;
  setCullMode: ((mode: CullMode) => void) | null;
  updateSubdivisions: ((segments: number) => void) | null;
  advanced: AdvancedSceneRuntime | null;
};

const DEFAULT_TRANSFORM: TransformState = { rotateY: 35, scale: 1, lift: 0 };
const DEFAULT_SUBDIVISIONS = 4;

function meshGeometry(mesh: IndexedMesh): THREE.BufferGeometry {
  validateMesh(mesh);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(mesh.vertices.flat(), 3));
  geometry.setIndex([...mesh.indices]);

  if (mesh.attributes?.normals) {
    geometry.setAttribute(
      "normal",
      new THREE.Float32BufferAttribute(mesh.attributes.normals.flat(), 3),
    );
  } else {
    geometry.computeVertexNormals();
  }

  if (mesh.attributes?.uvs) {
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(mesh.attributes.uvs.flat(), 2));
  }

  if (mesh.attributes?.colors) {
    geometry.setAttribute(
      "color",
      new THREE.Float32BufferAttribute(mesh.attributes.colors.flat(), 3),
    );
  }

  return geometry;
}

function disposeObject(root: THREE.Object3D) {
  root.traverse((object) => {
    if (
      object instanceof THREE.Mesh ||
      object instanceof THREE.Line ||
      object instanceof THREE.Points
    ) {
      object.geometry.dispose();
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      materials.forEach((material) => {
        const mappedMaterial = material as THREE.Material & { map?: THREE.Texture | null };
        mappedMaterial.map?.dispose();
        material.dispose();
      });
    }
  });
}

function makePointCloud(positions: readonly (readonly number[])[], size: number, color: number) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions.flat(), 3));
  return new THREE.Points(
    geometry,
    new THREE.PointsMaterial({ color, size, sizeAttenuation: true }),
  );
}

function makeCheckerTexture(): THREE.DataTexture {
  const size = 8;
  const data = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const offset = (y * size + x) * 4;
      const light = (Math.floor(x / 2) + Math.floor(y / 2)) % 2 === 0;
      const value = light ? 235 : 42;
      data[offset] = value;
      data[offset + 1] = light ? 235 : 112;
      data[offset + 2] = light ? 235 : 185;
      data[offset + 3] = 255;
    }
  }

  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.needsUpdate = true;
  return texture;
}

function buildLessonScene(
  id: LessonId,
  options: {
    cullMode: CullMode;
    subdivisions: number;
    advancedState: AdvancedLessonState;
    /** Line and point color that stays visible on the current theme. */
    ink: number;
  },
): SceneRuntime {
  const root = new THREE.Group();
  let animated: THREE.Object3D | null = null;
  let transformTarget: THREE.Object3D | null = null;
  let setCullMode: SceneRuntime["setCullMode"] = null;
  let updateSubdivisions: SceneRuntime["updateSubdivisions"] = null;

  if (id === "coordinates") {
    root.add(new THREE.AxesHelper(2.4));
    const cube = new THREE.Mesh(
      new THREE.BoxGeometry(0.65, 0.65, 0.65),
      new THREE.MeshNormalMaterial({ transparent: true, opacity: 0.72 }),
    );
    cube.position.set(0.6, 0.45, 0.35);
    root.add(cube);
  }

  if (id === "vertices") {
    root.add(makePointCloud(triangleMesh.vertices, 0.22, options.ink));
    const lineGeometry = new THREE.BufferGeometry().setFromPoints(
      [...triangleMesh.vertices, triangleMesh.vertices[0]].map(
        ([x, y, z]) => new THREE.Vector3(x, y, z),
      ),
    );
    root.add(new THREE.Line(lineGeometry, new THREE.LineBasicMaterial({ color: options.ink })));
  }

  if (id === "triangles") {
    const geometry = meshGeometry(triangleMesh);
    root.add(new THREE.Mesh(geometry, new THREE.MeshNormalMaterial({ side: THREE.DoubleSide })));
    root.add(
      new THREE.LineSegments(
        new THREE.WireframeGeometry(geometry),
        new THREE.LineBasicMaterial({ color: options.ink }),
      ),
    );
    root.add(makePointCloud(triangleMesh.vertices, 0.16, options.ink));
  }

  if (id === "indexed-meshes") {
    const geometry = meshGeometry(cubeMesh);
    root.add(new THREE.Mesh(geometry, new THREE.MeshNormalMaterial({ flatShading: true })));
    root.add(
      new THREE.LineSegments(
        new THREE.WireframeGeometry(geometry),
        new THREE.LineBasicMaterial({ color: options.ink }),
      ),
    );
    root.add(makePointCloud(cubeMesh.vertices, 0.1, options.ink));
  }

  if (id === "normals") {
    const geometry = new THREE.BoxGeometry(1.5, 1.5, 1.5, 1, 1, 1);
    const cube = new THREE.Mesh(
      geometry,
      new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0 }),
    );
    root.add(cube, new VertexNormalsHelper(cube, 0.35));
  }

  if (id === "transforms") {
    const cube = new THREE.Mesh(
      meshGeometry(cubeMesh),
      new THREE.MeshNormalMaterial({ flatShading: true }),
    );
    root.add(cube, new THREE.AxesHelper(1.8));
    transformTarget = cube;
  }

  if (id === "projection") {
    [-1.5, 0, 1.5].forEach((z, index) => {
      const cube = new THREE.Mesh(
        new THREE.BoxGeometry(0.7, 0.7, 0.7),
        new THREE.MeshNormalMaterial(),
      );
      cube.position.set((index - 1) * 0.8, 0, z);
      root.add(cube);
    });
  }

  if (id === "lighting") {
    root.add(
      new THREE.Mesh(
        new THREE.SphereGeometry(1, 48, 32),
        new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.05 }),
      ),
    );
  }

  if (id === "animation") {
    const knot = new THREE.Mesh(
      new THREE.TorusKnotGeometry(0.82, 0.24, 128, 20),
      new THREE.MeshNormalMaterial(),
    );
    root.add(knot);
    animated = knot;
  }

  if (id === "normal-modes") {
    const flatGeometry = new THREE.IcosahedronGeometry(0.88, 2);
    const smoothGeometry = flatGeometry.clone();
    smoothGeometry.computeVertexNormals();

    const flat = new THREE.Mesh(
      flatGeometry,
      new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0, flatShading: true }),
    );
    const smooth = new THREE.Mesh(
      smoothGeometry,
      new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0, flatShading: false }),
    );
    flat.position.x = -1.15;
    smooth.position.x = 1.15;
    root.add(flat, smooth);
  }

  if (id === "uvs") {
    const geometry = meshGeometry(uvQuadMesh);
    const material = new THREE.MeshBasicMaterial({
      map: makeCheckerTexture(),
      side: THREE.DoubleSide,
    });
    root.add(new THREE.Mesh(geometry, material));
    root.add(
      new THREE.LineSegments(
        new THREE.WireframeGeometry(geometry),
        new THREE.LineBasicMaterial({ color: options.ink }),
      ),
    );
  }

  if (id === "vertex-colors") {
    const geometry = meshGeometry(coloredTriangleMesh);
    root.add(
      new THREE.Mesh(
        geometry,
        new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }),
      ),
    );
    root.add(
      new THREE.Points(
        geometry.clone(),
        new THREE.PointsMaterial({ size: 0.16, sizeAttenuation: true, vertexColors: true }),
      ),
    );
  }

  if (id === "winding") {
    const materials: THREE.MeshNormalMaterial[] = [];
    const addTriangle = (reversed: boolean, x: number) => {
      const mesh = reversed
        ? { vertices: triangleMesh.vertices, indices: [0, 2, 1] as const }
        : triangleMesh;
      const geometry = meshGeometry(mesh);
      const material = new THREE.MeshNormalMaterial({
        side: options.cullMode === "front" ? THREE.FrontSide : THREE.DoubleSide,
      });
      const group = new THREE.Group();
      group.position.x = x;
      group.scale.setScalar(0.72);
      group.add(new THREE.Mesh(geometry, material));
      group.add(
        new THREE.LineSegments(
          new THREE.WireframeGeometry(geometry),
          new THREE.LineBasicMaterial({ color: options.ink }),
        ),
      );

      const normal = triangleNormal(mesh, 0);
      if (normal) {
        group.add(
          new THREE.ArrowHelper(new THREE.Vector3(...normal), new THREE.Vector3(0, -0.16, 0), 0.9),
        );
      }

      materials.push(material);
      root.add(group);
    };

    addTriangle(false, -1.2);
    addTriangle(true, 1.2);
    setCullMode = (mode) => {
      materials.forEach((material) => {
        material.side = mode === "front" ? THREE.FrontSide : THREE.DoubleSide;
        material.needsUpdate = true;
      });
    };
  }

  if (id === "procedural") {
    const proceduralRoot = new THREE.Group();
    root.add(proceduralRoot);

    const install = (segments: number) => {
      disposeObject(proceduralRoot);
      proceduralRoot.clear();
      const geometry = meshGeometry(subdividedPlane(segments));
      proceduralRoot.add(
        new THREE.Mesh(
          geometry,
          new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0, side: THREE.DoubleSide }),
        ),
      );
      proceduralRoot.add(
        new THREE.LineSegments(
          new THREE.WireframeGeometry(geometry),
          new THREE.LineBasicMaterial({ color: options.ink }),
        ),
      );
    };

    install(options.subdivisions);
    updateSubdivisions = install;
  }

  const advanced = buildAdvancedLessonScene(id, options.advancedState, options.ink);
  if (advanced) root.add(advanced.root);

  return { root, animated, transformTarget, setCullMode, updateSubdivisions, advanced };
}

/** The address names the lesson, so it can be linked and Back returns to it. */
export function ThreeLab() {
  // The exported page is the fallback. Nothing keeps a choice there, so it gets no way to take one.
  return (
    <Suspense fallback={<LessonLab lessonId="coordinates" choose={undefined} />}>
      <LinkedLab />
    </Suspense>
  );
}

function LinkedLab() {
  const [query, setQuery] = useQuery();
  const { id } = lessons.find((entry) => entry.id === query.get("lesson")) ?? lessons[0];
  return (
    <LessonLab
      lessonId={id}
      choose={(next) => setQuery({ lesson: next === lessons[0].id ? undefined : next }, "push")}
    />
  );
}

/** Undefined while nothing could keep a choice: what chooses a lesson is then disabled. */
type Choose = ((id: LessonId) => void) | undefined;

/** Where the visitor is in the course, and the way to the lessons beside it. */
function LessonSteps({ lessonId, choose }: { lessonId: LessonId; choose: Choose }) {
  const index = lessons.findIndex(({ id }) => id === lessonId);
  const step = (label: string, to: number) => {
    const lesson = lessons[to];
    return (
      <Button
        size="sm"
        variant="outline"
        className="min-h-10"
        aria-label={`${label} lesson`}
        title={lesson?.title}
        disabled={!lesson || !choose}
        onClick={choose && (() => choose(lesson.id))}
      >
        {label}
      </Button>
    );
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <p aria-live="polite" className="mr-auto text-sm text-muted-foreground tabular-nums">
        Lesson {index + 1} of {lessons.length}
      </p>
      {step("Previous", index - 1)}
      {step("Next", index + 1)}
    </div>
  );
}

function LessonLab({ lessonId, choose }: { lessonId: LessonId; choose: Choose }) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const runtimeRef = useRef<SceneRuntime | null>(null);
  const animationEnabledRef = useRef(true);
  const transformRef = useRef<TransformState>(DEFAULT_TRANSFORM);
  const projectionRef = useRef<ProjectionMode>("perspective");
  const cullModeRef = useRef<CullMode>("front");
  const subdivisionsRef = useRef(DEFAULT_SUBDIVISIONS);
  const advancedStateRef = useRef<AdvancedLessonState>(DEFAULT_ADVANCED_STATE);

  const [animationEnabled, setAnimationEnabled] = useState(true);
  const [transform, setTransform] = useState<TransformState>(DEFAULT_TRANSFORM);
  const [projection, setProjection] = useState<ProjectionMode>("perspective");
  const [cullMode, setCullMode] = useState<CullMode>("front");
  const [subdivisions, setSubdivisions] = useState(DEFAULT_SUBDIVISIONS);
  const [advancedState, setAdvancedState] = useState<AdvancedLessonState>(DEFAULT_ADVANCED_STATE);

  const ink = useShowcaseTheme() === "dark" ? 0xffffff : 0x1f2937;

  const lesson = useMemo(
    () => lessons.find((entry) => entry.id === lessonId) ?? lessons[0],
    [lessonId],
  );
  const stats = useMemo(() => {
    if (lessonId === "procedural") {
      return [
        ["segments", String(subdivisions)],
        ["vertices", String((subdivisions + 1) ** 2)],
        ["triangles", String(2 * subdivisions ** 2)],
      ] as const;
    }
    if (lessonId === "matrix-composition") {
      return [
        ["matrix", "4 × 4 / 16 scalars"],
        ["Y rotation", `${advancedState.matrixAngle}°`],
        ["order", "T × R × S"],
      ] as const;
    }
    if (lessonId === "hierarchy") {
      return [
        ["nodes", "3"],
        ["parent angle", `${advancedState.hierarchyAngle}°`],
        ["world rule", "parent × local"],
      ] as const;
    }
    if (lessonId === "keyframes") {
      return [
        ["keyframes", "3"],
        ["time", `${advancedState.keyframeTime.toFixed(2)} s`],
        ["interpolation", advancedState.keyframeInterpolation],
      ] as const;
    }
    if (lessonId === "quaternions") {
      return [
        ["interpolation", `${Math.round(advancedState.rotationT * 100)}%`],
        ["left", "Euler XYZ"],
        ["right", "quaternion SLERP"],
      ] as const;
    }
    if (lessonId === "skinning") {
      return [
        ["joints", "3"],
        ["middle bend", `${advancedState.skeletonBend}°`],
        ["influences", "up to 2 used / 4 slots"],
      ] as const;
    }
    if (lessonId === "gltf-animation") {
      return [
        ["asset", "embedded glTF 2.0"],
        ["clip", "Bounce / 2 s"],
        ["playback", advancedState.gltfPlaying ? "playing" : "paused"],
      ] as const;
    }
    return lesson.stats;
  }, [advancedState, lesson, lessonId, subdivisions]);

  const updateAdvanced = (patch: Partial<AdvancedLessonState>) => {
    setAdvancedState((current) => ({ ...current, ...patch }));
  };

  useEffect(() => {
    if (!prefersReducedMotion()) return;
    setAnimationEnabled(false);
    setAdvancedState((current) => ({ ...current, gltfPlaying: false }));
  }, []);

  useEffect(() => {
    animationEnabledRef.current = animationEnabled;
  }, [animationEnabled]);

  useEffect(() => {
    transformRef.current = transform;
  }, [transform]);

  useEffect(() => {
    projectionRef.current = projection;
  }, [projection]);

  useEffect(() => {
    cullModeRef.current = cullMode;
    runtimeRef.current?.setCullMode?.(cullMode);
  }, [cullMode]);

  useEffect(() => {
    subdivisionsRef.current = subdivisions;
    runtimeRef.current?.updateSubdivisions?.(subdivisions);
  }, [subdivisions]);

  useEffect(() => {
    advancedStateRef.current = advancedState;
    runtimeRef.current?.advanced?.setState(advancedState);
  }, [advancedState]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;

    const scene = new THREE.Scene();

    const renderer = createRenderer(viewport);
    if (!renderer) return;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    viewport.appendChild(renderer.domElement);

    const perspectiveCamera = new THREE.PerspectiveCamera(48, 1, 0.1, 100);
    perspectiveCamera.position.set(3.4, 2.5, 4.4);

    const orthographicCamera = new THREE.OrthographicCamera(-2.6, 2.6, 2.6, -2.6, 0.1, 100);
    orthographicCamera.position.copy(perspectiveCamera.position);

    const perspectiveControls = new OrbitControls(perspectiveCamera, renderer.domElement);
    perspectiveControls.enableDamping = true;
    perspectiveControls.target.set(0, 0, 0);

    const orthographicControls = new OrbitControls(orthographicCamera, renderer.domElement);
    orthographicControls.enableDamping = true;
    orthographicControls.target.copy(perspectiveControls.target);
    orthographicControls.enabled = false;
    letTouchScroll(renderer.domElement);

    const ambient = new THREE.AmbientLight(0xffffff, 1.4);
    const directional = new THREE.DirectionalLight(0xffffff, 3.4);
    directional.position.set(3, 4, 2);
    scene.add(ambient, directional);

    const grid = viewportGrid(8, 16);
    grid.position.y = -1.75;
    scene.add(grid);

    const lessonRoot = new THREE.Group();
    scene.add(lessonRoot);

    function installLesson(id: LessonId) {
      if (runtimeRef.current) {
        runtimeRef.current.advanced?.dispose();
        lessonRoot.remove(runtimeRef.current.root);
        disposeObject(runtimeRef.current.root);
      }
      const runtime = buildLessonScene(id, {
        cullMode: cullModeRef.current,
        subdivisions: subdivisionsRef.current,
        advancedState: advancedStateRef.current,
        ink,
      });
      lessonRoot.add(runtime.root);
      runtimeRef.current = runtime;
    }

    installLesson(lessonId);

    const resize = () => {
      const width = Math.max(viewport.clientWidth, 1);
      const height = Math.max(viewport.clientHeight, 1);
      renderer.setSize(width, height, false);
      perspectiveCamera.aspect = width / height;
      perspectiveCamera.updateProjectionMatrix();
      const aspect = width / height;
      const heightUnits = 5.2;
      orthographicCamera.left = (-heightUnits * aspect) / 2;
      orthographicCamera.right = (heightUnits * aspect) / 2;
      orthographicCamera.top = heightUnits / 2;
      orthographicCamera.bottom = -heightUnits / 2;
      orthographicCamera.updateProjectionMatrix();
    };

    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(viewport);

    const clock = new THREE.Clock();
    let frame = 0;
    const render = () => {
      const delta = Math.min(clock.getDelta(), 0.05);
      const runtime = runtimeRef.current;

      if (runtime?.animated && animationEnabledRef.current) {
        runtime.animated.rotation.x += delta * 0.55;
        runtime.animated.rotation.y += delta * 0.9;
      }

      if (runtime?.transformTarget) {
        const current = transformRef.current;
        runtime.transformTarget.rotation.y = THREE.MathUtils.degToRad(current.rotateY);
        runtime.transformTarget.scale.setScalar(current.scale);
        runtime.transformTarget.position.y = current.lift;
      }

      runtime?.advanced?.tick(delta);

      const orthographic = projectionRef.current === "orthographic";
      perspectiveControls.enabled = !orthographic;
      orthographicControls.enabled = orthographic;
      const controls = orthographic ? orthographicControls : perspectiveControls;
      const camera = orthographic ? orthographicCamera : perspectiveCamera;
      controls.update();
      renderer.render(scene, camera);
      frame = requestAnimationFrame(render);
    };
    frame = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      perspectiveControls.dispose();
      orthographicControls.dispose();
      runtimeRef.current?.advanced?.dispose();
      disposeObject(scene);
      renderer.dispose();
      renderer.domElement.remove();
      runtimeRef.current = null;
    };
  }, [lessonId, ink]);

  return (
    <Surface aria-label="Interactive 3D fundamentals lab">
      <SurfaceContent className="grid grid-cols-1 gap-6 lg:grid-cols-[14rem_minmax(0,1fr)] lg:grid-rows-[auto_1fr] xl:grid-cols-[14rem_minmax(0,1fr)_20rem] xl:grid-rows-none">
        <div className="lg:hidden">
          <Pick
            label="Lesson"
            value={lessonId}
            disabled={!choose}
            onChange={choose && ((event) => choose(event.target.value as LessonId))}
          >
            {lessons.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.title}
              </option>
            ))}
          </Pick>
        </div>
        <nav
          className="hidden content-start gap-0.5 lg:row-span-2 lg:grid xl:row-span-1"
          aria-label="3D lessons"
        >
          {lessons.map((entry, index) => (
            <Button
              key={entry.id}
              size="sm"
              variant={entry.id === lessonId ? "secondary" : "ghost"}
              className="h-auto justify-start py-2 text-left whitespace-normal"
              aria-pressed={entry.id === lessonId}
              disabled={!choose}
              onClick={choose && (() => choose(entry.id))}
            >
              <span
                aria-hidden="true"
                className="w-5 shrink-0 text-right text-muted-foreground tabular-nums"
              >
                {index + 1}
              </span>
              {entry.title}
            </Button>
          ))}
        </nav>

        <div className="grid min-w-0 content-start gap-4">
          <LessonSteps lessonId={lessonId} choose={choose} />
          <div>
            <h2 className="text-lg font-medium">{lesson.title}</h2>
            <p className="text-sm text-muted-foreground">{lesson.summary}</p>
          </div>
          <Viewport hint={ORBIT_HINT}>
            <div
              ref={viewportRef}
              role="group"
              className={cn(viewportClass, "touch-pan-y [&_canvas]:size-full")}
              aria-label={`Interactive 3D view for ${lesson.title}`}
            />
          </Viewport>

          {lessonId === "transforms" && (
            <div
              className="grid items-end gap-5 sm:grid-cols-2 xl:grid-cols-3"
              role="group"
              aria-label="Transform controls"
            >
              <PrecisionRange
                label="Rotate Y"
                value={transform.rotateY}
                min={-180}
                max={180}
                unit="°"
                onChange={(rotateY) => setTransform((current) => ({ ...current, rotateY }))}
              />
              <PrecisionRange
                label="Scale"
                value={transform.scale}
                min={0.3}
                max={2}
                step={0.1}
                unit="×"
                onChange={(scale) => setTransform((current) => ({ ...current, scale }))}
              />
              <PrecisionRange
                label="Lift Y"
                value={transform.lift}
                min={-0.8}
                max={1}
                step={0.1}
                onChange={(lift) => setTransform((current) => ({ ...current, lift }))}
              />
              <Button
                variant="outline"
                className="justify-self-start"
                onClick={() => setTransform(DEFAULT_TRANSFORM)}
              >
                Reset transform
              </Button>
            </div>
          )}

          {lessonId === "projection" && (
            <Choice
              label="Projection mode"
              value={projection}
              options={[
                { value: "perspective", label: "Perspective" },
                { value: "orthographic", label: "Orthographic" },
              ]}
              onChange={setProjection}
            />
          )}

          {lessonId === "animation" && (
            <Button
              variant="outline"
              className="justify-self-start"
              onClick={() => setAnimationEnabled((value) => !value)}
            >
              {animationEnabled ? "Pause animation" : "Resume animation"}
            </Button>
          )}

          {lessonId === "winding" && (
            <Choice
              label="Back-face culling mode"
              value={cullMode}
              options={[
                { value: "front", label: "Front faces only" },
                { value: "double", label: "Double-sided" },
              ]}
              onChange={setCullMode}
            />
          )}

          {lessonId === "procedural" && (
            <div
              className="grid items-end gap-5 sm:grid-cols-2 xl:grid-cols-3"
              role="group"
              aria-label="Subdivision controls"
            >
              <PrecisionRange
                label="Segments"
                integer
                value={subdivisions}
                min={1}
                max={16}
                onChange={setSubdivisions}
              />
            </div>
          )}

          {lessonId === "matrix-composition" && (
            <div
              className="grid items-end gap-5 sm:grid-cols-2 xl:grid-cols-3"
              role="group"
              aria-label="Matrix composition controls"
            >
              <PrecisionRange
                label="Rotation Y"
                value={advancedState.matrixAngle}
                min={-180}
                max={180}
                unit="°"
                onChange={(matrixAngle) => updateAdvanced({ matrixAngle })}
              />
            </div>
          )}

          {lessonId === "hierarchy" && (
            <div
              className="grid items-end gap-5 sm:grid-cols-2 xl:grid-cols-3"
              role="group"
              aria-label="Hierarchy controls"
            >
              <PrecisionRange
                label="Parent angle"
                value={advancedState.hierarchyAngle}
                min={-110}
                max={110}
                unit="°"
                onChange={(hierarchyAngle) => updateAdvanced({ hierarchyAngle })}
              />
            </div>
          )}

          {lessonId === "keyframes" && (
            <div
              className="grid items-end gap-5 sm:grid-cols-2 xl:grid-cols-3"
              role="group"
              aria-label="Keyframe controls"
            >
              <PrecisionRange
                label="Time"
                value={advancedState.keyframeTime}
                min={0}
                max={2}
                step={0.01}
                unit="s"
                disabled={advancedState.keyframePlaying}
                onChange={(keyframeTime) => updateAdvanced({ keyframeTime })}
              />
              <Choice
                label="Keyframe interpolation"
                value={advancedState.keyframeInterpolation}
                options={[
                  { value: "linear", label: "Linear" },
                  { value: "smooth", label: "Smooth" },
                ]}
                onChange={(keyframeInterpolation) => updateAdvanced({ keyframeInterpolation })}
              />
              <Button
                variant="outline"
                className="justify-self-start"
                onClick={() => updateAdvanced({ keyframePlaying: !advancedState.keyframePlaying })}
              >
                {advancedState.keyframePlaying ? "Pause clip" : "Play clip"}
              </Button>
            </div>
          )}

          {lessonId === "quaternions" && (
            <div
              className="grid items-end gap-5 sm:grid-cols-2 xl:grid-cols-3"
              role="group"
              aria-label="Rotation interpolation controls"
            >
              <PrecisionRange
                label="Endpoint interpolation"
                value={advancedState.rotationT * 100}
                min={0}
                max={100}
                step={1}
                unit="%"
                onChange={(percent) => updateAdvanced({ rotationT: percent / 100 })}
              />
            </div>
          )}

          {lessonId === "skinning" && (
            <div
              className="grid items-end gap-5 sm:grid-cols-2 xl:grid-cols-3"
              role="group"
              aria-label="Skeleton controls"
            >
              <PrecisionRange
                label="Middle joint bend"
                value={advancedState.skeletonBend}
                min={-80}
                max={80}
                unit="°"
                onChange={(skeletonBend) => updateAdvanced({ skeletonBend })}
              />
            </div>
          )}

          {lessonId === "gltf-animation" && (
            <Button
              variant="outline"
              className="justify-self-start"
              onClick={() => updateAdvanced({ gltfPlaying: !advancedState.gltfPlaying })}
            >
              {advancedState.gltfPlaying ? "Pause glTF clip" : "Resume glTF clip"}
            </Button>
          )}
        </div>

        <aside
          aria-label="Lesson notes"
          className="grid min-w-0 content-start gap-5 lg:col-start-2 xl:col-start-auto"
        >
          <p className="text-sm leading-6">{lesson.explanation}</p>
          <Note title="Try this">
            <p>{lesson.notice}</p>
          </Note>
          <Facts facts={stats.map(([label, value]) => ({ label, value }))} />
          <Note title="In code">
            <p>
              Three.js: <code className="text-foreground">{lesson.three}</code>
            </p>
            <p>
              Rust: <code className="text-foreground">{lesson.rust}</code>
            </p>
          </Note>
          {lesson.more ? (
            <Link
              className="text-sm font-medium text-primary underline underline-offset-4"
              href={`/${lesson.more.path}`}
            >
              {lesson.more.label}
            </Link>
          ) : null}
        </aside>
      </SurfaceContent>
    </Surface>
  );
}
