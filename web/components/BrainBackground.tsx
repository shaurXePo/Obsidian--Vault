"use client";

import { useEffect, useRef } from "react";
import { startBrain, type BrainHandle, type BrainNode } from "@/lib/brain3d";

/** The animated brain, soft colour glows, a vignette and film grain behind the whole app. */
export function BrainBackground({ nodes, edges }: { nodes: BrainNode[]; edges: [string, string][] }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const brain = useRef<BrainHandle | null>(null);
  useEffect(() => {
    if (!canvas.current) return;
    const handle = startBrain(canvas.current);
    brain.current = handle;
    return () => handle.stop();
  }, []);
  useEffect(() => {
    brain.current?.setNotes(nodes, edges);
  }, [nodes, edges]);
  return (
    <>
      <canvas id="bg" ref={canvas} aria-hidden="true" />
      <div className="aurora" aria-hidden="true">
        <i />
        <i />
        <i />
      </div>
      <div className="vignette" aria-hidden="true" />
      <div className="grain" aria-hidden="true" />
    </>
  );
}
