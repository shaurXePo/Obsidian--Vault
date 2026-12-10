"use client";

// Imported only through next/dynamic (ssr: false) from GraphView: the library needs `window`.
import { useEffect, useMemo, useRef } from "react";
import ForceGraph2D, { type ForceGraphMethods, type LinkObject, type NodeObject } from "react-force-graph-2d";
import type { GraphEdge, GraphNode } from "@/lib/types";

export const COLORS = { note: "#a68af9", ghost: "#6b6b6b", tag: "#5fb3a1", focus: "#f2c46d" };

type Node = NodeObject<GraphNode>;
type Link = LinkObject<GraphNode, { kind: GraphEdge["kind"] }>;

const endId = (end: Link["source"]) => (typeof end === "object" && end ? String(end.id) : String(end));
const radius = (n: GraphNode) => 2.5 + Math.sqrt(n.degree) * 1.6;

interface Props {
  nodes: GraphNode[];
  edges: GraphEdge[];
  width: number;
  height: number;
  lit: string | null;
  focus?: string;
  onHover: (id: string | null) => void;
  onOpen: (node: GraphNode) => void;
}

export default function GraphCanvas({ nodes, edges, width, height, lit, focus, onHover, onOpen }: Props) {
  const graph = useRef<ForceGraphMethods<Node, Link> | undefined>(undefined);
  const fitted = useRef(false);

  // The library mutates nodes and links in place, so it gets copies.
  const data = useMemo(
    () => ({ nodes: nodes.map((n) => ({ ...n })) as Node[], links: edges.map((e) => ({ ...e })) as Link[] }),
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

  const isLit = (id: string) => !lit || id === lit || !!neighbours.get(lit)?.has(id);

  useEffect(() => {
    graph.current?.d3Force("charge")?.strength(-160);
    graph.current?.d3Force("link")?.distance(50);
    fitted.current = false;
    graph.current?.d3ReheatSimulation();
    // onEngineStop fits the view once the layout settles; this covers a tab that throttles animation frames.
    const timer = setTimeout(() => graph.current?.zoomToFit(400, 60), 1500);
    return () => clearTimeout(timer);
  }, [data]);

  return (
    <ForceGraph2D<GraphNode, { kind: GraphEdge["kind"] }>
      ref={graph}
      graphData={data}
      width={width}
      height={height}
      backgroundColor="rgba(4,8,10,0.72)"
      warmupTicks={60}
      cooldownTicks={150}
      onEngineStop={() => {
        if (!fitted.current) graph.current?.zoomToFit(400, 60);
        fitted.current = true;
      }}
      nodeLabel={(n) => n.label}
      linkColor={(l) => (isLit(endId(l.source)) && isLit(endId(l.target)) ? "rgba(170,170,170,0.45)" : "rgba(90,90,90,0.12)")}
      linkWidth={(l) => (lit && (endId(l.source) === lit || endId(l.target) === lit) ? 1.6 : 0.7)}
      onNodeHover={(n) => onHover(n ? String(n.id) : null)}
      onNodeClick={(n) => onOpen(n)}
      nodeCanvasObject={(n, ctx, scale) => {
        const r = radius(n);
        const id = String(n.id);
        const on = isLit(id);
        ctx.globalAlpha = on ? 1 : 0.15;
        ctx.beginPath();
        ctx.arc(n.x ?? 0, n.y ?? 0, r, 0, 2 * Math.PI);
        ctx.fillStyle = id === focus ? COLORS.focus : COLORS[n.kind];
        ctx.fill();
        // Like Obsidian: labels appear as you zoom in, and always for the hovered node's neighbourhood.
        const labelAlpha = lit ? (on ? 1 : 0) : Math.min(1, Math.max(0, (scale - 0.9) / 0.8));
        if (labelAlpha > 0) {
          ctx.globalAlpha = labelAlpha * (on ? 1 : 0.15);
          ctx.font = `${11 / scale}px Inter, system-ui, sans-serif`;
          ctx.textAlign = "center";
          ctx.textBaseline = "top";
          ctx.fillStyle = "#dadada";
          ctx.fillText(n.label, n.x ?? 0, (n.y ?? 0) + r + 2 / scale);
        }
        ctx.globalAlpha = 1;
      }}
      nodePointerAreaPaint={(n, color, ctx) => {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(n.x ?? 0, n.y ?? 0, radius(n) + 2, 0, 2 * Math.PI);
        ctx.fill();
      }}
    />
  );
}
