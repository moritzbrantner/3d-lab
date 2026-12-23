/**
 * The counted workloads of the Benchmarks page and of `scripts/performance.ts`. Every count is exact and
 * the same on every machine. No clock is read here.
 */
import * as THREE from "three";

import { subdividedPlane } from "./mesh";
import {
  findPolicy,
  findViewport,
  replayDecisions,
  screenSpaceLodEvidence as lod,
} from "./screen-space-lod";
import { performMeshTopologyOperation, type MeshTopologyOperation } from "./scene-editor-topology";
import {
  createPersistentMeshTopology,
  materializePersistentMeshTopology,
  performPersistentMeshTopologyOperation,
  persistentTriangleAt,
  type PersistentMeshTopology,
} from "./scene-editor-topology-persistent";
import { createTopologyGeometryAdapter } from "./topology-renderer-adapter";

export type Counts = Record<string, number>;
export type CountedWorkload = {
  id: string;
  /** What grows from size to size. */
  dimension: string;
  sizes: readonly number[];
  seed: number;
  /** `timed` wraps the work behind one counter. Without it nothing is timed. */
  run(size: number, timed?: Timed): Counts;
};
export type Timed = <T>(counter: string, work: () => T) => T;
const untimed: Timed = (_, work) => work();

/** Mulberry32, integers only. */
export function seededIntegers(seed: number): (below: number) => number {
  let state = seed;
  return (below) => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed);
    return ((mixed ^ (mixed >>> 14)) >>> 0) % below;
  };
}

/** An edit of a random triangle. */
export function randomEdit(
  topology: PersistentMeshTopology,
  integer: (below: number) => number,
): MeshTopologyOperation {
  const triangleIndex = integer(topology.triangleCount);
  switch (integer(3)) {
    case 0: {
      const corner = integer(3);
      const triangle = persistentTriangleAt(topology, triangleIndex);
      return { kind: "split-edge", edge: [triangle[corner]!, triangle[(corner + 1) % 3]!] };
    }
    case 1:
      return { kind: "inset-face", triangleIndex, ratio: 0.25 };
    default:
      return { kind: "extrude-face", triangleIndex, distance: 0.125 };
  }
}

const edits = 40;

/**
 * The same forty edits on plain arrays and on shared chunks, and what the graphics card receives when
 * the buffers are rebuilt or only their changed ranges are sent.
 */
function editMesh(size: number, timed = untimed): Counts {
  const integer = seededIntegers(7);
  let mesh = subdividedPlane(Math.sqrt(size / 2));
  let topology = createPersistentMeshTopology(mesh);
  const material = new THREE.MeshBasicMaterial();
  const adapter = createTopologyGeometryAdapter(material, topology);
  const counts = {
    "triangles-changed": 0,
    "array-values-copied": 0,
    "chunk-values-copied": 0,
    "rebuilt-values-uploaded": 0,
    "changed-values-uploaded": 0,
  };
  for (let edit = 0; edit < edits; edit += 1) {
    const operation = randomEdit(topology, integer);
    const array = timed("array-values-copied", () => performMeshTopologyOperation(mesh, operation));
    const chunk = timed("chunk-values-copied", () =>
      performPersistentMeshTopologyOperation(topology, operation),
    );
    mesh = array.mesh;
    topology = chunk.topology;
    const uploaded = timed("changed-values-uploaded", () => adapter.update(topology));
    counts["triangles-changed"] += chunk.observations.affectedTriangleCount;
    for (const [name, { observations }] of [
      ["array-values-copied", array],
      ["chunk-values-copied", chunk],
    ] as const) {
      counts[name] += observations.indexValuesCopied + observations.vertexReferencesCopied;
    }
    // Three numbers for the position and three for the normal of every vertex.
    counts["rebuilt-values-uploaded"] += mesh.vertices.length * 6 + mesh.indices.length;
    counts["changed-values-uploaded"] +=
      uploaded.positionValuesUploaded +
      uploaded.normalValuesUploaded +
      uploaded.indexValuesUploaded;
  }
  adapter.dispose();
  material.dispose();
  const shared = materializePersistentMeshTopology(topology).mesh;
  if (JSON.stringify(shared) !== JSON.stringify(mesh)) {
    throw new Error("The chunked mesh differs from the array mesh");
  }
  return counts;
}

const objects = 200;
const frames = 120;

/** Two hundred spheres move towards and away from the camera. Rust decided every switch. */
function drawCrowd(farthest: number, timed = untimed): Counts {
  const integer = seededIntegers(11);
  const viewport = findViewport(lod, 540);
  const steady = findPolicy(viewport, 2, 25);
  const eager = findPolicy(viewport, 2, 0);
  const last = Math.round((farthest - lod.distances.min) / lod.distances.step);
  const counts = {
    "spheres-drawn": objects * frames,
    "full-triangles": 0,
    "chosen-triangles": 0,
    "level-switches": 0,
    "switches-without-margin": 0,
  };
  for (let object = 0; object < objects; object += 1) {
    const start = integer(last * 2);
    const speed = 1 + integer(3);
    const path = Array.from({ length: frames }, (_, frame) => {
      // Back and forth between the camera and the farthest distance, with a small shake.
      const along = (start + frame * speed) % (last * 2);
      return Math.min(last, Math.max(0, last - Math.abs(last - along) + integer(5) - 2));
    });
    for (const [policy, switches] of [
      [steady, "level-switches"],
      [eager, "switches-without-margin"],
    ] as const) {
      const decisions = timed(switches, () => replayDecisions(lod, policy, 0, path));
      for (const [frame, { level }] of decisions.entries()) {
        if (frame > 0 && level !== decisions[frame - 1]!.level) counts[switches] += 1;
        if (policy === eager) continue;
        counts["full-triangles"] += lod.levels[0]!.triangleCount;
        counts["chosen-triangles"] += lod.levels[level]!.triangleCount;
      }
    }
  }
  return counts;
}

export const countedWorkloads = {
  edits: {
    id: "mesh-edits",
    dimension: "triangles",
    sizes: [288, 1_152, 4_608, 18_432],
    seed: 7,
    run: editMesh,
  },
  crowd: {
    id: "level-of-detail-crowd",
    dimension: "distance",
    sizes: [5, 10, 20, 40],
    seed: 11,
    run: drawCrowd,
  },
} satisfies Record<string, CountedWorkload>;
