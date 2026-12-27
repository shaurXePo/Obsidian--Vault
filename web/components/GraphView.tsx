"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { missingHref, noteHref, tagHref } from "@/lib/links";
import type { GraphEdge, GraphNode } from "@/lib/types";
import type { GraphHandle, Role } from "./GraphCanvas";

const GraphCanvas = dynamic(() => import("./GraphCanvas"), { ssr: false });

// Kept here too so the legend renders before the canvas code loads.
const LEGEND: [Role, string, string][] = [
  ["paper", "#f2a65a", "paper"],
  ["section", "#6fa8ff", "section"],
  ["note", "#a68af9", "concept / note"],
  ["ghost", "#6b6b6b", "unwritten"],
  ["tag", "#5fb3a1", "tag"],
];

export function GraphView({ nodes, edges, focus }: { nodes: GraphNode[]; edges: GraphEdge[]; focus?: string }) {
  const router = useRouter();
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<GraphHandle>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [showTags, setShowTags] = useState(false);
  const [showGhosts, setShowGhosts] = useState(false);
  const [showSections, setShowSections] = useState(true);
  const [hover, setHover] = useState<string | null>(null);
  const [query, setQuery] = useState("");

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const shown = useMemo(() => {
    const kept = nodes.filter((n) => {
      if (n.kind === "tag") return showTags;
      if (n.kind === "ghost") return showGhosts;
      if (!showSections && /(^|\/)Sections\//i.test(n.id)) return false;
      return true;
    });
    const ids = new Set(kept.map((n) => n.id));
    return { nodes: kept, edges: edges.filter((e) => ids.has(e.source) && ids.has(e.target)) };
  }, [nodes, edges, showTags, showGhosts, showSections]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return null;
    return new Set(shown.nodes.filter((n) => n.label.toLowerCase().includes(q)).map((n) => n.id));
  }, [query, shown.nodes]);

  const open = (n: GraphNode) => {
    if (n.kind === "note") router.push(noteHref(n.id));
    else if (n.kind === "tag") router.push(tagHref(n.label.replace(/^#/, "")));
    else router.push(missingHref(n.label));
  };

  return (
    <div className="graph-page">
      <div className="graph-controls">
        <form
          className="graph-search"
          onSubmit={(e) => {
            e.preventDefault();
            const first = matches && [...matches][0];
            if (first) canvas.current?.centerOn(first);
          }}
        >
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a note…" aria-label="Find a note in the graph" />
          {matches && <span className="muted small">{matches.size} found</span>}
        </form>
        <label>
          <input type="checkbox" checked={showSections} onChange={(e) => setShowSections(e.target.checked)} /> Sections
        </label>
        <label>
          <input type="checkbox" checked={showGhosts} onChange={(e) => setShowGhosts(e.target.checked)} /> Unwritten
        </label>
        <label>
          <input type="checkbox" checked={showTags} onChange={(e) => setShowTags(e.target.checked)} /> Tags
        </label>
        <button className="btn" type="button" onClick={() => canvas.current?.fit()}>
          Fit
        </button>
        <span className="legend">
          {LEGEND.filter(([role]) => (role === "tag" ? showTags : role === "ghost" ? showGhosts : role === "section" ? showSections : true)).map(
            ([role, color, label]) => (
              <span key={role}>
                <i style={{ background: color }} /> {label}
              </span>
            ),
          )}
        </span>
        <span className="muted small graph-count">
          {shown.nodes.length} notes · {shown.edges.length} links
        </span>
      </div>
      <div className="graph-canvas" ref={box}>
        {size.width > 0 && (
          <GraphCanvas
            handle={canvas}
            nodes={shown.nodes}
            edges={shown.edges}
            width={size.width}
            height={size.height}
            lit={hover ?? focus ?? null}
            focus={focus}
            matches={matches}
            onHover={setHover}
            onOpen={open}
          />
        )}
        <p className="graph-hint muted small">Hover a note to see its links · click to open · scroll to zoom · drag to move</p>
      </div>
    </div>
  );
}
