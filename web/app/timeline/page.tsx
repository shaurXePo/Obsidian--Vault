import Link from "next/link";
import { getBrain } from "@/lib/brain";
import { noteHref } from "@/lib/links";

export const metadata = { title: "Timeline" };

export default async function TimelinePage() {
  const brain = await getBrain();
  const title = (p: string) => brain.title(p);
  return (
    <div className="view">
      <h1 className="view-title">Timeline</h1>
      <p className="muted">What you logged and edited, day by day.</p>
      <ol className="timeline">
        {brain.timeline.map((day) => (
          <li key={day.date} className="day">
            <div className="day-head">
              <h2>{new Date(day.date + "T00:00:00").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" })}</h2>
              {day.daily && <Link href={noteHref(day.daily)} className="small">daily note →</Link>}
            </div>
            {!!day.log.length && (
              <ul className="log">
                {day.log.map((e, i) => (
                  <li key={i}><span className="time">{e.time ?? "—"}</span> {e.text}</li>
                ))}
              </ul>
            )}
            {!!day.edited.length && (
              <div className="edited">
                <span className="muted small">Edited </span>
                {day.edited.map((p, i) => (
                  <span key={p}>{i > 0 && <span className="muted">, </span>}<Link href={noteHref(p)} className="internal-link">{title(p)}</Link></span>
                ))}
              </div>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}
