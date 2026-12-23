import type { Metadata } from "next";
import { ThreeLab } from "@/components/three-lab";
import { LabPage } from "@/components/lab";

export const metadata: Metadata = {
  title: "Lessons",
  description:
    "Interactive lessons on vertices, triangles, transforms, cameras, lighting and animation.",
};

export default function Page() {
  return (
    <LabPage
      title="What a 3D renderer works with"
      description="Twenty small scenes, from one point in space to an animated model."
    >
      <ThreeLab />
    </LabPage>
  );
}
