import type { Metadata } from "next";
import { BrowserWebGpuLab } from "@/components/browser-webgpu-lab";
import { RendererApiMapping, RendererComparisonLab } from "@/components/renderer-comparison-lab";
import { LabPage } from "@/components/lab";

export const metadata: Metadata = {
  title: "Renderers",
  description: "Compare Three.js, native wgpu and raw browser WebGPU on one indexed draw.",
};

export default function Page() {
  return (
    <LabPage
      title="The same draw at three levels"
      description="Three.js, native wgpu and raw WebGPU need the same data and expose different steps."
    >
      <RendererComparisonLab />
      <BrowserWebGpuLab />
      <RendererApiMapping />
    </LabPage>
  );
}
