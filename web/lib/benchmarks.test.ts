import { expect, test } from "bun:test";

import contract from "../../.performance/contract.json";
import { browserName, benchmarks, runHere, type Live } from "./benchmarks";

test("the pages show every counter of the contract", () => {
  for (const { id, metrics } of contract.operations) {
    const shown = benchmarks.filter(({ workload }) => workload.id === id);
    const counters = new Set(shown.flatMap(({ columns }) => columns.map(({ counter }) => counter)));
    const declared = metrics.map(({ name }) => name).filter((name) => name !== "spheres-drawn");
    expect([...counters].sort()).toEqual(declared.sort());
    for (const { rows } of shown)
      for (const { counts } of rows)
        for (const counter of counters) expect(counts[counter]).toBeNumber();
  }
});

test("a run here is compared with the committed counts", async () => {
  const [view] = benchmarks;
  const small = { ...view, rows: view.rows.slice(0, 1) };
  const live: Live[] = [];
  await runHere(small, (row) => live.push(row));
  const [{ size, counts }] = small.rows;
  const wrong = { size, counts: { ...counts, "chunk-values-copied": 1 } };
  await runHere({ ...small, rows: [wrong] }, (row) => live.push(row));
  expect(live.map(({ matches }) => matches)).toEqual([true, false]);
  expect(Object.keys(live[0].milliseconds)).toContain("chunk-values-copied");
});

test("measured times name the browser", () => {
  const chrome = "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36";
  expect(browserName(`Mozilla/5.0 (X11; Linux x86_64) ${chrome}`)).toBe("Chrome 150 on Linux");
  expect(browserName(`Mozilla/5.0 (Windows NT 10.0) ${chrome} Edg/150.0.0.0`)).toBe(
    "Edge 150 on Windows",
  );
  expect(browserName("something else")).toBe("an unknown browser on an unknown system");
});
