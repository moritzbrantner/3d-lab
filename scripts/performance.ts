/**
 * Compares the counted work with the committed results.
 *
 * check            compare with .performance/results.json, exit 1 on any difference
 * update           rewrite the committed results after an intended change
 * evidence DIR     write one Performance Evidence document per result row
 *
 * None of the counts is a time.
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

import contract from "../.performance/contract.json";
import { countedWorkloads, type CountedWorkload } from "../web/lib/workloads";

const root = resolve(import.meta.dir, "..");
const resultsPath = join(root, ".performance/results.json");
const sources = [
  "web/lib/workloads.ts",
  "web/lib/mesh.ts",
  "fixtures/lod/screen-space-lod.json",
].map((path) => readFileSync(join(root, path)));

type Metric = {
  name: string;
  role?: string;
  budget?: { max: number };
  growth?: { bound: string }[];
};

function count(workload: CountedWorkload) {
  return {
    id: workload.id,
    samples: workload.sizes.map((size) => ({
      dimensions: { [workload.dimension]: size },
      metrics: workload.run(size),
    })),
  };
}
type Operation = ReturnType<typeof count>;

/** Limits of the contract that a sample breaks. */
function violations(operations: Operation[]): string[] {
  const found: string[] = [];
  const known = contract.operations.map(({ id }) => id).join();
  if (known !== operations.map(({ id }) => id).join()) found.push(`the contract lists ${known}`);
  for (const [index, { id, samples }] of operations.entries()) {
    const metrics: Metric[] = contract.operations[index]?.metrics ?? [];
    for (const { name, budget, growth } of metrics) {
      const values = samples.map((sample) => sample.metrics[name]);
      const highest = Math.max(...values.map((value) => value ?? Number.NaN));
      if (Number.isNaN(highest)) found.push(`${id} does not count ${name}`);
      if (budget && highest > budget.max) found.push(`${id} ${name}: ${highest} > ${budget.max}`);
      // A constant count may wander with the seed, but must not follow the size, which grows 64 times.
      if (growth?.some(({ bound }) => bound === "constant") && highest > 2 * values[0]!)
        found.push(`${id} ${name} grows with the size: ${values.join(", ")}`);
    }
    const declared = metrics.map(({ name }) => name).join();
    const counted = Object.keys(samples[0]!.metrics).join();
    if (declared !== counted) found.push(`${id} counts ${counted}, the contract lists ${declared}`);
  }
  return found;
}

const sha256 = (...parts: (string | Buffer)[]) => {
  const hash = createHash("sha256");
  for (const part of parts) hash.update(part);
  return `sha256:${hash.digest("hex")}`;
};
const git = (...command: string[]) =>
  Bun.spawnSync(["git", ...command], { cwd: root }).stdout.toString().trim();

function writeEvidence(operations: Operation[], directory: string) {
  mkdirSync(directory, { recursive: true });
  const source = {
    repository: "https://github.com/moritzbrantner/3d-lab",
    revision: git("rev-parse", "HEAD"),
    dirty: git("status", "--porcelain", "--untracked-files=no") !== "",
  };
  const environment = {
    fingerprint: sha256(`${process.platform} ${process.arch} bun ${Bun.version}`),
    collector: { name: "3d-lab-performance", version: "1.0.0" },
  };
  for (const [index, { id, samples }] of operations.entries()) {
    const metrics: Metric[] = contract.operations[index]!.metrics;
    const { seed } = Object.values(countedWorkloads)[index]!;
    for (const sample of samples) {
      const scenario = `${id}/${Object.values(sample.dimensions)[0]}`;
      const measured = (useful: boolean) =>
        metrics
          .filter(({ role }) => (role === "useful") === useful)
          .map(({ name }) => ({
            name: `three_d.${name.replaceAll("-", "_")}`,
            value: sample.metrics[name],
            unit: "count",
            measurement_type: "counter",
          }));
      const document = {
        schema_version: "1.0.0",
        scenario: {
          id: `three-d-lab/${scenario}`,
          workload: { id: scenario, hash: sha256(scenario, ...sources), seed },
        },
        source,
        environment,
        measurements: { useful_work: measured(true), induced_work: measured(false), outcomes: [] },
      };
      writeFileSync(
        join(directory, `${scenario.replace("/", "-")}.json`),
        `${JSON.stringify(document, null, 2)}\n`,
      );
    }
  }
}

const [mode, directory, ...rest] = process.argv.slice(2);
if (
  rest.length > 0 ||
  !["check", "update", "evidence"].includes(mode ?? "") ||
  (mode === "evidence") !== !!directory
) {
  console.error("usage: bun scripts/performance.ts check | update | evidence DIR");
  process.exit(2);
}
const operations = Object.values(countedWorkloads).map(count);
const problems = violations(operations);
const output = `${JSON.stringify(operations, null, 2)}\n`;
if (mode === "update") writeFileSync(resultsPath, output);
if (mode === "evidence") writeEvidence(operations, directory!);
if (mode === "check") {
  const committed = readFileSync(resultsPath, "utf8").split("\n");
  for (const [line, text] of output.split("\n").entries())
    if (text !== committed[line])
      problems.push(`line ${line + 1}: committed ${committed[line]?.trim()}, now ${text.trim()}`);
  if (output.split("\n").length !== committed.length) problems.push("the number of rows changed");
}
if (problems.length > 0) {
  console.error(problems.join("\n"));
  console.error(
    "Work changed. If intended, run `bun scripts/performance.ts update` and explain it in the pull request.",
  );
  process.exit(1);
}
