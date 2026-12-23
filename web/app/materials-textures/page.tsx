import type { Metadata } from "next";
import { MaterialTextureLab } from "@/components/material-texture-lab";
import { LabPage } from "@/components/lab";

export const metadata: Metadata = {
  title: "Materials and textures",
  description: "Change PBR material factors, textures, UV repeat and wrapping on a fixed mesh.",
};

export default function Page() {
  return (
    <LabPage
      title="One mesh, many surfaces"
      description="Change color, metal, roughness and texture while the geometry stays the same."
    >
      <MaterialTextureLab />
    </LabPage>
  );
}
