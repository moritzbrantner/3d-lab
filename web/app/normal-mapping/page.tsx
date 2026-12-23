import type { Metadata } from "next";
import { NormalMappingLab } from "@/components/normal-mapping-lab";
import { LabPage } from "@/components/lab";

export const metadata: Metadata = {
  title: "Normal mapping",
  description: "See how tangents, bitangents and a normal map change lighting on a flat quad.",
};

export default function Page() {
  return (
    <LabPage
      title="Detail without geometry"
      description="A normal map changes the light on a surface that stays flat."
    >
      <NormalMappingLab />
    </LabPage>
  );
}
