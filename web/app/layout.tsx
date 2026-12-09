import "katex/dist/katex.min.css";
import "./globals.css";
import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Shell } from "@/components/Shell";
import { aiProvider } from "@/lib/ai";
import { getBrain } from "@/lib/brain";

export const metadata: Metadata = {
  title: { default: "ResearchMind", template: "%s · ResearchMind" },
  description: "My second brain: an Obsidian vault with a knowledge graph and AI.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: "#1e1e1e" };

export default async function RootLayout({ children }: { children: ReactNode }) {
  const brain = await getBrain();
  const ai = aiProvider();
  return (
    <html lang="en">
      <body>
        <Shell notes={brain.refs()} tags={brain.tags} ask={ai?.label ?? null} models={ai?.models ?? []}>
          {children}
        </Shell>
      </body>
    </html>
  );
}
