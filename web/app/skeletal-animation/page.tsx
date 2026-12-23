import type { Metadata } from "next";
import { CharacterRigLab } from "@/components/character-rig-lab";
import { ImportedSkinLab } from "@/components/imported-skin-lab";
import { LayeredIkLab } from "@/components/layered-ik-lab";
import { SkeletalAnimationLab } from "@/components/skeletal-animation-lab";
import { LabPage } from "@/components/lab";

export const metadata: Metadata = {
  title: "Skeletal animation",
  description:
    "Play and inspect skinned characters, layered inverse kinematics and linear blend skinning.",
};

export default function Page() {
  return (
    <LabPage
      title="From joints to a moving body"
      description="Play a character, pull its hands and feet, then follow the math on three joints."
    >
      <CharacterRigLab />
      <LayeredIkLab />
      <SkeletalAnimationLab />
      <ImportedSkinLab />
    </LabPage>
  );
}
