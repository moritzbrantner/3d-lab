"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { viewportGrid } from "@/lib/three-resources";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { createEditorScene } from "@/lib/scene-editor";
import {
  canRedoEditorCommand,
  canUndoEditorCommand,
  commitMeshTopology,
  createEditorCommandLog,
  currentEditorTopology,
  redoEditorCommand,
  undoEditorCommand,
  type EditorCommandLog,
} from "@/lib/scene-editor-history";
import {
  persistentTriangleAt,
  persistentVertexAt,
  type PersistentMeshTopology,
} from "@/lib/scene-editor-topology-persistent";
import {
  topologyStructuralBudgetViolations,
  type MeshEdge,
  type MeshTopologyOperation,
  type MeshTopologyWorkObservations,
} from "@/lib/scene-editor-topology";
import {
  createTopologyGeometryAdapter,
  type TopologyGeometryAdapter,
  type TopologyRendererWorkObservations,
} from "@/lib/topology-renderer-adapter";
import type { Vec3 } from "@/lib/mesh";
import { Button } from "@moritzbrantner/ui/components/stable/button";
import { Choice, Facts, Lab, Pick, viewportClass } from "./lab";
import { Viewport, createRenderer } from "./viewport";
import { PrecisionRange } from "./PrecisionRange";

type SelectionMode = "face" | "edge";

type Runtime = {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  material: THREE.MeshStandardMaterial;
  adapter: TopologyGeometryAdapter | null;
  nodeId: string | null;
  highlight: THREE.Object3D | null;
  resizeObserver: ResizeObserver;
  frameId: number;
};

function localPoint(value: THREE.Vector3): Vec3 {
  return [value.x, value.y, value.z];
}

function subtract(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function addScaled(a: Vec3, direction: Vec3, scale: number): Vec3 {
  return [a[0] + direction[0] * scale, a[1] + direction[1] * scale, a[2] + direction[2] * scale];
}

function pointSegmentDistanceSquared(point: Vec3, a: Vec3, b: Vec3): number {
  const direction = subtract(b, a);
  const denominator = dot(direction, direction);
  if (denominator <= Number.EPSILON) return dot(subtract(point, a), subtract(point, a));
  const t = Math.max(0, Math.min(1, dot(subtract(point, a), direction) / denominator));
  const closest = addScaled(a, direction, t);
  const delta = subtract(point, closest);
  return dot(delta, delta);
}

function normalizedEdge(edge: MeshEdge): MeshEdge {
  return edge[0] < edge[1] ? edge : [edge[1], edge[0]];
}

function nearestPersistentTriangleEdge(
  topology: PersistentMeshTopology,
  triangleIndex: number,
  point: Vec3,
): MeshEdge {
  const [a, b, c] = persistentTriangleAt(topology, triangleIndex);
  const candidates: readonly MeshEdge[] = [
    [a, b],
    [b, c],
    [c, a],
  ];
  let best = normalizedEdge(candidates[0]);
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const edge of candidates) {
    const normalized = normalizedEdge(edge);
    const distance = pointSegmentDistanceSquared(
      point,
      persistentVertexAt(topology, normalized[0]),
      persistentVertexAt(topology, normalized[1]),
    );
    const key = `${normalized[0]}:${normalized[1]}`;
    const bestKey = `${best[0]}:${best[1]}`;
    if (distance < bestDistance || (distance === bestDistance && key < bestKey)) {
      best = normalized;
      bestDistance = distance;
    }
  }
  return best;
}

function disposeHighlight(highlight: THREE.Object3D | null): void {
  if (!highlight) return;
  highlight.removeFromParent();
  if (highlight instanceof THREE.Line) {
    highlight.geometry.dispose();
    highlight.material.dispose();
  } else if (highlight instanceof THREE.Mesh) {
    highlight.geometry.dispose();
    const materials = Array.isArray(highlight.material) ? highlight.material : [highlight.material];
    materials.forEach((material) => material.dispose());
  }
}

