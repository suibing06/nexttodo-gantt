/** Shared SVG helpers and pure chart geometry. No DOM state, no `nt`. */
import type { Model } from "../model.js";
import { rowHeight, type Params } from "../params.js";

export const AXIS_H = 48;
export const CHIP_TOP = 4;
export const BAND_H = 24;
export const BAND_GAP = 8;
export const BAR_PAD = 10;

export interface ChartGeometry {
  canvasW: number;
  plotH: number;
  rowH: number;
  barH: number;
  /** Day number → pixel x from the timeline's left edge. */
  x: (day: number) => number;
  /** Absolute minutes → pixel x from the timeline's left edge. */
  xMin: (minutes: number) => number;
  /** Top pixel of each band's first row. */
  rowsTop: number[];
  /** Top pixel of each band. */
  bandTops: number[];
  /** Height of each band. */
  bandHeights: number[];
}

export function chartGeometry(model: Model, px: number, avail: number, params: Params, narrow: boolean): ChartGeometry {
  const rowH = rowHeight(params.row, narrow);
  const barH = rowH - BAR_PAD;
  const canvasW = Math.max(avail, Math.ceil((model.to - model.from + 1) * px));
  const bandTops: number[] = [];
  const bandHeights: number[] = [];
  const rowsTop: number[] = [];
  let y = 0;
  for (const band of model.bands) {
    const height = BAND_H + band.rows.length * rowH + BAND_GAP;
    bandTops.push(y);
    bandHeights.push(height);
    rowsTop.push(y + BAND_H);
    y += height;
  }
  const fromMin = model.from * 1440;
  return {
    canvasW,
    plotH: y,
    rowH,
    barH,
    x: (day) => (day - model.from) * px,
    xMin: (minutes) => ((minutes - fromMin) * px) / 1440,
    rowsTop,
    bandTops,
    bandHeights,
  };
}

export function svgEl(tag: string, cls?: string): SVGElement {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  if (cls) node.setAttribute("class", cls);
  return node;
}

/** SVG text and rect needs attributes, not CSS left/top; the same numbers are also kept in data-* for tooling. */
export function place(node: SVGElement, values: Record<string, number | string>): void {
  for (const [key, value] of Object.entries(values)) node.setAttribute(key, String(value));
}

let measureCtx: CanvasRenderingContext2D | null | undefined;
export function measureText(str: string, font: string, fontFamily: string): number {
  if (measureCtx === undefined) measureCtx = document.createElement("canvas").getContext("2d");
  if (!measureCtx) return str.length * 8;
  measureCtx.font = `${font} ${fontFamily || "sans-serif"}`;
  return measureCtx.measureText(str).width;
}

/** Natural span, never narrower than its label plus padding. */
export function barWidthPx(title: string, naturalPx: number, narrow: boolean, fontFamily: string): number {
  const font = narrow ? "500 12.5px" : "500 12px";
  return Math.max(naturalPx, Math.ceil(measureText(title, font, fontFamily) + 16));
}
