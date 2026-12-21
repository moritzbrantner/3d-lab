// Publishes the built renderer package as an installable Git distribution commit on
// the `dist/three-d-renderer` branch.
//
// `main` no longer tracks the generated imported-character WASM bridge, so a consumer
// installing `github:moritzbrantner/3d-lab#<main commit>` would get a package without
// it. Each distribution commit instead holds the package files (`package.json` plus
// its `files` entries) with the bridge freshly built from the same source commit.
//
// The branch only fast-forwards: every new commit has the previous tip as its parent,
// and an unchanged package keeps its previous commit, so pinned commits stay reachable.
//
// Usage: bun scripts/publish-renderer-dist.ts [--push] [--remote origin] [--skip-build]
import {spawnSync} from "node:child_process"
import {cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from "node:fs"
import {tmpdir} from "node:os"
import {join, resolve} from "node:path"
import {fileURLToPath, pathToFileURL} from "node:url"

export const REPOSITORY = "moritzbrantner/3d-lab"
export const WASM_BRIDGE = "packages/renderer/imported-character-wasm/character_bg.wasm"

type Manifest = {
  name: string
  version: string
  files?: string[]
  scripts?: Record<string, string>
  devDependencies?: Record<string, string>
  [key: string]: unknown
}

export function distBranch(packageName: string) {
  return `dist/${packageName.replace(/^@[^/]+\//u, "")}`
}

// Consumers install the published package; repository scripts and dev tooling do not
// exist in the distribution tree, so they are dropped from its manifest.
export function distManifest(manifest: Manifest): Manifest {
  const {scripts: _scripts, devDependencies: _devDependencies, ...published} = structuredClone(manifest)
  return published
}

function main(argv: string[]) {
  const push = argv.includes("--push")
  const remoteIndex = argv.indexOf("--remote")
  const remote = remoteIndex === -1 ? "origin" : argv[remoteIndex + 1]
  if (!remote) throw new Error("--remote requires a value.")
  const root = fileURLToPath(new URL("../", import.meta.url))
  if (!argv.includes("--skip-build")) run("bun", ["run", "build:imported-character-wasm"], root)
  if (!existsSync(resolve(root, WASM_BRIDGE))) throw new Error(`Missing ${WASM_BRIDGE}; build it first.`)

  const manifest: Manifest = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"))
  const gitDir = git(root, ["rev-parse", "--absolute-git-dir"])
  const sourceCommit = git(root, ["rev-parse", "HEAD"])
  const scratch = mkdtempSync(join(tmpdir(), "three-d-renderer-dist-"))
  try {
    const tree = resolve(scratch, "package")
    mkdirSync(tree)
    for (const entry of manifest.files ?? []) {
      cpSync(resolve(root, entry), resolve(tree, entry), {recursive: true})
    }
    writeFileSync(resolve(tree, "package.json"), `${JSON.stringify(distManifest(manifest), null, 2)}\n`)
    for (const extra of ["README.md"]) cpSync(resolve(root, extra), resolve(tree, extra))

    const branch = distBranch(manifest.name)
    const parent = fetchBranchTip(root, remote, branch)
    const env = {GIT_DIR: gitDir, GIT_INDEX_FILE: resolve(scratch, "index"), GIT_WORK_TREE: tree}
    git(tree, ["add", "--all", "--force", "."], env)
    const treeId = git(tree, ["write-tree"], env)

    let commit = parent
    const changed = !parent || git(root, ["rev-parse", `${parent}^{tree}`]) !== treeId
    if (changed) {
      const message = [
        `Publish ${manifest.name} ${manifest.version} from ${sourceCommit}`,
        "",
        `Source: https://github.com/${REPOSITORY}/commit/${sourceCommit}`,
      ].join("\n")
      commit = git(root, ["commit-tree", treeId, ...(parent ? ["-p", parent] : []), "-m", message], {
        GIT_AUTHOR_NAME: "github-actions[bot]",
        GIT_AUTHOR_EMAIL: "41898282+github-actions[bot]@users.noreply.github.com",
        GIT_COMMITTER_NAME: "github-actions[bot]",
        GIT_COMMITTER_EMAIL: "41898282+github-actions[bot]@users.noreply.github.com",
      })
      if (push) git(root, ["push", remote, `${commit}:refs/heads/${branch}`])
    }
    if (!commit) throw new Error(`No distribution commit for ${manifest.name}`)
    const state = changed ? (push ? "published" : "prepared") : "unchanged"
    console.log(`${state.padEnd(10)} ${manifest.name} -> github:${REPOSITORY}#${commit} (${branch})`)
  } finally {
    rmSync(scratch, {recursive: true, force: true})
  }
}

function fetchBranchTip(root: string, remote: string, branch: string) {
  const listing = git(root, ["ls-remote", "--heads", remote, `refs/heads/${branch}`])
  if (!listing) return null
  const [tip] = listing.split(/\s+/u)
  if (!tip) throw new Error(`Missing remote tip for ${branch}`)
  git(root, ["fetch", "--no-tags", "--quiet", remote, `refs/heads/${branch}`])
  if (git(root, ["rev-parse", "FETCH_HEAD"]) !== tip) throw new Error(`${branch} moved while it was being fetched`)
  return tip
}

function git(cwd: string, args: string[], env: NodeJS.ProcessEnv = {}) {
  return run("git", args, cwd, env).trim()
}

function run(command: string, args: string[], cwd: string, env: NodeJS.ProcessEnv = {}) {
  const result = spawnSync(command, args, {cwd, encoding: "utf8", env: {...process.env, ...env}, stdio: ["ignore", "pipe", "inherit"]})
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`${command} ${args.join(" ")} failed`)
  return result.stdout
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2))
}
