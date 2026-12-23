import committed from "../../.performance/results.json";
import { countedWorkloads, type CountedWorkload, type Counts } from "./workloads";

export type Row = { size: number; counts: Counts };
export type Column = { counter: string; label: string; stroke?: string };
export type CostView = {
  id: string;
  label: string;
  description: string;
  workload: CountedWorkload;
  /** What grows from row to row. */
  size: string;
  unit: string;
  /** Spreads counts that differ by orders of magnitude. */
  log?: boolean;
  /** A stroke puts the column into the chart. */
  columns: Column[];
  /** The committed counts that CI reproduces exactly. */
  rows: Row[];
};

function rows({ id, dimension }: CountedWorkload): Row[] {
  const { samples } = committed.find((operation) => operation.id === id)!;
  return samples.map((sample) => ({
    size: (sample.dimensions as Counts)[dimension],
    counts: sample.metrics as unknown as Counts,
  }));
}

const copies: Omit<CostView, "id" | "label" | "description" | "columns" | "unit"> = {
  workload: countedWorkloads.edits,
  size: "Triangles in the mesh",
  log: true,
  rows: rows(countedWorkloads.edits),
};

export const costViews: CostView[] = [
  {
    ...copies,
    id: "edits",
    label: "Editing a mesh",
    description:
      "Forty edits split edges, inset faces and extrude faces. Plain arrays copy the whole mesh each time. The editor shares chunks of 128 triangles between versions and copies only the ones an edit touches, so undo stays cheap on large meshes.",
    unit: "Numbers copied",
    columns: [
      { counter: "triangles-changed", label: "Triangles changed" },
      { counter: "array-values-copied", label: "Plain arrays", stroke: "var(--chart-4)" },
      { counter: "chunk-values-copied", label: "Shared chunks", stroke: "var(--chart-2)" },
    ],
  },
  {
    ...copies,
    id: "uploads",
    label: "Sending it to the GPU",
    description:
      "The same forty edits have to reach the graphics card. Building new buffers sends every vertex and index again. The renderer sends only the changed ranges, and a whole buffer when it has to grow, as in all but the largest mesh.",
    unit: "Numbers sent",
    columns: [
      { counter: "triangles-changed", label: "Triangles changed" },
      { counter: "rebuilt-values-uploaded", label: "New buffers", stroke: "var(--chart-4)" },
      { counter: "changed-values-uploaded", label: "Changed ranges", stroke: "var(--chart-2)" },
    ],
  },
  {
    id: "crowd",
    label: "Level of detail",
    description:
      "Two hundred spheres move towards and away from the camera for 120 frames. Rust picks the coarsest mesh that is at most two pixels wrong. A margin of 25 percent keeps a sphere from flickering between two levels.",
    workload: countedWorkloads.crowd,
    size: "Farthest distance",
    unit: "Triangles drawn",
    columns: [
      { counter: "full-triangles", label: "Full detail", stroke: "var(--chart-4)" },
      { counter: "chosen-triangles", label: "Chosen detail", stroke: "var(--chart-2)" },
      { counter: "level-switches", label: "Level changes" },
      { counter: "switches-without-margin", label: "Without the margin" },
    ],
    rows: rows(countedWorkloads.crowd),
  },
];

export type Live = { milliseconds: Counts; matches: boolean };

/** Runs a workload in this browser, size by size, and compares every count with the committed one. */
export async function runHere({ workload, rows }: CostView, onRow: (row: Live) => void) {
  for (const { size, counts } of rows) {
    // Lets the page show the previous row before the next one blocks it.
    await new Promise((resolve) => setTimeout(resolve, 20));
    const milliseconds: Counts = {};
    const counted = workload.run(size, (counter, work) => {
      const start = performance.now();
      const result = work();
      milliseconds[counter] = (milliseconds[counter] ?? 0) + performance.now() - start;
      return result;
    });
    const names = new Set([...Object.keys(counts), ...Object.keys(counted)]);
    onRow({ milliseconds, matches: [...names].every((name) => counted[name] === counts[name]) });
  }
}
/** Browser and system, as a caption for measured times. */
export function browserName(agent: string): string {
  const [, name, version] = /(Firefox|Edg|OPR|Chrome|Version)\/(\d+)/.exec(
    agent.replace(/Chrome(?=.*(Edg|OPR)\/)/, ""),
  ) ?? [null, "an unknown browser", ""];
  const names: Record<string, string> = { Edg: "Edge", OPR: "Opera", Version: "Safari" };
  const system = /Android|iPhone|iPad|Windows|Mac OS|Linux/.exec(agent)?.[0] ?? "an unknown system";
  return `${names[name!] ?? name} ${version} on ${system}`.replace("  ", " ");
}
