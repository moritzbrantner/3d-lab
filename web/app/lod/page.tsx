import type { Metadata } from "next";
import { ScreenSpaceLodLab } from "@/components/screen-space-lod-lab";
import { LabPage } from "@/components/lab";

export const metadata: Metadata = {
  title: "Level of detail",
  description: "Compare simplified meshes and see where screen-space error switches between them.",
};

export default function Page() {
  return (
    <LabPage
      title="Spend triangles where you can see them"
      description="Rust picks the coarsest mesh whose error stays below the pixel budget."
    >
      <ScreenSpaceLodLab />
    </LabPage>
  );
}