function faceHighlight(topology: PersistentMeshTopology, triangleIndex: number): THREE.Mesh | null {
  if (triangleIndex < 0 || triangleIndex >= topology.triangleCount) return null;
  const triangle = persistentTriangleAt(topology, triangleIndex);
  const vertices = triangle.map((index) => persistentVertexAt(topology, index));
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices.flat(), 3));
  geometry.setIndex([0, 1, 2]);
  const material = new THREE.MeshBasicMaterial({
    color: 0x68a7ff,
    transparent: true,
    opacity: 0.42,
    side: THREE.DoubleSide,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const highlight = new THREE.Mesh(geometry, material);
  highlight.renderOrder = 5;
  return highlight;
}

function edgeHighlight(topology: PersistentMeshTopology, edge: MeshEdge): THREE.Line | null {
  if (edge[0] >= topology.vertexCount || edge[1] >= topology.vertexCount) return null;
  const a = persistentVertexAt(topology, edge[0]);
  const b = persistentVertexAt(topology, edge[1]);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute([...a, ...b], 3));
  const material = new THREE.LineBasicMaterial({ color: 0xff9f43, depthTest: false });
  const highlight = new THREE.Line(geometry, material);
  highlight.renderOrder = 6;
  return highlight;
}

function latestTopologyObservation(log: EditorCommandLog): {
  observations: MeshTopologyWorkObservations;
  operation: MeshTopologyOperation;
} | null {
  if (log.cursor === 0) return null;
  const command = log.entries[log.cursor - 1];
  if (command.kind !== "edit-mesh-topology") return null;
  return { observations: command.observations, operation: command.operation };
}

