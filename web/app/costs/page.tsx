import type { Metadata } from "next";
import { Costs } from "@/components/costs";
import { LabPage } from "@/components/lab";

export const metadata: Metadata = {
  title: "Costs",
  description: "How much work mesh edits and level of detail need, counted again in your browser.",
};

export default function Page() {
  return (
    <LabPage
      title="What an edit or a frame costs"
      description="Exact counts, not timings. A change to the code must reproduce them or explain the difference."
    >
      <Costs />
    </LabPage>
  );
}
