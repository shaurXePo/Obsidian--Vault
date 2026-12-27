"use client";

// Imported only through next/dynamic (ssr: false) from GraphView: the library needs `window`.
import { useEffect, useImperativeHandle, useMemo, useRef, type RefObject } from "react";
import ForceGraph2D, { type ForceGraphMethods, type LinkObject, type NodeObject } from "react-force-graph-2d";
import { forceCollide, forceX, forceY } from "d3-force-3d";
import type { GraphEdge, GraphNode } from "@/lib/types";

/** What a node is, by where its note lives: a paper, one of its sections, a concept, a tag, or an unwritten link. */
export type Role = "paper" | "section" | "note" | "ghost" | "tag";

export const ROLE_COLORS: Record<Role | "focus", string> = {
  paper: "#f2a65a",
  section: "#6fa8ff",
  note: "#a68af9",
  ghost: "#6b6b6b",
  tag: "#5fb3a1",
  focus: "#ffd76a",
};

export function roleOf(n: GraphNode): Role {
  if (n.kind !== "note") return n.kind;
  if (/(^|\/)Sections\//i.test(n.id)) return "section";
  if (/^Papers\//i.test(n.id)) return "paper";
  return "note";
}

type Node = NodeObject<GraphNode & { role: Role; short: string }>;
type Link = LinkObject<GraphNode & { role: Role; short: string }, { kind: GraphEdge["kind"] }>;

const endId = (end: Link["source"]) => (typeof end === "object" && end ? String(end.id) : String(end));
const radius = (n: GraphNode & { role?: Role }) => (n.role === "paper" ? 6 : 2.5) + Math.sqrt(n.degree) * 1.5;

/** Long section titles ("3. CV corrections and application preparation") shortened for the canvas. */
function shorten(label: string): string {
  const s = label.replace(/^\d+\.\s*/, "");
  return s.length > 30 ? `${s.slice(0, 28).trimEnd()}…` : s;
}

export interface GraphHandle {
  fit: () => void;
  centerOn: (id: string) => void;
}

interface Props {
  nodes: GraphNode[];
  edges: GraphEdge[];
  width: number;
  height: number;
  lit: string | null;
  focus?: string;
  /** Node ids matching the search box; others fade. */
  matches: Set<string> | null;
  onHover: (id: string | null) => void;
  onOpen: (node: GraphNode) => void;
  /** Filled with fit/centre controls for the toolbar (a plain prop, since next/dynamic doesn't forward refs). */
  handle: RefObject<GraphHandle | null>;
}

export default function GraphCanvas({ nodes, edges, width, height, lit, focus, matches, onHover, onOpen, handle }: Props) {
  const graph = useRef<ForceGraphMethods<Node, Link> | undefined>(undefined);
  const fitted = useRef(false);

  // The library mutates nodes and links in place, so it gets copies.
  const data = useMemo(
    () => ({
      nodes: nodes.map((n) => ({ ...n, role: roleOf(n), short: shorten(n.label) })) as Node[],
      links: edges.map((e) => ({ ...e })) as Link[],
    }),
    [nodes, edges],
  );

  const neighbours = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const e of edges) {
      for (const [a, b] of [[e.source, e.target], [e.target, e.source]]) {
        if (!map.has(a)) map.set(a, new Set());
        map.get(a)!.add(b);
      }
    }
    return map;
  }, [edges]);

  // Fit the whole graph, but don't blow a small one up to giant circles.
  const fitView = (ms: number) => {
    const g = graph.current;
    if (!g) return;
    g.zoomToFit(ms, 50);
    setTimeout(() => {
      if (g.zoom() > 1.8) g.zoom(1.8, 250);
    }, ms + 20);
  };

  const isLit = (id: string) => (matches ? matches.has(id) : !lit || id === lit || !!neighbours.get(lit)?.has(id));

  useImperativeHandle(handle, () => ({
    fit: () => fitView(500),
    centerOn: (id: string) => {
      const n = data.nodes.find((x) => x.id === id);
      if (n?.x === undefined || n.y === undefined) return;
      graph.current?.centerAt(n.x, n.y, 600);
      graph.current?.zoom(2.2, 600);
    },
  }));

  useEffect(() => {
    const g = graph.current;
    if (!g) return;
    const count = data.nodes.length;
    // Spread nodes out more as the graph grows, keep them from overlapping, and pull separate
    // clusters gently toward the middle so the whole graph fits on screen.
    g.d3Force("charge")?.strength(-Math.min(420, 120 + count * 1.2)).distanceMax(600);
    g.d3Force("link")
      ?.distance((l: Link) => {
        const a = typeof l.source === "object" ? (l.source as Node) : null;
        const b = typeof l.target === "object" ? (l.target as Node) : null;
        const hub = Math.max(a?.degree ?? 1, b?.degree ?? 1);
        return 40 + Math.min(90, Math.sqrt(hub) * 9);
      })
      .strength(0.5);
    g.d3Force("collide", forceCollide((n: Node) => radius(n) + 7).iterations(2));
    g.d3Force("x", forceX(0).strength(0.04));
    g.d3Force("y", forceY(0).strength(0.04));
    fitted.current = false;
    g.d3ReheatSimulation();
    // onEngineStop fits the view once the layout settles; this covers a tab that throttles animation frames.
    const timer = setTimeout(() => fitView(500), 2500);
    return () => clearTimeout(timer);
  }, [data]);

  useEffect(() => {
    if (fitted.current) fitView(300);
  }, [width, height]);

  // Labels are drawn after the nodes, biggest first, skipping any that would overlap one already drawn.
  const drawLabels = (ctx: CanvasRenderingContext2D, scale: number) => {
    const fontSize = 11 / scale;
    ctx.font = `${fontSize}px Inter, system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    const taken: [number, number, number, number][] = [];
    const ordered = [...data.nodes].sort((a, b) => {
      const pa = (a.id === lit || a.id === focus ? 1e6 : 0) + (a.role === "paper" ? 1e4 : 0) + a.degree;
      const pb = (b.id === lit || b.id === focus ? 1e6 : 0) + (b.role === "paper" ? 1e4 : 0) + b.degree;
      return pb - pa;
    });
    // When zoomed out, only the busiest nodes get a label; zooming in reveals the rest.
    const budget = Math.round(12 + Math.max(0, scale - 0.6) * 60);
    let drawn = 0;
    for (const n of ordered) {
      if (drawn >= budget && n.id !== lit) break;
      const id = String(n.id);
      if ((lit || matches) && !isLit(id)) continue;
      if (n.role === "ghost" && scale < 1.6 && !lit) continue;
      const text = n.id === lit ? n.label : n.short;
      const w = ctx.measureText(text).width;
      const x = (n.x ?? 0) - w / 2 - 2 / scale;
      const y = (n.y ?? 0) + radius(n) + 2 / scale;
      const box: [number, number, number, number] = [x, y, w + 4 / scale, fontSize * 1.25];
      if (taken.some((t) => box[0] < t[0] + t[2] && box[0] + box[2] > t[0] && box[1] < t[1] + t[3] && box[1] + box[3] > t[1])) continue;
      taken.push(box);
      // A dark backing so labels stay readable over links.
      ctx.globalAlpha = 0.75;
      ctx.fillStyle = "rgba(6,10,14,0.85)";
      ctx.fillRect(box[0], box[1], box[2], box[3]);
      ctx.globalAlpha = 1;
      ctx.fillStyle = n.role === "paper" ? "#ffe2bf" : "#dadada";
      ctx.fillText(text, n.x ?? 0, y + fontSize * 0.1);
      drawn++;
    }
  };

  return (
    <ForceGraph2D<GraphNode & { role: Role; short: string }, { kind: GraphEdge["kind"] }>
      ref={graph}
      graphData={data}
      width={width}
      height={height}
      backgroundColor="rgba(5,9,12,0.93)"
      warmupTicks={80}
      cooldownTicks={200}
      d3AlphaDecay={0.03}
      d3VelocityDecay={0.35}
      onEngineStop={() => {
        if (!fitted.current) fitView(500);
        fitted.current = true;
      }}
      nodeLabel={(n) => n.label}
      linkColor={(l) => (isLit(endId(l.source)) && isLit(endId(l.target)) ? "rgba(170,180,200,0.35)" : "rgba(90,90,90,0.07)")}
      linkWidth={(l) => (lit && (endId(l.source) === lit || endId(l.target) === lit) ? 1.8 : 0.6)}
      linkDirectionalParticles={(l) => (lit && (endId(l.source) === lit || endId(l.target) === lit) ? 2 : 0)}
      linkDirectionalParticleWidth={2}
      onNodeHover={(n) => onHover(n ? String(n.id) : null)}
      onNodeClick={(n) => onOpen(n)}
      onBackgroundClick={() => onHover(null)}
      nodeCanvasObject={(n, ctx) => {
        const r = radius(n);
        const id = String(n.id);
        const on = isLit(id);
        const color = id === focus ? ROLE_COLORS.focus : ROLE_COLORS[n.role];
        ctx.globalAlpha = on ? 1 : 0.12;
        if (on && (n.role === "paper" || id === lit)) {
          // A soft glow marks papers and the hovered node.
          ctx.beginPath();
          ctx.arc(n.x ?? 0, n.y ?? 0, r * 2.2, 0, 2 * Math.PI);
          ctx.fillStyle = `${color}22`;
          ctx.fill();
        }
        ctx.beginPath();
        ctx.arc(n.x ?? 0, n.y ?? 0, r, 0, 2 * Math.PI);
        ctx.fillStyle = color;
        ctx.fill();
        ctx.globalAlpha = 1;
      }}
      onRenderFramePost={(ctx, scale) => drawLabels(ctx, scale)}
      nodePointerAreaPaint={(n, color, ctx) => {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(n.x ?? 0, n.y ?? 0, radius(n) + 3, 0, 2 * Math.PI);
        ctx.fill();
      }}
    />
  );
}