export function SceneTopologyLab() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const runtimeRef = useRef<Runtime | null>(null);
  const topologyRef = useRef<PersistentMeshTopology | null>(null);
  const selectionModeRef = useRef<SelectionMode>("face");
  const [history, setHistory] = useState<EditorCommandLog>(() =>
    createEditorCommandLog(createEditorScene()),
  );
  const [selectedNodeId, setSelectedNodeId] = useState("body");
  const [selectionMode, setSelectionMode] = useState<SelectionMode>("face");
  const [selectedFace, setSelectedFace] = useState<number | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<MeshEdge | null>(null);
  const [insetRatio, setInsetRatio] = useState(0.25);
  const [extrudeDistance, setExtrudeDistance] = useState(0.25);
  const [rendererWork, setRendererWork] = useState<TopologyRendererWorkObservations | null>(null);

  const meshNodes = history.scene.nodes.filter((node) => node.mesh);
  const selectedNode = meshNodes.find((node) => node.id === selectedNodeId) ?? meshNodes[0];
  const selectedTopology = useMemo(
    () => (selectedNode ? currentEditorTopology(history, selectedNode.id) : null),
    [history, selectedNode],
  );
  topologyRef.current = selectedTopology;
  selectionModeRef.current = selectionMode;

  const latest = latestTopologyObservation(history);
  const budgetViolations = latest
    ? topologyStructuralBudgetViolations(latest.operation, latest.observations)
    : [];

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const renderer = createRenderer(canvas);
    if (!renderer) return;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(45, 1, 0.05, 100);
    camera.position.set(3.4, 2.7, 4.2);
    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.target.set(0, 0, 0);
    controls.update();

    scene.add(new THREE.HemisphereLight(0xdce8ff, 0x20283a, 2.2));
    const key = new THREE.DirectionalLight(0xffffff, 3.1);
    key.position.set(4, 6, 5);
    scene.add(key);
    const grid = viewportGrid(8, 16);
    grid.position.y = -1.1;
    scene.add(grid);

    const material = new THREE.MeshStandardMaterial({
      color: 0xaebbc9,
      roughness: 0.72,
      metalness: 0.06,
    });

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const pick = (event: MouseEvent) => {
      const runtime = runtimeRef.current;
      const topology = topologyRef.current;
      const adapter = runtime?.adapter;
      if (!runtime || !topology || !adapter) return;
      const bounds = canvas.getBoundingClientRect();
      pointer.x = ((event.clientX - bounds.left) / bounds.width) * 2 - 1;
      pointer.y = -((event.clientY - bounds.top) / bounds.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hit = raycaster.intersectObject(adapter.object, true)[0];
      const semanticFace =
        hit?.faceIndex == null ? null : adapter.semanticTriangleIndex(hit.faceIndex);
      if (!hit || semanticFace === null) {
        setSelectedFace(null);
        setSelectedEdge(null);
        return;
      }
      if (selectionModeRef.current === "face") {
        setSelectedFace(semanticFace);
        setSelectedEdge(null);
        return;
      }
      const point = adapter.object.worldToLocal(hit.point.clone());
      setSelectedEdge(nearestPersistentTriangleEdge(topology, semanticFace, localPoint(point)));
      setSelectedFace(null);
    };
    canvas.addEventListener("click", pick);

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

    let frameId = 0;
    const render = () => {
      controls.update();
      renderer.render(scene, camera);
      frameId = requestAnimationFrame(render);
      if (runtimeRef.current) runtimeRef.current.frameId = frameId;
    };
    runtimeRef.current = {
      renderer,
      scene,
      camera,
      controls,
      material,
      adapter: null,
      nodeId: null,
      highlight: null,
      resizeObserver,
      frameId,
    };
    render();

    return () => {
      canvas.removeEventListener("click", pick);
      cancelAnimationFrame(runtimeRef.current?.frameId ?? frameId);
      resizeObserver.disconnect();
      controls.dispose();
      disposeHighlight(runtimeRef.current?.highlight ?? null);
      runtimeRef.current?.adapter?.object.removeFromParent();
      runtimeRef.current?.adapter?.dispose();
      material.dispose();
      renderer.dispose();
      runtimeRef.current = null;
    };
  }, []);

  useEffect(() => {
    const runtime = runtimeRef.current;
    if (!runtime || !selectedNode || !selectedTopology) return;

    if (!runtime.adapter || runtime.nodeId !== selectedNode.id) {
      runtime.adapter?.object.removeFromParent();
      runtime.adapter?.dispose();
      const adapter = createTopologyGeometryAdapter(runtime.material, selectedTopology);
      runtime.scene.add(adapter.object);
      runtime.adapter = adapter;
      runtime.nodeId = selectedNode.id;
      setRendererWork(null);
      return;
    }

    setRendererWork(runtime.adapter.update(selectedTopology));
  }, [selectedNode, selectedTopology]);

  useEffect(() => {
    const runtime = runtimeRef.current;
    if (!runtime?.adapter || !selectedTopology) return;
    disposeHighlight(runtime.highlight);
    const highlight =
      selectedFace !== null
        ? faceHighlight(selectedTopology, selectedFace)
        : selectedEdge
          ? edgeHighlight(selectedTopology, selectedEdge)
          : null;
    if (highlight) runtime.adapter.object.add(highlight);
    runtime.highlight = highlight;
  }, [selectedTopology, selectedFace, selectedEdge]);

  const clearSelection = () => {
    setSelectedFace(null);
    setSelectedEdge(null);
  };

  const applySplit = () => {
    if (!selectedEdge || !selectedNode) return;
    setHistory((log) =>
      commitMeshTopology(log, selectedNode.id, { kind: "split-edge", edge: selectedEdge }),
    );
    clearSelection();
  };

  const applyInset = () => {
    if (selectedFace === null || !selectedNode) return;
    setHistory((log) =>
      commitMeshTopology(log, selectedNode.id, {
        kind: "inset-face",
        triangleIndex: selectedFace,
        ratio: insetRatio,
      }),
    );
    clearSelection();
  };

  const applyExtrude = () => {
    if (selectedFace === null || !selectedNode) return;
    setHistory((log) =>
      commitMeshTopology(log, selectedNode.id, {
        kind: "extrude-face",
        triangleIndex: selectedFace,
        distance: extrudeDistance,
      }),
    );
    clearSelection();
  };

  const runUndo = () => {
    setHistory((log) => undoEditorCommand(log));
    clearSelection();
  };

  const runRedo = () => {
    setHistory((log) => redoEditorCommand(log));
    clearSelection();
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
    const key = event.key.toLowerCase();
    const undo = key === "z" && !event.shiftKey;
    const redo = (key === "z" && event.shiftKey) || key === "y";
    if (!undo && !redo) return;
    event.preventDefault();
    event.stopPropagation();
    if (undo) runUndo();
    else runRedo();
  };

  return (
    <div
      className="grid"
      tabIndex={-1}
      onPointerDown={(event) => event.currentTarget.focus({ preventScroll: true })}
      onKeyDown={handleKeyDown}
    >
      <Lab
        id="topology-editor-heading"
        title="Cut into the mesh"
        description="Pick a face or an edge, then split, inset or extrude it. This is a copy of the meshes; the scene above keeps its shape."
        viewport={
          <>
            <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
              <Choice
                label="Topology selection mode"
                hideLabel
                value={selectionMode}
                options={[
                  { value: "face", label: "Face select" },
                  { value: "edge", label: "Edge select" },
                ]}
                onChange={(mode) => {
                  setSelectionMode(mode);
                  clearSelection();
                }}
              />
              <div className="flex gap-1.5">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={runUndo}
                  disabled={!canUndoEditorCommand(history)}
                >
                  Undo
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={runRedo}
                  disabled={!canRedoEditorCommand(history)}
                >
                  Redo
                </Button>
              </div>
            </div>
            <Viewport
              hint={
                selectionMode === "face"
                  ? "Click a triangle to select it. Drag to turn the view."
                  : "Click near an edge to select it. Drag to turn the view."
              }
            >
              <canvas
                ref={canvasRef}
                className={viewportClass}
                tabIndex={0}
                aria-label="Topology editor viewport. Orbit the mesh and click a face or edge to select it."
              />
            </Viewport>
          </>
        }
        controls={
          <>
            <Pick
              label="Topology mesh"
              value={selectedNode?.id ?? ""}
              onChange={(event) => {
                setSelectedNodeId(event.target.value);
                clearSelection();
              }}
            >
              {meshNodes.map((node) => (
                <option key={node.id} value={node.id}>
                  {node.name}
                </option>
              ))}
            </Pick>
            <p role="status" className="text-sm font-medium">
              {selectedFace !== null
                ? `Face ${selectedFace} selected`
                : selectedEdge
                  ? `Edge ${selectedEdge[0]} to ${selectedEdge[1]} selected`
                  : `No ${selectionMode} selected`}
            </p>
            {selectionMode === "edge" ? (
              <Button onClick={applySplit} disabled={!selectedEdge}>
                Split selected edge
              </Button>
            ) : (
              <>
                <PrecisionRange
                  label="Inset ratio"
                  value={insetRatio}
                  min={0.05}
                  max={0.9}
                  step={0.05}
                  onChange={setInsetRatio}
                />
                <Button variant="outline" onClick={applyInset} disabled={selectedFace === null}>
                  Inset selected face
                </Button>
                <PrecisionRange
                  label="Extrude distance"
                  value={extrudeDistance}
                  min={0.001}
                  max={10}
                  step={0.05}
                  onChange={setExtrudeDistance}
                />
                <Button variant="outline" onClick={applyExtrude} disabled={selectedFace === null}>
                  Extrude selected face
                </Button>
              </>
            )}
            {latest ? (
              <Facts
                title="Work done by the last edit"
                facts={[
                  { label: "Operation", value: latest.operation.kind },
                  { label: "Vertices created", value: latest.observations.createdVertexCount },
                  { label: "Triangles affected", value: latest.observations.affectedTriangleCount },
                  { label: "Triangles written", value: latest.observations.indexValuesWritten / 3 },
                  {
                    label: "Unchanged indices copied",
                    value: latest.observations.indexValuesCopied,
                  },
                  {
                    label: "Adjacency visits",
                    value: latest.observations.topologyIndexTriangleVisits,
                  },
                  {
                    label: "Full adjacency builds",
                    value: latest.observations.topologyIndexBuildCount,
                  },
                  {
                    label: "Structural budget",
                    value:
                      budgetViolations.length === 0 ? "within bound" : budgetViolations.join(", "),
                  },
                ]}
              />
            ) : (
              <p className="text-sm text-muted-foreground">No edit yet</p>
            )}
            {rendererWork ? (
              <Facts
                title="Uploaded to the GPU"
                facts={[
                  { label: "Position values", value: rendererWork.positionValuesUploaded },
                  { label: "Normal values", value: rendererWork.normalValuesUploaded },
                  { label: "Index values", value: rendererWork.indexValuesUploaded },
                  { label: "Upload ranges", value: rendererWork.uploadRangeCount },
                  { label: "Full preparations", value: rendererWork.fullPreparationCount },
                  { label: "Buffer replacements", value: rendererWork.bufferReplacementCount },
                ]}
              />
            ) : null}
          </>
        }
      />
    </div>
  );
}
