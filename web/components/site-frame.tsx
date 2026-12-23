"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { PageShell, ShowcaseShell, labCatalog } from "@moritzbrantner/ui/shell";

const pages = [
  { label: "Lessons", path: "/" },
  { label: "Editor", path: "/editor/" },
  { label: "Materials", path: "/materials-textures/" },
  { label: "Normal maps", path: "/normal-mapping/" },
  { label: "Model files", path: "/model-pipeline/" },
  { label: "Level of detail", path: "/lod/" },
  { label: "Skeletons", path: "/skeletal-animation/" },
  { label: "Timing", path: "/animation-timing/" },
  { label: "Renderers", path: "/renderer-comparison/" },
  { label: "Benchmarks", path: "/benchmarks/" },
];

export function SiteFrame({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return (
    <ShowcaseShell
      projects={labCatalog}
      currentId="3d-lab"
      homeHref="/"
      linkComponent={Link}
      familyLabel="Labs"
      nav={pages.map(({ label, path }) => ({ label, href: path, active: pathname === path }))}
      builtWith={[
        {
          label: "three-d-renderer",
          href: "https://github.com/moritzbrantner/3d-lab/tree/main/packages/renderer",
          description: "Draws the skinned characters and the renderer benchmark.",
        },
        {
          label: "Rust crates",
          href: "https://github.com/moritzbrantner/3d-lab/tree/main/crates",
          description: "Solve the inverse kinematics, playback timing and level of detail.",
        },
        {
          label: "ui",
          href: "https://github.com/moritzbrantner/ui",
          description: "Components, theme and this page frame.",
        },
        {
          label: "charts",
          href: "https://github.com/moritzbrantner/charts",
          description: "The charts of the benchmarks.",
        },
        {
          label: "tables",
          href: "https://github.com/moritzbrantner/tables",
          description: "The table of all counts.",
        },
      ]}
    >
      <PageShell background="none" maxWidth="wide" padding="compact">
        {children}
      </PageShell>
    </ShowcaseShell>
  );
}
