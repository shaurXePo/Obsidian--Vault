import Link from "next/link";
import { EngineCard } from "@/components/EngineCard";
import { HomeAsk } from "@/components/HomeAsk";
import { getBrain } from "@/lib/brain";
import { missingHref, noteHref, tagHref } from "@/lib/links";
import { paperPath } from "@/lib/paperNotes";

export default async function Dashboard() {
  const brain = await getBrain();
  const { counts, hubs, unwritten } = brain.overview;
  const title = (p: string) => brain.title(p);
  const papers = brain.papers;
  const empty = !brain.notes.length;
  const concepts = brain.notesTagged("concept").length;
  const pathOf = (p: (typeof papers)[number]) => brain.resolver.resolve(paperPath(p).replace(/\.md$/, "")) ?? paperPath(p);
  return (
    <div className="home">
      <section className="hero">
        <div className="hero-copy">
          <p className="kicker">
            <b />
            ResearchMind · knowledge graph + AI
          </p>
          <h1>Every paper you read, wired into one mind.</h1>
          <p className="lede">
            Upload a research paper and AI maps it into linked notes for its sections and key ideas, then joins them to everything you already
            know. Explore the graph, or ask it anything.
          </p>
          <div className="cta">
            <Link href="/papers" className="btn btn-primary">
              Upload a paper
            </Link>
            <Link href={empty ? "/connect" : "/graph"} className="btn">
              {empty ? "Connect your AI" : "Open the graph"}
            </Link>
          </div>
        </div>
        <div className="stage" id="brain-stage" aria-label="3D view of your knowledge graph">
          <div className="legend-row">
            <span><i style={{ background: "#fbbf77" }} />papers</span>
            <span><i style={{ background: "#c4b5fd" }} />sections</span>
            <span><i style={{ background: "#5eead4" }} />ideas</span>
          </div>
          <span className="stage-hint">drag to rotate</span>
        </div>
      </section>

      <HomeAsk empty={empty} />

      <section className="kpis">
        <div className="kpi"><b>{papers.length}</b><span>papers</span><em>mapped into the vault</em></div>
        <div className="kpi"><b>{concepts}</b><span>concepts</span><em>shared across papers</em></div>
        <div className="kpi"><b>{counts.notes}</b><span>notes</span><em>{counts.tags} tags</em></div>
        <div className="kpi"><b>{counts.links}</b><span>links</span><em>{unwritten.length} to write</em></div>
      </section>

      <section className="grid">
        <div className="card wide">
          <h2>Recent papers <span className="count">{papers.length}</span></h2>
          {papers.length ? (
            <ul className="plain-list">
              {papers.slice(0, 5).map((p) => (
                <li key={p.id}>
                  <Link href={noteHref(pathOf(p))} className="internal-link">{p.title}</Link>
                  <div className="snippet">{p.tldr}</div>
                  <div className="muted small">
                    {[p.authors.slice(0, 2).join(", ") + (p.authors.length > 2 ? " et al." : ""), p.year, `${p.concepts.length} key ideas`].filter(Boolean).join(" · ")}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty">No papers yet. <Link href="/papers" className="internal-link">Upload your first →</Link></p>
          )}
        </div>
        <EngineCard />
        <div className="card">
          <h2>Most connected</h2>
          {hubs.length ? (
            <ul>{hubs.slice(0, 7).map(([p, d]) => <li key={p}><Link href={noteHref(p)} className="internal-link">{title(p)}</Link><span className="muted"> · {d}</span></li>)}</ul>
          ) : (
            <p className="empty">Your most linked ideas will show here.</p>
          )}
        </div>
        <div className="card">
          <h2>Worth writing</h2>
          {unwritten.length ? (
            <ul>{unwritten.slice(0, 7).map(([t, r]) => <li key={t}><Link href={missingHref(t)} className="internal-link is-unresolved">{t}</Link><span className="muted"> · {r}×</span></li>)}</ul>
          ) : (
            <p className="empty">Cited papers you haven’t added will show here.</p>
          )}
        </div>
        <div className="card">
          <h2>How it works</h2>
          <ol className="steps">
            <li><span><b>Upload</b> a PDF, .txt or .md</span></li>
            <li><span><b>Map</b>: AI splits it into sections and ideas</span></li>
            <li><span><b>Link</b>: shared ideas join your papers</span></li>
            <li><span><b>Ask</b>: answers cite your notes</span></li>
          </ol>
        </div>
        {brain.tags.length > 0 && (
          <div className="card full">
            <h2>Tags</h2>
            <div className="tag-cloud">
              {brain.tags.map(([t, c]) => <Link key={t} href={tagHref(t)} className="tag">#{t} <span className="muted">{c}</span></Link>)}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
