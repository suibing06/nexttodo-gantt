/** Time ruler, today flag, calendar day tints and hourly slots. HTML overlays kept for sticky labels and tooltips. */
import { isoOf } from "../date.js";
import { tickDaysIn, type Model } from "../model.js";
import type { TickStep } from "../model.js";
import type { Text } from "../i18n.js";
import { loadDayMark } from "../calendar.js";
import { CHIP_TOP, measureText, type ChartGeometry } from "./svg.js";

export interface AxisParts {
  chip: HTMLElement;
  shadeLayer: HTMLElement;
  labelLayer: HTMLElement;
  hourAxis: HTMLElement | null;
  hourLines: HTMLElement | null;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, txt?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (txt !== undefined) node.textContent = txt;
  return node;
}

/** Builds the ruler and plot overlays; returns the layers the async calendar/hour painters fill. */
export function buildAxis(
  axis: HTMLElement,
  plot: HTMLElement,
  model: Model,
  px: number,
  t: Text,
  geo: ChartGeometry,
  rulerStep: TickStep,
  fontFamily: string,
): AxisParts {
  const hourView = rulerStep === "hour";
  axis.style.height = "48px";
  axis.setAttribute("aria-label", t.axisTime);
  const labelLayer = el("div", "day-layer day-label-layer");
  axis.append(labelLayer);
  const hourAxis = hourView ? el("div", "hour-layer hour-axis") : null;
  if (hourAxis) axis.append(hourAxis);

  plot.style.width = `${geo.canvasW}px`;
  plot.style.height = `${geo.plotH}px`;
  const shadeLayer = el("div", "day-layer day-shade-layer");
  plot.append(shadeLayer);
  const hourLines = hourView ? el("div", "hour-layer hour-lines") : null;
  if (hourLines) plot.append(hourLines);

  const todayX = geo.x(model.today) + (hourView ? 0 : px / 2);
  if (!hourView) {
    let lastRight = -Infinity;
    for (const day of tickDaysIn(rulerStep, model.from, model.to, model.every)) {
      const tx = geo.x(day);
      const mark = el("i", "ruler-tick");
      mark.style.left = `${tx - 0.5}px`;
      axis.append(mark);
      const line = el("i", "grid-line");
      line.style.left = `${tx}px`;
      plot.append(line);

      const { main, sub } = t.tick(rulerStep, day);
      const width = Math.max(measureText(main, "600 11.5px", fontFamily), sub ? measureText(sub, "500 10px", fontFamily) : 0);
      const left = tx + 6;
      if (left >= lastRight + 8 && left + width <= geo.canvasW - 2) {
        const label = el("div", "axis-tick");
        label.style.left = `${left}px`;
        label.append(el("span", "tick-main", main));
        if (sub) label.append(el("span", "tick-sub", sub));
        axis.append(label);
        lastRight = left + width;
      }
    }
  }

  const chip = el("div", "today-chip", t.today);
  chip.style.top = `${CHIP_TOP}px`;
  chip.style.left = `${txForChip(todayX, geo.canvasW, t, fontFamily)}px`;
  axis.append(chip);

  const today = el("div", "today-line");
  today.style.left = `${todayX - 0.75}px`;
  plot.append(today);
  return { chip, shadeLayer, labelLayer, hourAxis, hourLines };
}

function txForChip(todayX: number, canvasW: number, t: Text, fontFamily: string): number {
  const half = (measureText(t.today, "600 10.5px", fontFamily) + 16) / 2;
  return Math.min(canvasW - half - 2, Math.max(half + 2, todayX));
}

