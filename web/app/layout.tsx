import type { Metadata } from "next";
import type { ReactNode } from "react";
import { showcaseThemeScript } from "@moritzbrantner/ui/server";
import { SiteFrame } from "@/components/site-frame";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "3D Lab", template: "%s | 3D Lab" },
  description:
    "Interactive lessons on vertices, triangles, transforms, cameras, lighting and animation.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: showcaseThemeScript }} />
      </head>
      <body>
        <SiteFrame>{children}</SiteFrame>
      </body>
    </html>
  );
}
