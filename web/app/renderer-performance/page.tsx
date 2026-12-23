import type { Metadata } from "next";
import { RendererPerformanceCanary } from "@/components/renderer-performance-canary";

// The evidence workflows also build this page inside the base revision. Keep it free of site components.

export const metadata: Metadata = {
  title: "Renderer benchmark",
  description: "A fixed workload that counts object and resource reuse in the shared renderer.",
};

export default function Page() {
  return (
    <main className="grid grid-cols-1 gap-6">
      <header className="grid gap-1">
        <h1 className="text-3xl font-semibold tracking-tight">
          How much work the renderer repeats
        </h1>
        <p className="text-muted-foreground">
          A fixed scene that counts created, reused and evicted objects, geometries and materials.
        </p>
      </header>
      <RendererPerformanceCanary />
    </main>
  );
}
