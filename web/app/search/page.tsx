import Link from "next/link";
import { aiProvider } from "@/lib/ai";
import { getBrain } from "@/lib/brain";
import { noteHref } from "@/lib/links";

export const metadata = { title: "Search" };

export default async function SearchPage(props: PageProps<"/search">) {
  const { q } = await props.searchParams;
  const query = (typeof q === "string" ? q : "").trim();
  const hits = query ? (await getBrain()).search(query, 30) : [];
  const ask = aiProvider();
  return (
    <div className="view">
      <h1 className="view-title">Search</h1>
      <form className="ask-bar" action="/search">
        <input name="q" defaultValue={query} placeholder="Search every note…" autoFocus autoComplete="off" />
        <button>Search</button>
      </form>
      {query && (
        <p className="muted">
          {hits.length} {hits.length === 1 ? "result" : "results"}
          {ask && (
            <>
              {" · "}
              <Link href={`/ask?q=${encodeURIComponent(query)}`}>Ask {ask.label} instead →</Link>
            </>
          )}
        </p>
      )}
      <ul className="result-list">
        {hits.map((h) => (
          <li key={h.path}>
            <Link href={noteHref(h.path)} className="internal-link">{h.title}</Link>
            <div className="snippet">{h.snippet}</div>
            <div className="muted small">{h.path}</div>
          </li>
        ))}
      </ul>
    </div>
  );
}
