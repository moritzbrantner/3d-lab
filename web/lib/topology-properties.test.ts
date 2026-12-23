import { expect, test } from "bun:test";
import * as fc from "fast-check";
import * as THREE from "three";

import { subdividedPlane, triangleNormal, validateMesh, type IndexedMesh } from "./mesh";
import {
  commitMeshTopology,
  createEditorCommandLog,
  currentEditorMesh,
  currentEditorTopology,
  redoEditorCommand,
  undoEditorCommand,
} from "./scene-editor-history";
import { performMeshTopologyOperation, type MeshTopologyOperation } from "./scene-editor-topology";
import { persistentTriangleAt } from "./scene-editor-topology-persistent";
import { createTopologyGeometryAdapter } from "./topology-renderer-adapter";
import { randomEdit, seededIntegers } from "./workloads";

const seeded = { seed: 0x3d, numRuns: 60 };

const identity = { translation: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] } as const;

/** Edits, undo and redo in any order. An edit is picked by a number, so it fits the mesh it meets. */
const steps = fc.array(
  fc.oneof(
    { weight: 4, arbitrary: fc.record({ kind: fc.constant("edit"), pick: fc.nat() }) },
    { weight: 2, arbitrary: fc.record({ kind: fc.constant("undo"), pick: fc.constant(0) }) },
    { weight: 1, arbitrary: fc.record({ kind: fc.constant("redo"), pick: fc.constant(0) }) },
  ),
  { minLength: 1, maxLength: 60, size: "max" },
);

/** Every directed edge at most once, and the open ones, which are the outline of the surface. */
function outline(mesh: IndexedMesh): string[] {
  const edges = new Set<string>();
  for (let index = 0; index < mesh.indices.length; index += 3) {
    const corners = mesh.indices.slice(index, index + 3);
    for (const [side, from] of corners.entries()) {
      const edge = `${from} ${corners[(side + 1) % 3]}`;
      expect(edges.has(edge)).toBe(false);
      edges.add(edge);
    }
  }
  return [...edges].filter((edge) => !edges.has(edge.split(" ").reverse().join(" ")));
}

/**
 * The buffers as a graphics card holds them. Like three.js, it takes a new buffer whole and a known
 * one only in its changed ranges.
 */
function graphicsCard(object: THREE.Object3D) {
  const { geometry } = object as THREE.Mesh;
  const held = new Map<THREE.BufferAttribute, ArrayLike<number>>();
  const receive = (attribute: THREE.BufferAttribute) => {
    const known = held.get(attribute) as Float32Array | undefined;
    if (!known) held.set(attribute, attribute.array.slice());
    else if (attribute.version > 0)
      for (const { start, count } of attribute.updateRanges)
        known.set(attribute.array.subarray(start, start + count), start);
    attribute.clearUpdateRanges();
    return held.get(attribute)!;
  };
  const three = (values: ArrayLike<number>, at: number) =>
    [0, 1, 2].map((i) => values[at * 3 + i]!);
  return (triangle: (face: number) => number | null) => {
    const index = receive(geometry.getIndex()!);
    const position = receive(geometry.getAttribute("position") as THREE.BufferAttribute);
    const normal = receive(geometry.getAttribute("normal") as THREE.BufferAttribute);
    const triangles = new Map<number, number[]>();
    for (let face = 0; face < geometry.drawRange.count / 3; face += 1) {
      const at = triangle(face);
      // An empty slot must not draw what it held before.
      if (at === null) expect(three(index, face)).toEqual([0, 0, 0]);
      else triangles.set(at, three(index, face));
    }
    return {
      indices: Array.from({ length: triangles.size }, (_, at) => triangles.get(at)).flat(),
      positionAt: (vertex: number) => three(position, vertex),
      normalAt: (vertex: number) => three(normal, vertex),
    };
  };
}

