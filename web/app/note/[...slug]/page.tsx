import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Markdown } from "@/components/Markdown";
import { aiProvider } from "@/lib/ai";
import { getBrain } from "@/lib/brain";
import { RemovePaper } from "@/components/RemovePaper";
import { headingId, missingHref, noteHref, plainHeading, slugToPath, tagHref } from "@/lib/links";

export async function generateMetadata(props: PageProps<"/note/[...slug]">): Promise<Metadata> {
  const { slug } = await props.params;
  return { title: (await getBrain()).getNote(slugToPath(slug))?.title ?? "Not found" };
}

function show(value: unknown): string {
  if (Array.isArray(value)) return value.map(show).join(", ");
  if (value && typeof value === "object") return JSON.stringify(value);
  return String(value ?? "");
}

export default async function NotePage(props: PageProps<"/note/[...slug]">) {
  const { slug } = await props.params;
  const brain = await getBrain();
  const note = brain.getNote(slugToPath(slug));
  if (!note) notFound();
  const title = (p: string) => brain.title(p);
  const paperId = typeof note.frontmatter.paper_id === "string" ? note.frontmatter.paper_id : null;

  const crumbs = note.folder ? note.folder.split("/") : [];
  const properties = Object.entries(note.frontmatter).filter(([k]) => k !== "tags" && k !== "aliases" && k !== "paper_id");
  const outgoing = [...new Map(note.links.map((l) => [l.resolved ?? `?${l.target.toLowerCase()}`, l])).values()];
  const obsidian = `obsidian://open?vault=vault&file=${encodeURIComponent(note.path.replace(/\.md$/i, ""))}`;

  return (
    <div className="note-layout">
      <article className="view note">
        <div className="note-topbar">
          <div className="breadcrumbs">
            {crumbs.map((c, i) => (
              <span key={i}>{c} / </span>
            ))}
            <b>{note.title}</b>
          </div>
          <div className="note-actions">
            <Link href={`/graph?focus=${encodeURIComponent(note.path)}`}>Graph</Link>
            {aiProvider() && (
              <Link href={`/ask?q=${encodeURIComponent(`Explain [[${note.title}]] and how it connects to the rest of my notes`)}`}>Ask</Link>
            )}
            {paperId ? <RemovePaper id={paperId} title={note.title} /> : <a href={obsidian}>Open in Obsidian</a>}
          </div>
        </div>

        {(note.tags.length > 0 || note.aliases.length > 0 || properties.length > 0) && (
          <dl className="properties">
            {note.aliases.length > 0 && (<><dt>aliases</dt><dd>{note.aliases.join(", ")}</dd></>)}
            {note.tags.length > 0 && (
              <>
                <dt>tags</dt>
                <dd>{note.tags.map((t) => <Link key={t} href={tagHref(t)} className="tag">#{t}</Link>)}</dd>
              </>
            )}
            {properties.map(([k, v]) => (
              <span key={k} className="prop"><dt>{k}</dt><dd>{show(v)}</dd></span>
            ))}
          </dl>
        )}

        <Markdown>{note.body}</Markdown>
      </article>

      <aside className="right-pane">
        {note.headings.length > 1 && (
          <section>
            <h3>Outline</h3>
            <ul className="outline">
              {note.headings.map((h, i) => (
                <li key={i}><a href={`#${headingId(plainHeading(h))}`}>{plainHeading(h)}</a></li>
              ))}
            </ul>
          </section>
        )}
        <section>
          <h3>Backlinks <span className="count">{note.backlinks.length}</span></h3>
          {note.backlinks.length ? (
            <ul>
              {note.backlinks.map((p) => (
                <li key={p}><Link href={noteHref(p)} className="internal-link">{title(p)}</Link></li>
              ))}
            </ul>
          ) : (
            <p className="muted small">No notes link here yet.</p>
          )}
        </section>
        <section>
          <h3>Related</h3>
          {note.related.length ? (
            <ul className="related">
              {note.related.map((r) => (
                <li key={r.path}>
                  <Link href={noteHref(r.path)} className="internal-link">{title(r.path)}</Link>
                  <div className="muted small">{r.reasons.join(" · ")}</div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted small">Nothing connected yet.</p>
          )}
        </section>
        <section>
          <h3>Outgoing links <span className="count">{outgoing.length}</span></h3>
          <ul>
            {outgoing.map((l) =>
              l.resolved ? (
                <li key={l.resolved}><Link href={noteHref(l.resolved)} className="internal-link">{title(l.resolved)}</Link></li>
              ) : (
                <li key={l.target}><Link href={missingHref(l.target)} className="internal-link is-unresolved">{l.target}</Link></li>
              ),
            )}
          </ul>
        </section>
      </aside>
    </div>
  );
}