/** Paints calendar tints and hourly slots for the days near the viewport; both refill on scroll. */
export function watchAxis(
  wrap: HTMLElement,
  parts: AxisParts,
  model: Model,
  px: number,
  t: Text,
  geo: ChartGeometry,
  fontFamily: string,
): void {
  const SHADE_MIN_PX = 6;
  const MARK_MIN_PX = 18;
  let shadeGeneration = 0;
  let shadeFrame = 0;
  let drawnFrom = NaN;
  let drawnTo = NaN;

  const paintShades = async () => {
    if (!wrap.isConnected) return;
    if (px < SHADE_MIN_PX) {
      parts.shadeLayer.replaceChildren();
      parts.labelLayer.replaceChildren();
      return;
    }
    const viewW = wrap.clientWidth || 1;
    const firstVisible = model.from + wrap.scrollLeft / px;
    const lastVisible = model.from + (wrap.scrollLeft + viewW) / px;
    const fromDay = Math.max(model.from, Math.floor(firstVisible) - 1);
    const toDay = Math.min(model.to, Math.floor(lastVisible) + 1);
    if (fromDay === drawnFrom && toDay === drawnTo) return;
    const generation = ++shadeGeneration;
    drawnFrom = fromDay;
    drawnTo = toDay;

    const days: number[] = [];
    for (let day = fromDay; day <= toDay; day++) days.push(day);
    const marks = await Promise.all(days.map((day) => loadDayMark(isoOf(day))));
    if (generation !== shadeGeneration || !wrap.isConnected || fromDay !== drawnFrom || toDay !== drawnTo) return;

    const shades: HTMLElement[] = [];
    const labels: HTMLElement[] = [];
    let lastMarkRight = -Infinity;
    days.forEach((day, index) => {
      const mark = marks[index];
      if (mark.kind === "normal") return;
      const iso = isoOf(day);
      const shade = el("div", `day-shade kind-${mark.kind}`);
      shade.dataset.day = iso;
      shade.dataset.kind = mark.kind;
      shade.style.left = `${geo.x(day)}px`;
      shade.style.width = `${px + 0.2}px`;
      shades.push(shade);

      const text = mark.kind === "work" ? t.workdayMark : mark.name;
      const left = geo.x(day) + 2;
      if (day === model.today && mark.kind === "holiday" && mark.name) {
        parts.chip.textContent = `${t.today} · ${mark.name}`;
      }
      if (px >= MARK_MIN_PX && day !== model.today && text) {
        const width = Math.min(88, Math.ceil(measureText(text, "600 10px", fontFamily) + 10));
        if (left >= lastMarkRight + 4 && left + width <= geo.canvasW) {
          const label = el("div", `day-mark kind-${mark.kind}`, text);
          label.dataset.day = iso;
          label.dataset.kind = mark.kind;
          label.style.left = `${left}px`;
          label.title = mark.name ? `${iso} · ${mark.name}` : `${iso} · ${t.workdayMark}`;
          labels.push(label);
          lastMarkRight = left + width;
        }
      }
    });
    parts.shadeLayer.replaceChildren(...shades);
    parts.labelLayer.replaceChildren(...labels);
  };

  let hourFrame = 0;
  let hourFrom = NaN;
  let hourTo = NaN;
  const paintHours = () => {
    hourFrame = 0;
    if (!wrap.isConnected || !parts.hourAxis || !parts.hourLines) return;
    const viewW = wrap.clientWidth || 1;
    const firstVisible = model.from + wrap.scrollLeft / px;
    const lastVisible = model.from + (wrap.scrollLeft + viewW) / px;
    const fromDay = Math.max(model.from, Math.floor(firstVisible) - 1);
    const toDay = Math.min(model.to, Math.floor(lastVisible) + 1);
    if (fromDay === hourFrom && toDay === hourTo) return;
    hourFrom = fromDay;
    hourTo = toDay;

    const marks: HTMLElement[] = [];
    const lines: HTMLElement[] = [];
    let lastRight = -Infinity;
    for (let minutes = fromDay * 1440; minutes < (toDay + 1) * 1440; minutes += 60) {
      const tx = geo.xMin(minutes);
      const hour = Math.floor(minutes / 60) % 24;
      const midnight = hour === 0;
      const mark = el("i", `ruler-tick hour${midnight ? " midnight" : ""}`);
      mark.style.left = `${tx - 0.5}px`;
      marks.push(mark);
      const line = el("i", `grid-line hour${midnight ? " midnight" : ""}`);
      line.style.left = `${tx}px`;
      lines.push(line);

      const main = t.hourSlot(hour);
      const sub = midnight ? t.daySub(Math.floor(minutes / 1440)) : "";
      const width = Math.max(measureText(main, "600 11.5px", fontFamily), sub ? measureText(sub, "500 10px", fontFamily) : 0);
      const left = tx + 6;
      if (left >= lastRight + 8 && left + width <= geo.canvasW - 2) {
        const label = el("div", "axis-tick hour-tick");
        label.style.left = `${left}px`;
        label.append(el("span", "tick-main", main));
        if (sub) label.append(el("span", "tick-sub", sub));
        marks.push(label);
        lastRight = left + width;
      }
    }
    parts.hourAxis.replaceChildren(...marks);
    parts.hourLines.replaceChildren(...lines);
  };

  const schedule = () => {
    if (!shadeFrame) shadeFrame = requestAnimationFrame(() => { shadeFrame = 0; void paintShades(); });
    if (!hourFrame) hourFrame = requestAnimationFrame(paintHours);
  };
  void paintShades();
  paintHours();
  wrap.addEventListener("scroll", schedule, { passive: true });
}
