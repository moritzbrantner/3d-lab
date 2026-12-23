import type { NextConfig } from "next";
import path from "node:path";

const onGitHubPages = process.env.GITHUB_ACTIONS === "true";
const repositoryName = "3d-lab";

const nextConfig: NextConfig = {
  output: "export",
  trailingSlash: true,
  // Both are used from source, which needs no build when they are installed.
  transpilePackages: ["@moritzbrantner/charts", "@moritzbrantner/tables"],
  // The app and reusable renderer share this repository. Resolve the runtime
  // adapter directly, avoiding Bun file:.. package.json symlink redirects in
  // Turbopack. TypeScript still checks the public package's declaration export.
  turbopack: {
    root: path.join(__dirname, ".."),
    resolveAlias: {
      // One copy of three for the app and the renderer.
      three: "./node_modules/three/build/three.module.js",
      // Alias targets are relative to the Next app directory, not root above.
      "@moritzbrantner/three-d-renderer/rigid-skin": "../packages/renderer/rigid-skin.js",
      "@moritzbrantner/three-d-renderer/weighted-skin": "../packages/renderer/weighted-skin.js",
      "@moritzbrantner/three-d-renderer/inspection-character":
        "../packages/renderer/inspection-character.js",
    },
  },
  images: {
    unoptimized: true,
  },
  basePath: onGitHubPages ? `/${repositoryName}` : "",
  assetPrefix: onGitHubPages ? `/${repositoryName}/` : undefined,
};

export default nextConfig;
