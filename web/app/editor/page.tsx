import type { Metadata } from "next";
import { SceneEditorLab } from "@/components/scene-editor-lab";
import { SceneTopologyLab } from "@/components/scene-topology-lab";
import { LabPage } from "@/components/lab";

export const metadata: Metadata = {
  title: "Scene editor",
  description: "Edit a scene graph, its transforms, vertices and faces in the browser.",
};

export default function Page() {
  return (
    <LabPage
      title="Edit a scene down to its vertices"
      description="Move nodes and vertices, cut into faces, and undo any step."
    >
      <SceneEditorLab />
      <SceneTopologyLab />
    </LabPage>
  );
}
