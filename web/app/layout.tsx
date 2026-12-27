import "katex/dist/katex.min.css";
import "./globals.css";
import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Shell } from "@/components/Shell";
import { aiProvider } from "@/lib/ai";
import { getBrain } from "@/lib/brain";
import { isPublic } from "@/lib/mode";

const DESCRIPTION = "Upload a research paper and AI maps it into a knowledge graph of linked notes: contributions, method, equations, results and key concepts. Then ask questions about it with free or your own AI models.";

export function generateMetadata(): Metadata {
  // The public demo can be found and shared; a private vault stays out of search engines.
  return {
    title: { default: "ResearchMind: research papers to knowledge graphs", template: "%s · ResearchMind" },
    description: isPublic() ? DESCRIPTION : "A private ResearchMind vault.",
    robots: isPublic() ? { index: true, follow: true } : { index: false, follow: false },
    ...(isPublic()
      ? { openGraph: { title: "ResearchMind", description: DESCRIPTION, type: "website", siteName: "ResearchMind" }, twitter: { card: "summary", title: "ResearchMind", description: DESCRIPTION } }
      : {}),
  };
}

export const viewport: Viewport = { themeColor: "#05090c" };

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
