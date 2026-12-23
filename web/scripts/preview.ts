// Serves the finished export under the same base path as GitHub Pages.
import { join, normalize } from "node:path";

// The Pages build has a base path, the local build does not. See next.config.ts.
const base = process.env.GITHUB_ACTIONS === "true" ? "/3d-lab/" : "/";
const root = join(import.meta.dir, "../out");
const server = Bun.serve({
  port: Number(process.env.PORT ?? 4180),
  async fetch(request) {
    const { pathname } = new URL(request.url);
    if (!pathname.startsWith(base)) return new Response("Not found", { status: 404 });
    const relative = normalize(decodeURIComponent(pathname.slice(base.length)));
    const file = Bun.file(
      join(root, relative.endsWith("/") || relative === "." ? `${relative}/index.html` : relative),
    );
    if (!relative.startsWith("..") && (await file.exists())) return new Response(file);
    return new Response(Bun.file(join(root, "404.html")), { status: 404 });
  },
});
console.log(`http://localhost:${server.port}${base}`);
