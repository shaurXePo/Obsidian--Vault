// d3-force-3d ships without types; these cover the forces the graph view uses.
declare module "d3-force-3d" {
  interface Force<N> {
    (alpha: number): void;
    initialize?: (nodes: N[]) => void;
  }
  interface CollideForce<N> extends Force<N> {
    radius(r: number | ((n: N) => number)): CollideForce<N>;
    iterations(n: number): CollideForce<N>;
    strength(s: number): CollideForce<N>;
  }
  interface PositionForce<N> extends Force<N> {
    strength(s: number | ((n: N) => number)): PositionForce<N>;
  }
  export function forceCollide<N = unknown>(radius?: number | ((n: N) => number)): CollideForce<N>;
  export function forceX<N = unknown>(x?: number | ((n: N) => number)): PositionForce<N>;
  export function forceY<N = unknown>(y?: number | ((n: N) => number)): PositionForce<N>;
}