test("edits, undo and redo on chunks give the same mesh as plain copies", () => {
  fc.assert(
    fc.property(fc.integer({ min: 2, max: 14 }), steps, (side, steps) => {
      const first = subdividedPlane(side);
      let log = createEditorCommandLog({
        nodes: [{ id: "mesh", name: "Mesh", parent: null, transform: identity, mesh: first }],
      });
      const material = new THREE.MeshBasicMaterial();
      const adapter = createTopologyGeometryAdapter(material, currentEditorTopology(log, "mesh")!);
      const draw = graphicsCard(adapter.object);
      let picture = draw(adapter.semanticTriangleIndex);
      // The slow way: keep a whole mesh for every step of the history.
      const history = [first];
      let at = 0;
      for (const { kind, pick } of steps) {
        if (kind === "edit") {
          const operation = randomEdit(currentEditorTopology(log, "mesh")!, seededIntegers(pick));
          log = commitMeshTopology(log, "mesh", operation);
          history.splice(
            at + 1,
            history.length,
            performMeshTopologyOperation(history[at]!, operation).mesh,
          );
          at += 1;
        } else if (kind === "undo") {
          log = undoEditorCommand(log);
          at = Math.max(0, at - 1);
        } else {
          log = redoEditorCommand(log);
          at = Math.min(history.length - 1, at + 1);
        }
        const topology = currentEditorTopology(log, "mesh")!;
        adapter.update(topology);
        const mesh = currentEditorMesh(log, "mesh");
        validateMesh(mesh);
        expect(mesh.indices).toEqual(history[at]!.indices);
        expect(mesh.vertices).toEqual(history[at]!.vertices);
        expect(mesh.attributes?.uvs).toEqual(history[at]!.attributes?.uvs);

        const last = topology.triangleCount - 1;
        expect([...persistentTriangleAt(topology, last)]).toEqual(
          mesh.indices.slice(-3) as number[],
        );
        picture = draw(adapter.semanticTriangleIndex);
        expect(picture.indices).toEqual(mesh.indices as number[]);
        for (const vertex of new Set(mesh.indices.slice(-30)))
          expect(picture.positionAt(vertex)).toEqual(mesh.vertices[vertex]!.map(Math.fround));
      }
      const mesh = currentEditorMesh(log, "mesh");
      const whole = new THREE.BufferGeometry();
      whole.setAttribute("position", new THREE.Float32BufferAttribute(mesh.vertices.flat(), 3));
      whole.setIndex([...mesh.indices]);
      whole.computeVertexNormals();
      const expected = whole.getAttribute("normal");
      for (let vertex = 0; vertex < mesh.vertices.length; vertex += 1) {
        const [x, y, z] = picture.normalAt(vertex);
        const off = Math.hypot(
          x! - expected.getX(vertex),
          y! - expected.getY(vertex),
          z! - expected.getZ(vertex),
        );
        expect(off).toBeLessThan(1e-5);
      }
      whole.dispose();
      adapter.dispose();
    }),
    seeded,
  );
});

test("an edit keeps the surface closed along its outline", () => {
  const edits = fc.array(fc.nat(), { minLength: 1, maxLength: 25, size: "max" });
  fc.assert(
    fc.property(fc.integer({ min: 1, max: 6 }), edits, (side, picks) => {
      let log = createEditorCommandLog({
        nodes: [
          {
            id: "mesh",
            name: "Mesh",
            parent: null,
            transform: identity,
            mesh: subdividedPlane(side),
          },
        ],
      });
      const whole = outline(currentEditorMesh(log, "mesh")).length;
      let split = 0;
      for (const pick of picks) {
        const before = currentEditorMesh(log, "mesh");
        const operation: MeshTopologyOperation = randomEdit(
          currentEditorTopology(log, "mesh")!,
          seededIntegers(pick),
        );
        // Splitting an edge of the outline makes two edges of it.
        if (operation.kind === "split-edge") {
          const [a, b] = operation.edge;
          const open = outline(before);
          if (open.includes(`${a} ${b}`) || open.includes(`${b} ${a}`)) split += 1;
        }
        log = commitMeshTopology(log, "mesh", operation);
        const after = currentEditorMesh(log, "mesh");
        expect(outline(after)).toHaveLength(whole + split);
        if (operation.kind === "extrude-face") {
          // The moved face keeps its direction.
          const normal = triangleNormal(before, operation.triangleIndex)!;
          const moved = normal.map((value) => value * operation.distance);
          const corners = before.indices.slice(operation.triangleIndex * 3).slice(0, 3);
          for (const [index, corner] of corners.entries()) {
            const created = after.vertices[before.vertices.length + index]!;
            for (const axis of [0, 1, 2])
              expect(created[axis]).toBeCloseTo(before.vertices[corner]![axis]! + moved[axis]!, 9);
          }
        }
      }
    }),
    seeded,
  );
});
