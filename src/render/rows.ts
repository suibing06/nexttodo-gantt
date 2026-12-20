/** SVG task bars with a virtual window over the page's vertical viewport. */
import { isoOf } from "../date.js";
import type { Model, Row } from "../model.js";
import type { Text } from "../i18n.js";
import { renderDeps, type DepPoint } from "./deps.js";
import { svgEl, type ChartGeometry } from "./svg.js";
import type { DepEdge } from "../dependencies.js";

interface RowSlot {
  row: Row;
  top: number;
}

export interface RowsView {
  geometry: Map<string, DepPoint>;
  visible: Set<string>;
  updateViewport: () => void;
}

export interface RowsOptions {
  px: number;
  narrow: boolean;
  selected: string | null;
  chainNodes: Set<string>;
  depEdges: DepEdge[];
  chainKeys: Set<string>;
  depLayer: SVGGElement;
  t: Text;
  fontFamily: string;
  barWidth: (title: string, naturalPx: number) => number;
}

/** Builds one geometry map for all rows, then paints only the rows near the vertical viewport. */
export function mountRows(layer: SVGGElement, svg: SVGSVGElement, model: Model, geo: ChartGeometry, opts: RowsOptions): RowsView {
  const slots: RowSlot[] = [];
  const geometry = new Map<string, DepPoint>();
  model.bands.forEach((band, bi) => {
    band.rows.forEach((row, ri) => {
      const top = geo.rowsTop[bi] + ri * geo.rowH;
      const left = geo.xMin(row.startMin);
      const natural = ((row.endMin - row.startMin) * opts.px) / 1440;
      const width = opts.barWidth(row.task.title, natural);
      const centerY = top + geo.rowH / 2;
      slots.push({ row, top });
      geometry.set(row.task.id, { x1: left, x2: left + width, y: centerY });
    });
  });

  let lastKey = "";
  let visibleIds = new Set<string>();
  const updateViewport = () => {
    const plotTop = svg.getBoundingClientRect().top;
    const buffer = geo.rowH * 2;
    const viewTop = Math.max(0, -plotTop) - buffer;
    const viewBottom = viewTop + window.innerHeight + buffer * 2;
    const shown = slots.filter((slot) => slot.top + geo.rowH > viewTop && slot.top < viewBottom);
    const key = shown.map((slot) => slot.row.task.id).join("|");
    if (key === lastKey) return;
    lastKey = key;

    const nodes: SVGElement[] = [];
    for (const slot of shown) {
      const row = slot.row;
      const point = geometry.get(row.task.id)!;
      const width = point.x2 - point.x1;
      const group = svgEl("g", `bar tone-${row.tone}`);
      const selected = opts.selected === row.task.id;
      const classes = [`bar tone-${row.tone}`];
      if (selected) classes.push("selected");
      if (opts.chainNodes.has(row.task.id)) classes.push("dep-chain");
      group.setAttribute("class", classes.join(" "));
      group.setAttribute("data-task", row.task.id);
      if (row.repeats) group.setAttribute("data-repeat", "1");
      group.setAttribute("data-x", String(point.x1));
      group.setAttribute("data-y", String(slot.top));
      group.setAttribute("data-w", String(width));
      group.setAttribute("data-h", String(geo.barH));
      // Kept for tooling and existing assertions; SVG geometry itself uses transform + rect attributes.
      group.style.left = `${point.x1}px`;
      group.style.top = `${slot.top}px`;
      group.style.width = `${width}px`;
      group.style.height = `${geo.barH}px`;
      group.setAttribute("transform", `translate(${point.x1} ${slot.top})`);

      const startTip = `${isoOf(row.start)}${row.task.start_time ? ` ${row.task.start_time}` : ""}`;
      const dueTip = `${isoOf(row.end)}${row.task.due?.time ? ` ${row.task.due.time}` : ""}`;
      const tip = `${row.task.title}\n${startTip} → ${dueTip}${row.repeats ? `\n↻ ${opts.t.repeatsHint}` : ""}`;
      group.setAttribute("title", tip);
      const titleNode = svgEl("title");
      titleNode.textContent = tip;
      group.append(titleNode);

      const hit = svgEl("rect", "bar-hit");
      hit.setAttribute("x", "0");
      hit.setAttribute("y", "-8");
      hit.setAttribute("width", String(width));
      hit.setAttribute("height", String(geo.barH + 16));
      group.append(hit);

      const shape = svgEl("rect", "bar-shape");
      shape.setAttribute("x", "0");
      shape.setAttribute("y", "0");
      shape.setAttribute("width", String(width));
      shape.setAttribute("height", String(geo.barH));
      shape.setAttribute("rx", "7");
      group.append(shape);

      const label = svgEl("text", "bar-label");
      label.setAttribute("x", String(width / 2));
      label.setAttribute("y", String(geo.barH / 2));
      label.setAttribute("text-anchor", "middle");
      label.setAttribute("dominant-baseline", "central");
      label.textContent = row.task.title;
      group.append(label);

      for (const side of ["l", "r"] as const) {
        const edge = svgEl("rect", `edge edge-${side}`);
        edge.setAttribute("x", side === "l" ? "-4" : String(width - 6));
        edge.setAttribute("y", "-3");
        edge.setAttribute("width", "10");
        edge.setAttribute("height", String(geo.barH + 6));
        group.append(edge);
      }
      nodes.push(group);
    }
    visibleIds = new Set(shown.map((slot) => slot.row.task.id));
    layer.replaceChildren(...nodes);
    renderDeps(opts.depLayer, opts.depEdges, geometry, geo.rowH, opts.selected, opts.chainKeys, visibleIds);
  };

  updateViewport();
  return { geometry, visible: visibleIds, updateViewport };
}
