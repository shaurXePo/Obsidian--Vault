"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { noteHref } from "@/lib/links";
import { useNotes } from "./NotesContext";

interface Item {
  key: string;
  label: string;
  hint: string;
  href: string;
}

/** Fuzzy-ish: every query character appears in order; earlier and tighter matches score higher. */
function score(text: string, query: string): number {
  const t = text.toLowerCase();
  const direct = t.indexOf(query);
  if (direct >= 0) return 1000 - direct;
  let at = 0, gaps = 0;
  for (const ch of query) {
    const i = t.indexOf(ch, at);
    if (i < 0) return -1;
    gaps += i - at;
    at = i + 1;
  }
  return 500 - gaps;
}

export function Palette({ onClose }: { onClose: () => void }) {
  const { notes, ask } = useNotes();
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    input.current?.focus();
  }, []);

  const items = useMemo<Item[]>(() => {
    const q = query.trim().toLowerCase();
    const matched = notes
      .map((n) => ({ n, s: q ? Math.max(score(n.title, q), ...n.aliases.map((a) => score(a, q) - 1)) : 0 }))
      .filter((x) => x.s >= 0)
      .sort((a, b) => b.s - a.s || b.n.mtime - a.n.mtime)
      .slice(0, 12)
      .map(({ n }) => ({ key: n.path, label: n.title, hint: n.folder, href: noteHref(n.path) }));
    if (!q) return matched;
    const enc = encodeURIComponent(query.trim());
    const actions = [{ key: "search", label: `Search full text for “${query.trim()}”`, hint: "Search", href: `/search?q=${enc}` }];
    if (ask) actions.push({ key: "ask", label: `Ask ${ask}: “${query.trim()}”`, hint: "Ask", href: `/ask?q=${enc}` });
    return [...matched, ...actions];
  }, [notes, query, ask]);

  useEffect(() => {
    setSelected(0);
  }, [query]);

  const go = (item?: Item) => {
    if (!item) return;
    router.push(item.href);
    onClose();
  };

  return (
    <div className="palette-backdrop" onMouseDown={onClose}>
      <div className="palette" onMouseDown={(e) => e.stopPropagation()}>
        <input
          ref={input}
          value={query}
          placeholder={ask ? "Find a note, or search and ask…" : "Find a note, or search…"}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") onClose();
            else if (e.key === "ArrowDown") {
              e.preventDefault();
              setSelected((s) => Math.min(s + 1, items.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setSelected((s) => Math.max(s - 1, 0));
            } else if (e.key === "Enter") go(items[selected]);
          }}
        />
        <div className="palette-items">
          {items.map((item, i) => (
            <button
              key={item.key}
              className={`palette-item ${i === selected ? "selected" : ""}`}
              onMouseEnter={() => setSelected(i)}
              onClick={() => go(item)}
            >
              <span>{item.label}</span>
              <span className="hint">{item.hint}</span>
            </button>
          ))}
          {!items.length && <div className="palette-empty">No notes match.</div>}
        </div>
        <div className="palette-footer">
          <span><kbd>↑↓</kbd> navigate</span>
          <span><kbd>↵</kbd> open</span>
          <span><kbd>esc</kbd> close</span>
        </div>
      </div>
    </div>
  );
}
