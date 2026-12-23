// Candidate-only functional browser acceptance: `bun run test:browser [output-root]`.
// Builds the imported-character WASM once, fetches the rolling humanoid inputs once, then runs every
// Chromium acceptance in sequence. A new acceptance is a new entry in `steps`, not a workflow edit.
import { resolve } from "node:path";

const root = resolve(process.argv[2] ?? "target/browser-acceptance");
const out = (name: string) => resolve(root, name);

const steps: [label: string, command: string[]][] = [
  ["build imported-character WASM", ["bun", "run", "build:imported-character-wasm"]],
  ["renderer presentation smoke", ["bun", "scripts/renderer-presentation-smoke.mjs", out("renderer-presentation-smoke")]],
  ["imported character", ["bun", "scripts/imported-character-browser-acceptance.ts", out("imported-character-browser-acceptance")]],
  ["inspection character", ["bun", "scripts/inspection-character-browser-acceptance.ts", out("inspection-character-browser-acceptance")]],
  ["bundle character", ["bun", "scripts/bundle-character-browser-acceptance.ts", out("bundle-character-browser-acceptance")]],
  ["rigid character", ["bun", "scripts/rigid-character-browser-acceptance.ts", out("rigid-character-browser-acceptance")]],
  ["fetch rolling humanoid inputs", ["bun", "scripts/fetch-humanoid-acceptance.ts", out("humanoid-rolling")]],
  ["compressed humanoid bundle", ["bun", "scripts/compressed-bundle-browser-acceptance.ts", out("humanoid-rolling"), out("compressed-bundle-acceptance")]],
];

for (const [label, command] of steps) {
  console.log(`\n=== browser acceptance: ${label}`);
  const { exitCode } = Bun.spawnSync(command, { stdio: ["inherit", "inherit", "inherit"] });
  if (exitCode !== 0) {
    console.error(`browser acceptance failed at "${label}" (exit ${exitCode})`);
    process.exit(exitCode ?? 1);
  }
}
console.log(`\nbrowser acceptance passed; outputs in ${root}`);
