import type { Scale } from "./model.js";
import { buildModel, pageModel, TONE_VAR, type Model, type Row } from "./model.js";
import { text, type Text } from "./i18n.js";
import { isoOf, spanDays, weekdayOf, monthStartOf, nextMonthStartOf, todayISO } from "./date.js";
import { attachDrag } from "./drag.js";
import { attachLinks } from "./links.js";
import "./style.css";

interface NtSegmented extends HTMLElement {
  value: string;
}

const app = document.querySelector<HTMLElement>("#app")!;

const ROW_H = 38; // 30px bar + 8px gap
const BAR_H = 30;
const AXIS_H = 58;
const PX: Record<Scale, number> = { day: 42, week: 22, month: 11 };
const DAY = 86_400_000;

let scale: Scale = "week";
let drawing = false;
const PAGE = 100;
let visible = PAGE;
let guideShown = false;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, txt?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (txt !== undefined) node.textContent = txt;
  return node;
}

function barX(day: number, from: number): number {
  return (day - from) * PX[scale];
}

/** Redraw at midnight: "today" moves on with no data change, so no `data` event comes. */
let midnight = 0;
function watchDay() {
  const now = new Date();
  clearTimeout(midnight);
  midnight = window.setTimeout(
    () => void draw(),
    new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() - now.getTime() + 50,
  );
}

function monthsAxis(model: Model, t: Text): HTMLElement {
  const strip = el("div", "axis-months");
  let day = model.from;
  while (day <= model.to) {
    const start = Math.max(day, monthStartOf(day));
    const end = Math.min(model.to, nextMonthStartOf(start) - 1);
    const d = new Date(start * DAY);
    const cell = el("div", "axis-month", t.monthYear(d.getUTCFullYear(), d.getUTCMonth() + 1));
    cell.style.left = `${barX(start, model.from)}px`;
    cell.style.width = `${(end - start + 1) * PX[scale]}px`;
    strip.append(cell);
    day = end + 1;
  }
  return strip;
}

function ticksAxis(model: Model, t: Text): HTMLElement {
  const strip = el("div", "axis-ticks");
  const step = scale === "day" ? 1 : 7;
  const names = t.weekday;
  let day = model.from;
  while (day <= model.to) {
    const width = Math.min(step, model.to - day + 1);
    const cell = el("div", `axis-tick tick-${scale}`);
    cell.style.left = `${barX(day, model.from)}px`;
    cell.style.width = `${width * PX[scale]}px`;
    if (scale === "day") {
      const wd = weekdayOf(day);
      cell.append(el("span", "tick-main", String(new Date(day * DAY).getUTCDate())));
      cell.append(el("span", `tick-sub${wd === 0 || wd === 6 ? " weekend" : ""}`, names[wd]));
    } else {
      const end = day + width - 1;
      const label = scale === "week"
        ? `${isoOf(day).slice(5).replace("-", "/")}–${isoOf(end).slice(5).replace("-", "/")}`
        : isoOf(day).slice(5).replace("-", "/");
      cell.append(el("span", "tick-main", label));
      if (scale === "week" && width === 7) {
        const week = el("span", "tick-sub weekdays");
        for (let i = 0; i < 7; i++) week.append(el("i", "", names[weekdayOf(day + i)]));
        cell.append(week);
      }
    }
    strip.append(cell);
    day += step;
  }
  return strip;
}

function bar(row: Row, index: number, model: Model, t: Text, narrow: boolean): HTMLElement {
  const node = el("div", `bar tone-${row.tone}`);
  node.style.left = `${barX(row.start, model.from) + 2}px`;
  node.style.width = `${Math.max(spanDays(row.start, row.end) * PX[scale] - 4, 18)}px`;
  node.style.top = `${index * ROW_H + 4}px`;
  node.style.height = `${BAR_H}px`;
  node.style.background = TONE_VAR[row.tone];
  node.dataset.task = row.task.id;
  node.title = `${row.task.title}\n${isoOf(row.start)} – ${isoOf(row.end)}${row.away ? `\n${t.awayHint}` : ""}`;
  node.append(el("span", "bar-title", row.task.title));
  node.append(el("span", "bar-days", t.duration(spanDays(row.start, row.end))));
  if (!narrow) {
    // Drag handles and link dots are desktop-only: phones get a read-only view.
    node.append(el("span", "handle handle-start"), el("span", "handle handle-end"));
    const dot = el("span", "connect-dot");
    dot.dataset.task = row.task.id;
    dot.dataset.x = String(barX(row.end, model.from) + PX[scale] - 2);
    dot.dataset.y = String(index * ROW_H + 4);
    dot.title = t.linkHint;
    node.append(dot);
  }
  return node;
}

