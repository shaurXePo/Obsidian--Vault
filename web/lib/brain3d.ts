// @ts-nocheck -- canvas drawing code shared with the Claude preview page; kept as plain JS for parity.
// Background: a slowly turning neural-cloud brain. The most connected notes light up on it with labels.
// On the home page it sits in #brain-stage (drag to rotate); elsewhere it dims behind the content.

export interface BrainNode { id: string; label: string; kind: "paper" | "section" | "concept"; w: number }
export interface BrainHandle { setNotes(nodes: BrainNode[], edges: [string, string][]): void; redraw(): void; stop(): void }

export function startBrain(canvas: HTMLCanvasElement): BrainHandle {

  const cv = canvas;
  const ctx = cv.getContext("2d")!;
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const COLORS = [[94, 234, 212], [103, 232, 249], [167, 139, 250], [251, 191, 119], [134, 239, 172], [196, 181, 253]];
  const ALPHAS = 12;
  const styles = COLORS.map(([r, g, b]) => Array.from({ length: ALPHAS }, (_, i) => `rgba(${r},${g},${b},${((i + 1) / ALPHAS).toFixed(3)})`));
  const P = [];

  // Cerebrum: two wrinkled, surface-heavy hemispheres with a midline gap.
  while (P.length < 2300) {
    let x = rnd() * 2 - 1, y = rnd() * 2 - 1, z = rnd() * 2 - 1;
    const d = Math.hypot(x, y, z);
    if (d > 1 || d < 0.01) continue;
    x /= d; y /= d; z /= d;
    if (Math.abs(x) < 0.07 && y > -0.1) continue;
    const wr = 1 + 0.05 * Math.sin(z * 13 + y * 7) * Math.sin(x * 9 + y * 11) + 0.03 * Math.sin(z * 23 - x * 17);
    const r = (0.8 + 0.2 * Math.cbrt(rnd())) * wr;
    let px = x * 0.64 * r + Math.sign(x) * 0.035, py = y * 0.56 * r, pz = z * 0.86 * r;
    if (py < -0.2) py = -0.2 + (py + 0.2) * 0.62;
    if (py < 0.05 && pz > -0.25 && pz < 0.45) px *= 1.07;
    const region = pz > 0.32 ? 0 : pz < -0.42 ? 2 : py > 0.18 ? 1 : py < -0.08 ? 3 : 4;
    P.push({ x: px, y: py, z: pz, c: region, s: rnd() < 0.08 ? 1.7 : 1 });
  }
  // Cerebellum and brainstem.
  for (let i = 0; i < 380; i++) {
    const a = rnd() * Math.PI * 2, b = Math.acos(rnd() * 2 - 1), r = 0.75 + 0.25 * rnd();
    P.push({ x: Math.sin(b) * Math.cos(a) * 0.38 * r, y: -0.36 + Math.cos(b) * 0.17 * r, z: -0.58 + Math.sin(b) * Math.sin(a) * 0.24 * r, c: 5, s: 1 });
  }
  for (let i = 0; i < 120; i++) {
    const t = rnd(), a = rnd() * Math.PI * 2, r = 0.06 * Math.sqrt(rnd());
    P.push({ x: Math.cos(a) * r, y: -0.32 - t * 0.5, z: -0.3 - t * 0.12 + Math.sin(a) * r, c: 2, s: 1 });
  }
  // Synapses: short links between nearby points.
  const E = [];
  for (let i = 0; i < 900; i++) {
    const a = P[(rnd() * P.length) | 0];
    let best = null, bd = 0.2;
    for (let j = 0; j < 18; j++) {
      const b = P[(rnd() * P.length) | 0];
      const dd = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
      if (b !== a && dd < bd && dd > 0.03) { bd = dd; best = b; }
    }
    if (best) E.push([a, best]);
  }
  const pulses = [];

  let nodes = [], links = [];
  /** Lights the most connected notes on the surface, spread out, with labels. */
  function setNotes(list, edges) {
    const surface = P.filter((p) => p.c < 5 && Math.hypot(p.x / 0.64, p.y / 0.56, p.z / 0.86) > 0.92 && p.y > -0.15);
    const picked = [];
    for (const n of list) {
      let best = null, bestD = -1;
      for (let k = 0; k < 60; k++) {
        const p = surface[(rnd() * surface.length) | 0];
        const dmin = picked.length ? Math.min(...picked.map((q) => Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z))) : 1;
        if (dmin > bestD) { bestD = dmin; best = p; }
      }
      picked.push({ ...best, label: n.label, id: n.id, kind: n.kind, w: n.w });
    }
    nodes = picked;
    const at = new Map(nodes.map((n) => [n.id, n]));
    links = edges.map(([a, b]) => [at.get(a), at.get(b)]).filter(([a, b]) => a && b);
  }

  let W = 0, H = 0, dpr = 1;
  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 1.6);
    W = innerWidth; H = innerHeight;
    cv.width = W * dpr; cv.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (reduce) draw();
  }
  const resizeRO = new ResizeObserver(resize);
  resizeRO.observe(document.documentElement);

  let angle = 0.6, tilt = -0.18, spin = 0.0016, mx = 0, my = 0;
  const view = { cx: 0, cy: 0, sc: 0, a: 0 };
  let target = { cx: 0, cy: 0, sc: 0, a: 0.3 };
  function aim() {
    const stageEl = document.getElementById("brain-stage");
    if (stageEl) {
      const r = stageEl.getBoundingClientRect();
      target = { cx: r.left + r.width / 2, cy: r.top + r.height * 0.47, sc: Math.min(r.width * 0.44, r.height * 0.6, 420), a: 1 };
    } else {
      target = { cx: W * (W < 760 ? 0.5 : 0.62), cy: H * 0.52, sc: Math.min(W, H) * 0.42, a: 0.32 };
    }
    if (!view.sc) Object.assign(view, target);
  }

  const onMove = (e) => { mx = e.clientX / W - 0.5; my = e.clientY / H - 0.5; };
  addEventListener("pointermove", onMove);
  let drag = null;
  const onDown = (e) => {
    const stageEl = document.getElementById("brain-stage");
    if (!stageEl || !stageEl.contains(e.target)) return;
    drag = { x: e.clientX, y: e.clientY, a: angle, t: tilt };
  };
  addEventListener("pointerdown", onDown);
  const onUp = () => (drag = null);
  addEventListener("pointerup", onUp);
  addEventListener("pointercancel", onUp);
  const onDrag = (e) => {
    if (!drag) return;
    angle = drag.a + (e.clientX - drag.x) * 0.008;
    tilt = Math.max(-0.9, Math.min(0.6, drag.t + (e.clientY - drag.y) * 0.005));
    if (reduce) draw();
  };
  addEventListener("pointermove", onDrag);

  function project(p, ca, sa, ct, st) {
    const x1 = p.x * ca + p.z * sa, z1 = -p.x * sa + p.z * ca;
    const y2 = p.y * ct - z1 * st, z2 = p.y * st + z1 * ct;
    const f = 3.2 / (3.2 - z2);
    return { x: view.cx + x1 * view.sc * f, y: view.cy - y2 * view.sc * f, z: z2, f };
  }

  function draw() {
    aim();
    const k = reduce ? 1 : 0.08;
    view.cx += (target.cx - view.cx) * k; view.cy += (target.cy - view.cy) * k;
    view.sc += (target.sc - view.sc) * k; view.a += (target.a - view.a) * k;
    ctx.clearRect(0, 0, W, H);
    if (view.a < 0.02) return;
    const a = angle + mx * 0.25, t = tilt + my * 0.12;
    const ca = Math.cos(a), sa = Math.sin(a), ct = Math.cos(t), st = Math.sin(t);
    // haze
    const g = ctx.createRadialGradient(view.cx, view.cy, view.sc * 0.1, view.cx, view.cy, view.sc * 1.25);
    g.addColorStop(0, `rgba(45,212,191,${0.1 * view.a})`); g.addColorStop(1, "rgba(45,212,191,0)");
    ctx.fillStyle = g; ctx.fillRect(view.cx - view.sc * 1.4, view.cy - view.sc * 1.4, view.sc * 2.8, view.sc * 2.8);
    ctx.globalCompositeOperation = "lighter";
    // synapses
    ctx.lineWidth = 0.6;
    ctx.strokeStyle = `rgba(120,220,210,${0.06 * view.a})`;
    ctx.beginPath();
    for (const [p, q] of E) { const A = project(p, ca, sa, ct, st), Bq = project(q, ca, sa, ct, st); ctx.moveTo(A.x, A.y); ctx.lineTo(Bq.x, Bq.y); }
    ctx.stroke();
    // points
    for (const p of P) {
      const q = project(p, ca, sa, ct, st);
      const depth = (q.z + 1) / 2;
      const lvl = Math.max(0, Math.min(ALPHAS - 1, Math.round((0.12 + 0.75 * depth) * view.a * (ALPHAS - 1))));
      ctx.fillStyle = styles[p.c][lvl];
      const s = p.s * (0.7 + q.f * 0.6);
      ctx.fillRect(q.x - s / 2, q.y - s / 2, s, s);
    }
    // pulses along synapses
    if (!reduce) {
      if (pulses.length < 26 && Math.random() < 0.35) pulses.push({ e: E[(Math.random() * E.length) | 0], t: 0, v: 0.012 + Math.random() * 0.02, c: (Math.random() * 4) | 0 });
      for (let i = pulses.length - 1; i >= 0; i--) {
        const pu = pulses[i];
        pu.t += pu.v;
        if (pu.t >= 1) { pulses.splice(i, 1); continue; }
        const A = project(pu.e[0], ca, sa, ct, st), Bq = project(pu.e[1], ca, sa, ct, st);
        const x = A.x + (Bq.x - A.x) * pu.t, y = A.y + (Bq.y - A.y) * pu.t;
        ctx.fillStyle = styles[pu.c][Math.round((ALPHAS - 1) * view.a * Math.sin(Math.PI * pu.t))];
        ctx.beginPath(); ctx.arc(x, y, 1.8, 0, Math.PI * 2); ctx.fill();
      }
    }
    // your notes
    if (nodes.length) {
      ctx.lineWidth = 1;
      for (const [n1, n2] of links) {
        const A = project(n1, ca, sa, ct, st), Bq = project(n2, ca, sa, ct, st);
        ctx.strokeStyle = `rgba(167,139,250,${0.28 * view.a})`;
        ctx.beginPath(); ctx.moveTo(A.x, A.y);
        ctx.quadraticCurveTo((A.x + Bq.x) / 2, (A.y + Bq.y) / 2 - 18, Bq.x, Bq.y); ctx.stroke();
      }
      ctx.globalCompositeOperation = "source-over";
      const shown = nodes.map((n) => ({ n, q: project(n, ca, sa, ct, st) })).sort((u, v) => u.q.z - v.q.z);
      for (const { n, q } of shown) {
        const front = (q.z + 1) / 2;
        const col = n.kind === "paper" ? COLORS[3] : n.kind === "section" ? COLORS[2] : COLORS[0];
        const r = (3 + Math.min(4, n.w) * 0.8) * q.f;
        const glow = ctx.createRadialGradient(q.x, q.y, 0, q.x, q.y, r * 4);
        glow.addColorStop(0, `rgba(${col},${0.45 * view.a * front})`); glow.addColorStop(1, `rgba(${col},0)`);
        ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(q.x, q.y, r * 4, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = `rgba(${col},${(0.35 + 0.65 * front) * view.a})`;
        ctx.beginPath(); ctx.arc(q.x, q.y, r, 0, Math.PI * 2); ctx.fill();
        if (front > 0.42 && view.a > 0.6) {
          ctx.font = `500 ${11.5}px "JetBrains Mono", ui-monospace, monospace`;
          ctx.textAlign = "center"; ctx.textBaseline = "bottom";
          ctx.fillStyle = `rgba(0,0,0,${0.55 * front})`;
          ctx.fillText(n.label, q.x + 1, q.y - r - 5);
          ctx.fillStyle = `rgba(230,245,243,${Math.min(1, (front - 0.42) * 3)})`;
          ctx.fillText(n.label, q.x, q.y - r - 6);
        }
      }
    }
    ctx.globalCompositeOperation = "source-over";
  }

  let raf = 0;
  function loop() {
    if (!document.hidden) {
      if (!drag) angle += spin;
      draw();
    }
    raf = requestAnimationFrame(loop);
  }
  resize();
  if (reduce) draw(); else raf = requestAnimationFrame(loop);
  return {
    setNotes,
    redraw: () => reduce && draw(),
    stop: () => {
      cancelAnimationFrame(raf);
      resizeRO.disconnect();
      removeEventListener("pointermove", onMove);
      removeEventListener("pointerdown", onDown);
      removeEventListener("pointerup", onUp);
      removeEventListener("pointercancel", onUp);
      removeEventListener("pointermove", onDrag);
    },
  };
}
