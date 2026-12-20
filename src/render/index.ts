/** Assembles the SVG timeline: HTML ruler/headers plus SVG plot layers with virtual rows. */
import type { DepGraph } from "../dependencies.js";
import type { Model } from "../model.js";
import type { Text } from "../i18n.js";
import type { Params } from "../params.js";
import { folderColorCss } from "../colors.js";
import { buildAxis, type AxisParts } from "./axis.js";
import { mountRows, type RowsView } from "./rows.js";
import { chartGeometry, svgEl, type ChartGeometry } from "./svg.js";

export interface ChartOptions {
  model: Model;
  px: number;
  t: Text;
  narrow: boolean;
  avail: number;
  rulerStep: Model["step"];
  depGraph: DepGraph;
  selected: string | null;
  params: Params;
  fontFamily: string;
  barWidth: (title: string, naturalPx: number) => number;
}

export interface ChartView {
  element: HTMLElement;
  svg: SVGSVGElement;
  geometry: ChartGeometry;
  axis: AxisParts;
  updateViewport: () => void;
}

export function createChart(options: ChartOptions): ChartView {
  const { model, px, t, narrow, rulerStep, depGraph, selected, params, fontFamily } = options;
  const geo = chartGeometry(model, px, options.avail, params, narrow);

  const timeline = document.createElement("div");
  timeline.className = "timeline";
  timeline.style.width = `${geo.canvasW}px`;
  timeline.dataset.step = rulerStep;

  const axis = document.createElement("div");
  axis.className = "axis-x";
  const plot = document.createElement("div");
  plot.className = "plot";
  timeline.append(axis, plot);

  const axisParts = buildAxis(axis, plot, model, px, t, geo, rulerStep, fontFamily);

  // Folder bands stay HTML so their names can stick to the left while the chart scrolls.
  model.bands.forEach((band, index) => {
    const background = document.createElement("div");
    background.className = "band-bg";
    const color = folderColorCss(band.color);
    if (color) background.style.setProperty("--band-color", color);
    background.style.top = `${geo.bandTops[index]}px`;
    background.style.height = `${geo.bandHeights[index]}px`;
    plot.append(background);

    const head = document.createElement("div");
    head.className = "band-head";
    if (color) head.style.setProperty("--band-color", color);
    head.style.top = `${geo.bandTops[index]}px`;
    head.style.height = `${24}px`;
    const name = document.createElement("div");
    name.className = "band-name";
    const title = document.createElement("span");
    title.className = "band-title";
    title.textContent = band.name;
    const count = document.createElement("span");
    count.className = "band-count";
    count.textContent = t.count(band.rows.length);
    name.append(title, count);
    head.append(name);
    plot.append(head);
  });

  const svg = svgEl("svg", "plot-svg");
  svg.setAttribute("width", String(geo.canvasW));
  svg.setAttribute("height", String(geo.plotH));
  svg.setAttribute("viewBox", `0 0 ${geo.canvasW} ${geo.plotH}`);

  const defs = svgEl("defs");
  const marker = svgEl("marker");
  marker.setAttribute("id", "dep-arrow");
  marker.setAttribute("viewBox", "0 0 8 8");
  marker.setAttribute("refX", "7");
  marker.setAttribute("refY", "4");
  marker.setAttribute("markerWidth", "6");
  marker.setAttribute("markerHeight", "6");
  marker.setAttribute("orient", "auto");
  const arrow = svgEl("path");
  arrow.setAttribute("d", "M 0 0 L 8 4 L 0 8 z");
  arrow.setAttribute("fill", "context-stroke");
  marker.append(arrow);
  defs.append(marker);

  const depLayer = svgEl("g", "dep-layer");
  const barsLayer = svgEl("g", "bars-layer");
  svg.append(defs, depLayer, barsLayer);
  plot.append(svg);

  const rows: RowsView = mountRows(barsLayer as SVGGElement, svg as SVGSVGElement, model, geo, {
    px,
    narrow,
    selected,
    chainNodes: depGraph.chainNodes,
    depEdges: depGraph.hiddenByDensity ? depGraph.chainEdges : depGraph.edges,
    chainKeys: depGraph.chainKeys,
    depLayer: depLayer as SVGGElement,
    t,
    fontFamily,
    barWidth: options.barWidth,
  });

  return { element: timeline, svg: svg as SVGSVGElement, geometry: geo, axis: axisParts, updateViewport: rows.updateViewport };
}
