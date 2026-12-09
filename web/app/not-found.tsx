import Link from "next/link";

export default function NotFound() {
  return (
    <div className="view">
      <h1 className="view-title">Not found</h1>
      <p className="muted">
        That page isn’t in this snapshot. If you just wrote the note, run <code>npm run sync</code> and redeploy.
      </p>
      <Link href="/">Back home</Link>
    </div>
  );
}
