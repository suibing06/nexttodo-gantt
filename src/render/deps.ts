/** Orthogonal dependency wires for the visible rows. */
import type { DepEdge } from "../dependencies.js";
import { svgEl } from "./svg.js";

export interface DepPoint {
  x1: number;
  x2: number;
  y: number;
}

/** Straight out, one vertical leg, straight in; a detour below when the target sits left of the source. */
export function depPath(a: DepPoint, b: DepPoint, rowH: number): string {
  const n = (value: number) => Math.round(value * 10) / 10;
  const startX = n(a.x2 + 2);
  const endX = n(b.x1 - 4);
  const fromY = n(a.y);
  const toY = n(b.y);
  if (endX >= startX + 14) {
    const mid = n(startX + Math.min(20, (endX - startX) / 2));
    return `M ${startX} ${fromY} H ${mid} V ${toY} H ${endX}`;
  }
  const detour = n(Math.max(fromY, toY) + rowH / 2 + 6);
  return `M ${startX} ${fromY} H ${n(startX + 12)} V ${detour} H ${n(endX - 12)} V ${toY} H ${endX}`;
}

export function renderDeps(
  layer: SVGGElement,
  edges: DepEdge[],
  geometry: Map<string, DepPoint>,
  rowH: number,
  selected: string | null,
  chainKeys: Set<string>,
  visible: Set<string>,
): void {
  const nodes: SVGElement[] = [];
  for (const edge of edges) {
    if (!visible.has(edge.before) || !visible.has(edge.after)) continue;
    const from = geometry.get(edge.before);
    const to = geometry.get(edge.after);
    if (!from || !to) continue;
    const lit = Boolean(selected && chainKeys.has(`${edge.before}->${edge.after}`));
    const path = svgEl("path", `dep-line ${lit ? "lit" : "faint"}`);
    path.setAttribute("d", depPath(from, to, rowH));
    path.setAttribute("marker-end", "url(#dep-arrow)");
    path.setAttribute("data-dep", `${edge.before}->${edge.after}`);
    path.setAttribute("data-lit", lit ? "1" : "0");
    nodes.push(path);
  }
  layer.replaceChildren(...nodes);
}
