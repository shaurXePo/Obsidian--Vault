import Link from "next/link";
import { aiProvider } from "@/lib/ai";
import { getBrain } from "@/lib/brain";
import { noteHref, safeDecode } from "@/lib/links";

export async function generateMetadata(props: PageProps<"/missing/[target]">) {
  const { target } = await props.params;
  return { title: safeDecode(target) };
}

export default async function MissingPage(props: PageProps<"/missing/[target]">) {
  const { target: raw } = await props.params;
  const target = safeDecode(raw);
  const brain = await getBrain();
  const key = target.toLowerCase();
  const linkedFrom = brain.notes.filter((n) => n.links.some((l) => !l.resolved && l.target.toLowerCase() === key));
  const ask = aiProvider();
  const create = `obsidian://new?vault=vault&file=${encodeURIComponent("Inbox/" + target)}`;
  return (
    <div className="view">
      <h1 className="view-title is-unresolved">{target}</h1>
      <p className="muted">This note doesn’t exist yet. {linkedFrom.length ? `${linkedFrom.length} ${linkedFrom.length === 1 ? "note links" : "notes link"} to it.` : ""}</p>
      <div className="note-actions">
        <a href={create}>Create in Obsidian</a>
        {ask && (
          <Link href={`/ask?q=${encodeURIComponent(`I link to [[${target}]] but haven't written it. Draft an outline for it from what my notes already say.`)}`}>
            Draft it with {ask.label}
          </Link>
        )}
      </div>
      <ul className="result-list">
        {linkedFrom.map((n) => (
          <li key={n.path}>
            <Link href={noteHref(n.path)} className="internal-link">{n.title}</Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
