"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { missingHref, noteHref, tagHref } from "@/lib/links";
import type { GraphEdge, GraphNode } from "@/lib/types";

const GraphCanvas = dynamic(() => import("./GraphCanvas"), { ssr: false });
const COLORS = { note: "#a68af9", ghost: "#6b6b6b", tag: "#5fb3a1" };

export function GraphView({ nodes, edges, focus }: { nodes: GraphNode[]; edges: GraphEdge[]; focus?: string }) {
  const router = useRouter();
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [showTags, setShowTags] = useState(false);
  const [showGhosts, setShowGhosts] = useState(true);
  const [hover, setHover] = useState<string | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const shown = useMemo(() => {
    const kept = nodes.filter((n) => n.kind === "note" || (n.kind === "tag" ? showTags : showGhosts));
    const ids = new Set(kept.map((n) => n.id));
    return { nodes: kept, edges: edges.filter((e) => ids.has(e.source) && ids.has(e.target)) };
  }, [nodes, edges, showTags, showGhosts]);

  const open = (n: GraphNode) => {
    if (n.kind === "note") router.push(noteHref(n.id));
    else if (n.kind === "tag") router.push(tagHref(n.label.replace(/^#/, "")));
    else router.push(missingHref(n.label));
  };

  return (
    <div className="graph-page">
      <div className="graph-controls">
        <label>
          <input type="checkbox" checked={showTags} onChange={(e) => setShowTags(e.target.checked)} /> Tags
        </label>
        <label>
          <input type="checkbox" checked={showGhosts} onChange={(e) => setShowGhosts(e.target.checked)} /> Unwritten notes
        </label>
        <span className="legend">
          <i style={{ background: COLORS.note }} /> note <i style={{ background: COLORS.ghost }} /> unwritten{" "}
          <i style={{ background: COLORS.tag }} /> tag
        </span>
      </div>
      <div className="graph-canvas" ref={box}>
        {size.width > 0 && (
          <GraphCanvas
            nodes={shown.nodes}
            edges={shown.edges}
            width={size.width}
            height={size.height}
            lit={hover ?? focus ?? null}
            focus={focus}
            onHover={setHover}
            onOpen={open}
          />
        )}
      </div>
    </div>
  );
}
