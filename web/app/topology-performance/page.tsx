import type { Metadata } from "next";
import { TopologyRendererPerformanceCanary } from "@/components/topology-renderer-performance-canary";

// The evidence workflows also build this page inside the base revision. Keep it free of site components.

export const metadata: Metadata = {
  title: "Topology benchmark",
  description: "A fixed workload that counts what topology edits upload to the GPU.",
};

export default function Page() {
  return (
    <main className="grid grid-cols-1 gap-6">
      <header className="grid gap-1">
        <h1 className="text-3xl font-semibold tracking-tight">What a mesh edit costs to draw</h1>
        <p className="text-muted-foreground">
          Forty fixed edits that count the values uploaded to the GPU.
        </p>
      </header>
      <TopologyRendererPerformanceCanary />
    </main>
  );
}
