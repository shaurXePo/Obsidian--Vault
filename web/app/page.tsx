import Link from "next/link";
import { aiProvider } from "@/lib/ai";
import { getBrain } from "@/lib/brain";
import { missingHref, noteHref, tagHref } from "@/lib/links";

const ago = (mtime: number) => {
  const days = Math.floor((Date.now() / 1000 - mtime) / 86400);
  return days <= 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`;
};

export default async function Dashboard() {
  const brain = await getBrain();
  const title = (p: string) => brain.title(p);
  const { counts, hubs, unwritten, orphans, clusters } = brain.overview;
  const today = brain.timeline[0];
  const ask = aiProvider();
  return (
    <div className="view">
      <div className="view-header">
        <h1 className="view-title">ResearchMind</h1>
        <span className="muted">Snapshot from {new Date(brain.generated).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}</span>
      </div>

      <div className="stats">
        <div><b>{counts.notes}</b> notes</div>
        <div><b>{counts.links}</b> links</div>
        <div><b>{counts.tags}</b> tags</div>
        <div><b>{unwritten.length}</b> notes to write</div>
        <div><b>{clusters}</b> {clusters === 1 ? "cluster" : "clusters"}</div>
        <Link href="/papers"><b>{brain.papers.length}</b> {brain.papers.length === 1 ? "paper" : "papers"}</Link>
      </div>

      {ask ? (
        <form action="/ask" className="ask-bar">
          <input name="q" placeholder={`Ask ${ask.label} about your notes…`} autoComplete="off" />
          <button>Ask</button>
        </form>
      ) : (
        <form action="/search" className="ask-bar">
          <input name="q" placeholder="Search your notes…" autoComplete="off" />
          <button>Search</button>
        </form>
      )}

      <div className="cards">
        <section className="card">
          <h2>Recently edited</h2>
          <ul>
            {brain.recent(8).map((n) => (
              <li key={n.path}>
                <Link href={noteHref(n.path)} className="internal-link">{n.title}</Link>
                <span className="muted"> · {ago(n.mtime)}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="card">
          <h2>Hubs</h2>
          <ul>
            {hubs.slice(0, 8).map(([path, degree]) => (
              <li key={path}>
                <Link href={noteHref(path)} className="internal-link">{title(path)}</Link>
                <span className="muted"> · {degree} links</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="card">
          <h2>Worth writing</h2>
          {unwritten.length ? (
            <ul>
              {unwritten.slice(0, 10).map(([target, refs]) => (
                <li key={target}>
                  <Link href={missingHref(target)} className="internal-link is-unresolved">{target}</Link>
                  <span className="muted"> · linked {refs}×</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">Every link points to a note.</p>
          )}
          {!!orphans.length && (
            <p className="muted small">
              Unlinked: {orphans.map((p, i) => (
                <span key={p}>{i > 0 && ", "}<Link href={noteHref(p)}>{title(p)}</Link></span>
              ))}
            </p>
          )}
        </section>

        <section className="card">
          <h2>{today ? `Log · ${today.date}` : "Log"}</h2>
          {today?.log.length ? (
            <ul className="log">
              {today.log.map((e, i) => (
                <li key={i}><span className="time">{e.time ?? "—"}</span> {e.text}</li>
              ))}
            </ul>
          ) : (
            <p className="muted">
              Nothing logged. Add lines with <code>researchmind log …</code> or ask Claude Code to log for you.
            </p>
          )}
          <Link href="/timeline" className="small">Open timeline →</Link>
        </section>

        <section className="card wide">
          <h2>Tags</h2>
          <div className="tag-cloud">
            {brain.tags.map(([tag, count]) => (
              <Link key={tag} href={tagHref(tag)} className="tag">#{tag} <span className="muted">{count}</span></Link>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
