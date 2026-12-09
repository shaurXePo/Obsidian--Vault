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
  // The most connected notes light up on the background brain.
  const kindOf = (tags: string[]) => (tags.includes("paper") ? "paper" : tags.includes("paper-section") ? "section" : "concept") as "paper" | "section" | "concept";
  const top = brain.graph.nodes.filter((n) => n.kind === "note").sort((a, b) => b.degree - a.degree).slice(0, 18);
  const ids = new Set(top.map((n) => n.id));
  const brainNodes = top.map((n) => ({ id: n.id, label: n.label.replace(/^\d+\.\s*/, ""), kind: kindOf(brain.getNote(n.id)?.tags ?? []), w: Math.sqrt(n.degree) }));
  const brainEdges = brain.graph.edges.filter((e) => e.kind === "link" && ids.has(e.source) && ids.has(e.target)).map((e) => [e.source, e.target] as [string, string]);
  return (
    <html lang="en">
      <body>
        <Shell notes={brain.refs()} tags={brain.tags} ask={ai?.label ?? null} models={ai?.models ?? []} brainNodes={brainNodes} brainEdges={brainEdges}>
          {children}
        </Shell>
      </body>
    </html>
  );
}