function arrows(model: Model, narrow: boolean): SVGSVGElement {
  const width = (model.to - model.from + 1) * PX[scale];
  const height = Math.max(model.rows.length * ROW_H, 1);
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "arrows");
  svg.setAttribute("width", String(width));
  svg.setAttribute("height", String(height));
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  const defs = document.createElementNS("http://www.w3.org/2000/svg", "defs");
  const marker = document.createElementNS("http://www.w3.org/2000/svg", "marker");
  for (const [k, v] of Object.entries({ id: "gantt-arrow", viewBox: "0 0 8 8", refX: "7", refY: "4", markerWidth: "6", markerHeight: "6", orient: "auto" })) {
    marker.setAttribute(k, v);
  }
  const head = document.createElementNS("http://www.w3.org/2000/svg", "path");
  head.setAttribute("d", "M0 0 L8 4 L0 8 z");
  head.setAttribute("class", "arrow-head");
  marker.append(head);
  defs.append(marker);
  svg.append(defs);

  const index = new Map(model.rows.map((r, i) => [r.task.id, i]));
  for (const link of model.links) {
    const i = index.get(link.from.task.id)!;
    const j = index.get(link.to.task.id)!;
    const x1 = barX(link.from.end + 1, model.from) - 2;
    const x2 = barX(link.to.start, model.from) + 2;
    const y1 = i * ROW_H + ROW_H / 2;
    const y2 = j * ROW_H + ROW_H / 2;
    const bend = x2 - x1 >= 20 ? x1 + Math.min(12, (x2 - x1) / 2) : x1 + 12;
    const d = `M ${x1} ${y1} H ${bend} V ${y2} H ${x2 - 5}`;
    if (!narrow) {
      const hit = document.createElementNS("http://www.w3.org/2000/svg", "path");
      hit.setAttribute("d", d);
      hit.setAttribute("class", "arrow-hit");
      hit.dataset.before = link.dep.before;
      hit.dataset.after = link.dep.after;
      svg.append(hit);
    }
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", d);
    path.setAttribute("class", link.away ? "arrow away" : "arrow");
    path.setAttribute("marker-end", "url(#gantt-arrow)");
    svg.append(path);
  }
  return svg;
}

function chart(model: Model, t: Text, narrow: boolean): HTMLElement {
  const wrap = el("div", "chart-scroll");
  const canvas = el("div", "canvas");
  canvas.style.width = `${(model.to - model.from + 1) * PX[scale]}px`;

  const axis = el("div", "axis");
  axis.style.height = `${AXIS_H}px`;
  axis.append(monthsAxis(model, t), ticksAxis(model, t));

  const plot = el("div", "plot");
  plot.style.height = `${model.rows.length * ROW_H}px`;
  const grid = el("div", "plot-grid");
  const step = scale === "day" ? 1 : 7;
  for (let day = model.from; day <= model.to; day += step) {
    const line = el("div", "grid-line");
    line.style.left = `${barX(day, model.from)}px`;
    grid.append(line);
  }
  plot.append(grid);

  const today = el("div", "today-line");
  today.style.left = `${barX(model.today, model.from) + PX[scale] / 2}px`;
  plot.append(today);

  model.rows.forEach((row, i) => plot.append(bar(row, i, model, t, narrow)));
  plot.append(arrows(model, narrow));
  canvas.append(axis, plot);
  wrap.append(canvas);
  return wrap;
}

function labels(model: Model, t: Text): HTMLElement {
  const col = el("div", "labels-col");
  const head = el("div", "labels-head", t.taskColumn);
  head.style.height = `${AXIS_H}px`;
  col.append(head);
  model.rows.forEach((row) => {
    const node = el("div", "label-row");
    node.style.height = `${ROW_H}px`;
    node.append(el("span", "label-title", row.task.title));
    if (row.away) node.append(el("span", "label-away", t.awayHint));
    col.append(node);
  });
  return col;
}

function legend(t: Text): HTMLElement {
  const box = el("div", "legend");
  const items: [Row["tone"], string][] = [
    ["ready", t.statusReady],
    ["waiting", t.statusWaiting],
    ["done", t.statusDone],
    ["overdue", t.statusOverdue],
  ];
  for (const [tone, label] of items) {
    const item = el("span", "legend-item");
    const dot = el("i", "legend-dot");
    dot.style.background = TONE_VAR[tone];
    item.append(dot, document.createTextNode(label));
    box.append(item);
  }
  return box;
}

