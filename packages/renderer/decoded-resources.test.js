import { expect, test } from "bun:test";
import * as THREE from "three";
import { disposePendingDecode } from "./decoded-resources.js";

test("a failed decode drains pending siblings and releases shared resources once", async () => {
  let closed = 0;
  const color = new THREE.Texture({ close() { closed++; } });
  const data = color.clone();
  const material = new THREE.MeshStandardMaterial({ map: color, aoMap: data, metalnessMap: data });
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
  const counts = [color, data, material, mesh.geometry].map(resource => {
    let count = 0;
    resource.addEventListener("dispose", () => { count++; });
    return () => count;
  });
  const cache = new Map([
    ["mesh:0", Promise.resolve(mesh)],
    ["material:0", Promise.resolve(material)],
    ["texture:0", Promise.resolve(color)],
    ["texture:1", Promise.reject(new Error("invalid image"))],
  ]);
  await disposePendingDecode({
    json: { meshes: [{}], materials: [{}], textures: [{}, {}, {}] },
    cache,
    primitiveCache: { triangle: { promise: Promise.resolve(mesh.geometry) } },
  });
  expect(counts.map(read => read())).toEqual([1, 1, 1, 1]);
  expect(closed).toBe(1);
});
