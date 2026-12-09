import Link from "next/link";
import { PaperUpload } from "@/components/PaperUpload";
import { aiProvider } from "@/lib/ai";
import { getBrain } from "@/lib/brain";
import { noteHref } from "@/lib/links";
import { paperPath } from "@/lib/paperNotes";
import { storeKind } from "@/lib/papers";

export const metadata = { title: "Papers" };

export default async function PapersPage() {
  const brain = await getBrain();
  const ai = aiProvider();
  const models = ai && ai.id !== "gemini" ? ai.models : [];
  const store = storeKind();
  const concepts = brain.notesTagged("concept").length;
  return (
    <div className="view">
      <div className="view-header">
        <h1 className="view-title">Papers</h1>
        <span className="muted">
          {brain.papers.length} {brain.papers.length === 1 ? "paper" : "papers"} · {concepts} concept notes
        </span>
      </div>
      <p className="muted">
        Drop in a research paper. The AI reads it and maps it into your vault: a note for the paper, one per section, and one per key
        idea, linked to each other and to notes you already have. Then explore it in the graph or ask questions about it.
      </p>

      {store === "none" ? (
        <p className="notice">
          Uploads need somewhere to be saved. In Vercel → <b>Storage</b>, add <b>Upstash for Redis</b> (free) to this project, then redeploy.
        </p>
      ) : (
        <PaperUpload models={models} />
      )}

      {brain.papers.length > 0 && (
        <ul className="result-list">
          {brain.papers.map((p) => {
            const path = brain.resolver.resolve(paperPath(p).replace(/\.md$/, "")) ?? paperPath(p);
            const note = brain.getNote(path);
            return (
              <li key={p.id}>
                <Link href={noteHref(path)} className="internal-link">
                  {p.title}
                </Link>
                <div className="snippet">{p.tldr}</div>
                <div className="muted small">
                  {[p.authors.slice(0, 3).join(", ") + (p.authors.length > 3 ? " et al." : ""), p.year, `${p.concepts.length} key ideas`, `mapped by ${p.model}`]
                    .filter(Boolean)
                    .join(" · ")}
                  {note && (
                    <>
                      {" · "}
                      <Link href={`/graph?focus=${encodeURIComponent(path)}`}>graph</Link>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
