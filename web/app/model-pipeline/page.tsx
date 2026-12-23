import type { Metadata } from "next";
import { ModelPipelineLab } from "@/components/model-pipeline-lab";
import { LabPage } from "@/components/lab";

export const metadata: Metadata = {
  title: "Model files",
  description:
    "Follow scene, node, mesh, accessor, buffer and material references through a small glTF file.",
};

export default function Page() {
  return (
    <LabPage
      title="What is inside a glTF file"
      description="Follow the references from the scene down to the bytes of one triangle."
    >
      <ModelPipelineLab />
    </LabPage>
  );
}