function empty(t: Text): HTMLElement {
  const box = el("div", "empty-box");
  const node = document.createElement("nt-empty");
  node.setAttribute("icon", "calendar-range");
  node.textContent = t.emptyTitle;
  node.append(el("span", "empty-sub", t.emptySub));
  box.append(node);
  return box;
}

function noDue(model: Model, t: Text): HTMLElement | null {
  if (!model.undated.length) return null;
  const section = el("section", "no-due");
  section.append(el("h2", "no-due-title", `${t.noDue} · ${model.undated.length}`));
  for (const task of model.undated) {
    const row = document.createElement("nt-task");
    row.setAttribute("task", task.id);
    section.append(row);
  }
  return section;
}

/** First-run help, remembered with the plugin's own storage (no permissions needed). */
async function guide(t: Text, narrow: boolean) {
  let seen = false;
  try {
    seen = (await nt.storage.get(t.guideSeenKey)) === true;
  } catch {
    seen = false;
  }
  if (seen || guideShown) return;
  guideShown = true;
  const box = el("div", "guide");
  const inner = el("div", "guide-card");
  inner.append(el("h2", "guide-title", t.guideTitle));
  const lines = narrow
    ? [t.guide5, t.guide4]
    : [t.guide1, t.guide2, t.guide3, t.guide4];
  for (const line of lines) {
    const row = el("div", "guide-line");
    row.append(el("span", "guide-mark", "•"), el("span", "", line));
    inner.append(row);
  }
  const close = document.createElement("nt-button") as HTMLElement & { variant: string };
  close.variant = "tonal";
  close.textContent = t.guideClose;
  close.addEventListener("click", () => {
    box.remove();
    void nt.storage.set(t.guideSeenKey, true).catch(() => {});
  });
  inner.append(close);
  box.append(inner);
  document.body.append(box);
}

async function draw() {
  if (drawing) return;
  drawing = true;
  try {
    const [data, context] = await Promise.all([nt.data(), Promise.resolve(nt.context)]);
    const model = buildModel(data, context.folder, scale);
    const t = text(nt.context.language);
    app.dataset.layout = context.layout;
    app.dataset.theme = context.theme.base;
    app.dataset.scheme = context.theme.dark ? "dark" : "light";

    const toolbar = el("div", "toolbar");
    const segmented = document.createElement("nt-segmented") as NtSegmented;
    segmented.id = "scale";
    segmented.setAttribute("aria-label", t.scaleLabel);
    segmented.append(new Option(t.scaleDay, "day"), new Option(t.scaleWeek, "week"), new Option(t.scaleMonth, "month"));
    segmented.value = scale;
    segmented.addEventListener("change", () => {
      scale = (segmented.value as Scale) || "week";
      void draw();
    });
    const left = el("div", "toolbar-left");
    left.append(segmented);
    if (!context.folder) left.append(el("span", "scope", t.allFolders));
    toolbar.append(left, legend(t));

    const narrow = context.layout === "narrow";
    const { view, more } = pageModel(model, visible);
    const body = el("div", "body");
    if (view.rows.length) {
      const gantt = el("div", "gantt");
      gantt.append(labels(view, t), chart(view, t, narrow));
      body.append(gantt);
    } else {
      body.append(empty(t));
    }

    const sections: HTMLElement[] = [toolbar, body];
    const undated = noDue(view, t);
    if (undated) sections.push(undated);
    if (more) {
      const moreRow = el("div", "more-row");
      moreRow.append(el("span", "more-count", t.showing(model.rows.length + model.undated.length - more, model.rows.length + model.undated.length)));
      const moreButton = el("button", "more-button", t.showMore(Math.min(PAGE, more)));
      moreButton.addEventListener("click", () => {
        visible += PAGE;
        void draw();
      });
      moreRow.append(moreButton);
      sections.push(moreRow);
    }
    app.replaceChildren(...sections);
    attachDrag(app, view, {
      px: PX[scale],
      from: view.from,
      narrow,
      t,
      refresh: () => void draw(),
    });
    attachLinks(app, view, { narrow, t, refresh: () => void draw() });
    watchDay();
    void guide(t, narrow);
  } finally {
    drawing = false;
  }
}

let lastToday = todayISO();
nt.on("data", () => void draw());
nt.on("context", () => void draw());
document.addEventListener("visibilitychange", () => {
  if (document.hidden) return;
  const now = new Date();
  const iso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  if (iso !== lastToday) {
    lastToday = iso;
    void draw();
  }
});

void draw();
