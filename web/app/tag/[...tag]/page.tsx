import Link from "next/link";
import { notFound } from "next/navigation";
import { getBrain } from "@/lib/brain";
import { noteHref, safeDecode, tagHref } from "@/lib/links";

export async function generateMetadata(props: PageProps<"/tag/[...tag]">) {
  const { tag } = await props.params;
  return { title: "#" + tag.map(safeDecode).join("/") };
}

export default async function TagPage(props: PageProps<"/tag/[...tag]">) {
  const { tag: parts } = await props.params;
  const tag = parts.map(safeDecode).join("/").toLowerCase();
  const brain = await getBrain();
  const notes = brain.notesTagged(tag);
  if (!notes.length) notFound();
  const nested = brain.tags.filter(([t]) => t.startsWith(tag + "/"));
  return (
    <div className="view">
      <div className="view-header">
        <h1 className="view-title">#{tag}</h1>
        <span className="muted">{notes.length} {notes.length === 1 ? "note" : "notes"}</span>
      </div>
      {!!nested.length && (
        <div className="tag-cloud">
          {nested.map(([t, c]) => (
            <Link key={t} href={tagHref(t)} className="tag">#{t} <span className="muted">{c}</span></Link>
          ))}
        </div>
      )}
      <ul className="result-list">
        {notes.map((n) => (
          <li key={n.path}>
            <Link href={noteHref(n.path)} className="internal-link">{n.title}</Link>
            <div className="muted small">{n.folder || "/"} · {n.tags.map((t) => "#" + t).join(" ")}</div>
          </li>
        ))}
      </ul>
    </div>
  );
}
