import type { Metadata } from "next";
import { PlaybackTimingLab } from "@/components/playback-timing-lab";
import { LabPage } from "@/components/lab";

export const metadata: Metadata = {
  title: "Playback timing",
  description: "Compare elapsed-time playback and cross-fades with a fixed step per frame.",
};

export default function Page() {
  return (
    <LabPage
      title="Advance clips by time, not by frames"
      description="The same clip at steady and uneven frame rates, next to a clock that counts frames."
    >
      <PlaybackTimingLab />
    </LabPage>
  );
}
