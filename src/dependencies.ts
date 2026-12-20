/** Dependency graph for the chart: only visible tasks, upstream/downstream chains and density guard. */
import type { Dependency } from "@nexttodo/plugin";
import type { Row } from "./model.js";

export interface DepEdge {
  before: string;
  after: string;
}

export interface DepGraph {
  /** All unique edges whose two ends are currently visible. */
  edges: DepEdge[];
  /** Nodes on the selected task's upstream + downstream chains. */
  chainNodes: Set<string>;
  /** Edge keys on those chains. */
  chainKeys: Set<string>;
  /** Chain edges, capped so one click cannot flood the SVG. */
  chainEdges: DepEdge[];
  truncated: boolean;
  hiddenByDensity: boolean;
  total: number;
}

const MAX_CHAIN_EDGES = 60;
const MAX_DENSE_EDGES = 30;
const MAX_EDGES_PER_ROW = 2.5;
const key = (e: DepEdge) => `${e.before}->${e.after}`;

/** Walk `before → after` upstream or downstream, visiting each node once even if there is a cycle. */
function reachable(start: string, direction: "up" | "down", edges: DepEdge[]): Set<string> {
  const found = new Set<string>([start]);
  const queue = [start];
  while (queue.length) {
    const current = queue.shift()!;
    for (const edge of edges) {
      const next = direction === "up" ? (edge.after === current ? edge.before : null) : edge.before === current ? edge.after : null;
      if (next && !found.has(next)) {
        found.add(next);
        queue.push(next);
      }
    }
  }
  return found;
}

/** Build the graph from nt.data().dependencies, ignoring edges to hidden or out-of-scope tasks. */
export function buildDepGraph(rows: Row[], deps: Dependency[] | undefined, selected: string | null): DepGraph {
  const visible = new Set(rows.map((r) => r.task.id));
  const seen = new Set<string>();
  const edges: DepEdge[] = [];
  for (const dep of deps ?? []) {
    const before = String(dep.before);
    const after = String(dep.after);
    if (!visible.has(before) || !visible.has(after) || before === after) continue;
    const k = `${before}->${after}`;
    if (seen.has(k)) continue;
    seen.add(k);
    edges.push({ before, after });
  }

  const chainNodes = new Set<string>();
  const chainKeys = new Set<string>();
  let allChainEdges: DepEdge[] = [];
  if (selected && visible.has(selected)) {
    const upstream = reachable(selected, "up", edges);
    const downstream = reachable(selected, "down", edges);
    for (const id of upstream) chainNodes.add(id);
    for (const id of downstream) chainNodes.add(id);
    allChainEdges = edges.filter(
      (e) =>
        (upstream.has(e.before) && upstream.has(e.after)) ||
        (downstream.has(e.before) && downstream.has(e.after)),
    );
    for (const e of allChainEdges) chainKeys.add(key(e));
  }

  return {
    edges,
    chainNodes,
    chainKeys,
    chainEdges: allChainEdges.slice(0, MAX_CHAIN_EDGES),
    truncated: allChainEdges.length > MAX_CHAIN_EDGES,
    hiddenByDensity: edges.length > MAX_DENSE_EDGES || edges.length / Math.max(1, rows.length) > MAX_EDGES_PER_ROW,
    total: edges.length,
  };
}
