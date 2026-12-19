import type { ShowFilter, Tone, TickChoice, TickStep } from "./model.js";
import { buildModel, clampEvery, tickDays, type Model } from "./model.js";
import { text, type Text } from "./i18n.js";
import { isoOf, todayISO } from "./date.js";
import { attachDrag } from "./drag.js";
import { defaultParams, loadParams, saveParams, ROW_H, type Params, type RowSize } from "./params.js";
import "./style.css";

const app = document.querySelector<HTMLElement>("#app")!;

let params: Params = defaultParams();
let paramsOpen = false;
let drawing = false;
let pending = false;
/** Centre the chart on today on the first draw; later draws keep the date the user was looking at. */
let recentre = true;
let midnight = 0;
/** Calendar day (fractional) at the middle of the visible timeline, kept across redraws and rotation. */
let lastCenterDay: number | null = null;

/** Time ruler height: a top lane for the "today" flag plus a two-line tick label (date + weekday/week/year). */
const AXIS_H = 48;
/** The "today" flag sits above the labels so the two never cover each other. */
const CHIP_TOP = 4;
/** Folder header row inside each band. */
const BAND_H = 24;
/** Breathing gap after each band. */
const BAND_GAP = 8;
/** Bar height = row pitch − 10, so every preset keeps a visible gutter. */
const BAR_PAD = 10;
const MAX_PX = 56;
/**
 * Minimum pixels per day. Wide screens need roomier days than phones: if the viewport were allowed
 * to squeeze any span to fit, long plans would become unreadably thin and there would be nothing to
 * scroll — so desktop keeps a comfortable floor and lets the timeline scroll sideways instead.
 */
const MIN_PX_WIDE: Record<Exclude<TickStep, "custom">, number> = { day: 44, week: 28, month: 6, year: 1.6 };
const MIN_PX_NARROW: Record<Exclude<TickStep, "custom">, number> = { day: 34, week: 13, month: 2.6, year: 0.7 };

function minPx(step: TickStep, every: number, narrow: boolean): number {
  if (step === "custom") {
    return narrow ? Math.min(44, Math.max(0.7, 50 / every)) : Math.min(MAX_PX, Math.max(1.6, 70 / every));
  }
  return (narrow ? MIN_PX_NARROW : MIN_PX_WIDE)[step];
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, txt?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (txt !== undefined) node.textContent = txt;
  return node;
}

/** Scale the timeline to fill the available width without squeezing below the readable floor or over-stretching. */
function pxPerDay(model: Model, avail: number, narrow: boolean): number {
  const span = model.to - model.from + 1;
  return Math.max(minPx(model.step, model.every, narrow), Math.min(avail / span, MAX_PX));
}

/** Measure rendered text so labels can be skipped or bars widened instead of overflowing. */
let measureCtx: CanvasRenderingContext2D | null | undefined;
function measure(str: string, font: string): number {
  if (measureCtx === undefined) {
    measureCtx = document.createElement("canvas").getContext("2d");
  }
  if (!measureCtx) return str.length * 8;
  measureCtx.font = `${font} ${getComputedStyle(app).fontFamily || "sans-serif"}`;
  return measureCtx.measureText(str).width;
}

/** A bar is as wide as its days, but never narrower than its own label + 8px padding on each side. */
function barWidth(title: string, days: number, px: number): number {
  return Math.max(days * px, Math.ceil(measure(title, "500 12px") + 16));
}

function legendItems(t: Text): [string, string][] {
  return [
    ["done", t.legendDone],
    ["doing", t.legendDoing],
    ["todo", t.legendTodo],
    ["overdue", t.legendOverdue],
  ];
}

/** Redraw at midnight: "today" moves on with no data change, so no `data` event comes. */
function watchDay() {
  const now = new Date();
  clearTimeout(midnight);
  midnight = window.setTimeout(
    () => void draw(),
    new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() - now.getTime() + 50,
  );
}

/** Scroll so today sits in the middle of the visible timeline. */
function scrollToToday(wrap: HTMLElement, model: Model, px: number) {
  const target = Math.max(0, (model.today - model.from + 0.5) * px - wrap.clientWidth / 2);
  lastCenterDay = model.today + 0.5;
  wrap.scrollTo({ left: target, behavior: "smooth" });
}

function commitParams() {
  void saveParams(params);
  void draw();
}

/** Top time ruler + plot: band tints, sticky folder names, named bars, today line and flag. */
function timelineEl(model: Model, px: number, t: Text, narrow: boolean, avail: number): HTMLElement {
  const rowH = ROW_H[params.row];
  const barH = rowH - BAR_PAD;
  const x = (day: number) => (day - model.from) * px;
  const canvasW = Math.max(avail, Math.ceil((model.to - model.from + 1) * px));
  const plotH = model.bands.reduce((sum, b) => sum + BAND_H + b.rows.length * rowH + BAND_GAP, 0);

  const tl = el("div", "timeline");
  tl.style.width = `${canvasW}px`;

  // ----- top time axis -----
  const axis = el("div", "axis-x");
  axis.style.height = `${AXIS_H}px`;
  axis.setAttribute("aria-label", t.axisTime);
  tl.append(axis);

  // ----- plot -----
  const plot = el("div", "plot");
  plot.style.width = `${canvasW}px`;
  plot.style.height = `${plotH}px`;
  tl.append(plot);

  // Band tints + sticky folder headers + row tops for the bars.
  let y = 0;
  const rowsTop: number[] = [];
  model.bands.forEach((band, bi) => {
    const top = y;
    const height = BAND_H + band.rows.length * rowH + BAND_GAP;
    rowsTop.push(top + BAND_H);
    const bg = el("div", `band-bg ${bi % 2 ? "odd" : "even"}`);
    bg.style.top = `${top}px`;
    bg.style.height = `${height}px`;
    plot.append(bg);

    const head = el("div", "band-head");
    head.style.top = `${top}px`;
    head.style.height = `${BAND_H}px`;
    const name = el("div", "band-name");
    name.append(el("span", "band-title", band.name), el("span", "band-count", t.count(band.rows.length)));
    head.append(name);
    plot.append(head);
    y += height;
  });

  // Ruler ticks, grid lines and labels (labels skip when they would collide).
  const todayX = x(model.today) + px / 2;
  const halfPill = (measure(t.today, "600 10.5px") + 16) / 2;
  let lastRight = -Infinity;
  for (const d of tickDays(model)) {
    const tx = x(d);
    const mark = el("i", "ruler-tick");
    mark.style.left = `${tx - 0.5}px`;
    axis.append(mark);

    const line = el("i", "grid-line");
    line.style.left = `${tx}px`;
    plot.append(line);

    const { main, sub } = t.tick(model.step, d);
    const w = Math.max(measure(main, "600 11.5px"), sub ? measure(sub, "500 10px") : 0);
    const left = tx + 6;
    if (left >= lastRight + 8 && left + w <= canvasW - 2) {
      const label = el("div", "axis-tick");
      label.style.left = `${left}px`;
      label.append(el("span", "tick-main", main));
      if (sub) label.append(el("span", "tick-sub", sub));
      axis.append(label);
      lastRight = left + w;
    }
  }

  // Today: flag in the ruler's upper lane + full-height line in the plot.
  const chip = el("div", "today-chip", t.today);
  chip.style.top = `${CHIP_TOP}px`;
  chip.style.left = `${Math.min(canvasW - halfPill - 2, Math.max(halfPill + 2, todayX))}px`;
  axis.append(chip);

  const today = el("div", "today-line");
  today.style.left = `${todayX - 0.75}px`;
  plot.append(today);

  // Bars: name lives inside the bar; short bars widen so their name still fits.
  model.bands.forEach((band, bi) => {
    const top = rowsTop[bi];
    band.rows.forEach((row, ri) => {
      const bar = el("div", `bar tone-${row.tone}`);
      bar.dataset.task = row.task.id;
      if (row.repeats) bar.dataset.repeat = "1";
      bar.style.left = `${x(row.start)}px`;
      bar.style.width = `${barWidth(row.task.title, row.end - row.start + 1, px)}px`;
      bar.style.top = `${top + ri * rowH + (rowH - barH) / 2}px`;
      bar.style.height = `${barH}px`;
      const tip = `${row.task.title}\n${isoOf(row.start)} → ${isoOf(row.end)}`;
      bar.title = row.repeats ? `${tip}\n↻ ${t.repeatsHint}` : tip;
      bar.append(el("span", "bar-label", row.task.title));
      if (!narrow) bar.append(el("i", "edge edge-l"), el("i", "edge edge-r"));
      plot.append(bar);
    });
  });

  return tl;
}

/** A single option chip (used for tick scale and row height). */
function chip(label: string, on: boolean, attrs: Record<string, string>, onPick: () => void): HTMLButtonElement {
  const c = el("button", `chip${on ? " on" : ""}`, label);
  c.type = "button";
  c.setAttribute("aria-pressed", String(on));
  for (const [k, v] of Object.entries(attrs)) c.dataset[k] = v;
  c.addEventListener("click", onPick);
  return c;
}

/** "Every [− 7 +] days" row shown when the custom tick scale is picked. */
function customRow(t: Text): HTMLElement {
  const row = el("div", "custom-row");
  const stepper = el("div", "stepper");

  const minus = el("button", "step-btn", "−");
  minus.type = "button";
  minus.setAttribute("aria-label", t.less);
  minus.disabled = params.custom <= 1;

  const plus = el("button", "step-btn", "+");
  plus.type = "button";
  plus.setAttribute("aria-label", t.more);
  plus.disabled = params.custom >= 365;

  const input = el("input", "step-input");
  input.type = "text";
  input.inputMode = "numeric";
  input.maxLength = 3;
  input.value = String(params.custom);
  input.setAttribute("aria-label", t.customAria);

  const apply = (v: number) => {
    const n = clampEvery(v);
    if (n === params.custom) {
      input.value = String(n);
      return;
    }
    params = { ...params, custom: n };
    commitParams();
  };
  minus.addEventListener("click", () => apply(params.custom - 1));
  plus.addEventListener("click", () => apply(params.custom + 1));
  input.addEventListener("change", () => {
    const n = Number.parseInt(input.value, 10);
    apply(Number.isFinite(n) ? n : params.custom);
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.isComposing) input.blur();
  });

  stepper.append(minus, input, plus);
  row.append(el("span", "custom-label", t.customPrefix), stepper, el("span", "custom-label", t.customSuffix));
  return row;
}

/** The options card: popover on desktop, bottom sheet on a phone so it can never be cut off. */
function paramsCard(t: Text, narrow: boolean): HTMLElement {
  const pop = el("div", "params-pop");
  pop.setAttribute("role", "dialog");
  pop.setAttribute("aria-label", t.paramsTitle);
  pop.addEventListener("click", (e) => e.stopPropagation());

  if (narrow) pop.append(el("div", "pop-grab"));
  const head = el("div", "pop-head");
  const close = el("button", "pop-close", "×");
  close.type = "button";
  close.setAttribute("aria-label", t.close);
  close.addEventListener("click", () => {
    paramsOpen = false;
    void draw();
  });
  head.append(el("span", "pop-title", t.paramsTitle), close);
  pop.append(head);

  // Time scale.
  const tickGroup = el("div", "pop-group");
  tickGroup.append(el("div", "pop-label", t.tickLabel));
  const tickChips = el("div", "chips");
  const tickOpts: [TickChoice, string][] = [
    ["auto", t.tickAuto],
    ["day", t.tickDay],
    ["week", t.tickWeek],
    ["month", t.tickMonth],
    ["year", t.tickYear],
    ["custom", t.tickCustom],
  ];
  for (const [v, label] of tickOpts) {
    tickChips.append(
      chip(label, params.tick === v, { tick: v }, () => {
        if (params.tick === v) return;
        params = { ...params, tick: v };
        commitParams();
      }),
    );
  }
  tickGroup.append(tickChips);
  if (params.tick === "custom") tickGroup.append(customRow(t));
  pop.append(tickGroup);

  // Row height.
  const rowGroup = el("div", "pop-group");
  rowGroup.append(el("div", "pop-label", t.rowLabel));
  const rowChips = el("div", "chips");
  const rowOpts: [RowSize, string][] = [
    ["compact", t.rowCompact],
    ["normal", t.rowNormal],
    ["roomy", t.rowRoomy],
  ];
  for (const [v, label] of rowOpts) {
    rowChips.append(
      chip(label, params.row === v, { row: v }, () => {
        if (params.row === v) return;
        params = { ...params, row: v };
        commitParams();
      }),
    );
  }
  rowGroup.append(rowChips);
  pop.append(rowGroup);

  // Show filter: every status on its own, plus repeating tasks.
  const showGroup = el("div", "pop-group");
  showGroup.append(el("div", "pop-label", t.showGroup));
  const list = el("div", "tone-list");
  const showOpts: [keyof ShowFilter, string, string][] = [
    ["done", t.legendDone, t.showDone],
    ["doing", t.legendDoing, t.showDoing],
    ["todo", t.legendTodo, t.showTodo],
    ["overdue", t.legendOverdue, t.showOverdue],
    ["repeat", t.legendRepeat, t.showRepeat],
  ];
  for (const [key, label, aria] of showOpts) {
    const on = params.show[key];
    const row = el("div", `tone-row${on ? "" : " off"}`);
    row.dataset.tone = key;
    const dot = el("i", key === "repeat" ? "legend-dot kind-repeat" : `legend-dot tone-${key as Tone}`);
    const sw = el("button", `switch${on ? " on" : ""}`);
    sw.type = "button";
    sw.dataset.tone = key;
    sw.setAttribute("role", "switch");
    sw.setAttribute("aria-checked", String(on));
    sw.setAttribute("aria-label", aria);
    const track = el("span", "switch-track");
    track.append(el("i", "switch-knob"));
    sw.append(track);
    sw.addEventListener("click", () => {
      params = { ...params, show: { ...params.show, [key]: !params.show[key] } };
      commitParams();
    });
    row.append(dot, el("span", "tone-name", label), sw);
    list.append(row);
  }
  showGroup.append(list);
  pop.append(showGroup);

  return pop;
}

/** The toolbar: legend, drag/pan hint (desktop), today button and options button. */
function toolbarEl(model: Model, px: number, t: Text, narrow: boolean): HTMLElement {
  const bar = el("div", "toolbar");

  const legend = el("div", "legend");
  for (const [tone, label] of legendItems(t)) {
    const item = el("span", "legend-item");
    item.append(el("i", `legend-dot tone-${tone}`), document.createTextNode(label));
    legend.append(item);
  }
  bar.append(legend, el("span", "spacer"), el("span", "hint", t.hint));

  const todayBtn = el("button", "tb-btn today-btn", t.today);
  todayBtn.type = "button";
  todayBtn.addEventListener("click", () => {
    const wrap = app.querySelector<HTMLElement>(".chart-scroll");
    if (wrap) scrollToToday(wrap, model, px);
  });
  bar.append(todayBtn);

  const wrap = el("div", "params-wrap");
  const btn = el("button", `tb-btn params-btn${paramsOpen ? " on" : ""}`, t.params);
  btn.type = "button";
  btn.setAttribute("aria-expanded", String(paramsOpen));
  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    paramsOpen = !paramsOpen;
    void draw();
  });
  wrap.append(btn);
  if (paramsOpen) {
    if (narrow) {
      const backdrop = el("div", "sheet-backdrop");
      backdrop.addEventListener("click", (e) => {
        e.stopPropagation();
        paramsOpen = false;
        void draw();
      });
      wrap.append(backdrop);
    }
    wrap.append(paramsCard(t, narrow));
  }
  bar.append(wrap);
  return bar;
}

function emptyState(t: Text): HTMLElement {
  const box = el("div", "empty-box");
  const node = document.createElement("nt-empty");
  node.setAttribute("icon", "calendar-range");
  node.textContent = t.emptyTitle;
  node.append(el("span", "empty-sub", t.emptySub));
  box.append(node);
  return box;
}

/** Shown when the chart has no bars because every task is turned off in the options card. */
function filteredState(t: Text): HTMLElement {
  const box = el("div", "empty-box");
  const node = document.createElement("nt-empty");
  node.setAttribute("icon", "filter-variant");
  node.textContent = t.filteredTitle;
  node.append(el("span", "empty-sub", t.filteredSub));
  box.append(node);
  return box;
}

function noDue(tasks: Model["undated"], t: Text): HTMLElement | null {
  if (!tasks.length) return null;
  const section = el("section", "no-due");
  section.append(el("h2", "no-due-title", `${t.noDue} · ${tasks.length}`));
  const list = el("div", "no-due-list");
  for (const task of tasks) {
    const row = document.createElement("nt-task");
    row.setAttribute("task", task.id);
    list.append(row);
  }
  section.append(list);
  return section;
}

/** Desktop-only horizontal scrollbar under the chart: always visible when needed, draggable, themed. */
function xbarEl(t: Text): HTMLElement {
  const bar = el("div", "xbar");
  bar.setAttribute("role", "scrollbar");
  bar.setAttribute("aria-orientation", "horizontal");
  bar.setAttribute("aria-label", t.scrollbar);
  const track = el("div", "xbar-track");
  const thumb = el("div", "xbar-thumb");
  track.append(thumb);
  bar.append(track);
  return bar;
}

/** Keeps the custom scrollbar's thumb in sync and lets it drag / jump the chart. */
function bindXbar(board: HTMLElement, wrap: HTMLElement) {
  const bar = board.querySelector<HTMLElement>(".xbar");
  const track = bar?.querySelector<HTMLElement>(".xbar-track");
  const thumb = bar?.querySelector<HTMLElement>(".xbar-thumb");
  if (!bar || !track || !thumb) return;

  const maxScroll = () => Math.max(0, wrap.scrollWidth - wrap.clientWidth);
  const sync = () => {
    const max = maxScroll();
    wrap.classList.toggle("overflowing", max > 1);
    if (max <= 1) {
      bar.hidden = true;
      return;
    }
    bar.hidden = false;
    const tw = track.clientWidth;
    const thumbW = Math.max(36, Math.min(tw, Math.round((tw * wrap.clientWidth) / Math.max(1, wrap.scrollWidth))));
    thumb.style.width = `${thumbW}px`;
    const travel = Math.max(0, tw - thumbW);
    thumb.style.transform = `translateX(${travel * (wrap.scrollLeft / max)}px)`;
    bar.setAttribute("aria-valuemin", "0");
    bar.setAttribute("aria-valuemax", String(Math.round(max)));
    bar.setAttribute("aria-valuenow", String(Math.round(wrap.scrollLeft)));
  };

  wrap.addEventListener("scroll", sync, { passive: true });

  let dragging = false;
  let startX = 0;
  let startLeft = 0;
  thumb.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    dragging = true;
    startX = e.clientX;
    startLeft = wrap.scrollLeft;
    thumb.setPointerCapture(e.pointerId);
    thumb.classList.add("drag");
  });
  thumb.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    const max = maxScroll();
    const travel = track.clientWidth - thumb.offsetWidth;
    if (travel <= 0) return;
    wrap.scrollLeft = Math.min(max, Math.max(0, startLeft + ((e.clientX - startX) * max) / travel));
  });
  const end = (e: PointerEvent) => {
    if (!dragging) return;
    dragging = false;
    thumb.classList.remove("drag");
    try {
      thumb.releasePointerCapture(e.pointerId);
    } catch {
      // the pointer may already be gone
    }
  };
  thumb.addEventListener("pointerup", end);
  thumb.addEventListener("pointercancel", end);

  // Clicking the track jumps the thumb there (smoothly).
  track.addEventListener("pointerdown", (e) => {
    if (e.target === thumb) return;
    e.preventDefault();
    const rect = track.getBoundingClientRect();
    const thumbW = thumb.offsetWidth;
    const span = Math.max(1, rect.width - thumbW);
    const ratio = (e.clientX - rect.left - thumbW / 2) / span;
    const max = maxScroll();
    wrap.scrollTo({ left: Math.min(max, Math.max(0, ratio * max)), behavior: "smooth" });
  });

  sync();
}

/** Desktop: vertical wheel scrolls the timeline sideways; at the ends the page keeps scrolling. */
function bindWheel(wrap: HTMLElement) {
  wrap.addEventListener(
    "wheel",
    (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      const max = wrap.scrollWidth - wrap.clientWidth;
      if (max <= 1) return;
      if ((e.deltaY < 0 && wrap.scrollLeft <= 0) || (e.deltaY > 0 && wrap.scrollLeft >= max - 1)) return;
      e.preventDefault();
      wrap.scrollLeft = Math.min(max, Math.max(0, wrap.scrollLeft + e.deltaY));
    },
    { passive: false },
  );
}

/** Desktop: press and drag any empty part of the chart (ruler, band header, gaps) to pan sideways. */
function bindPan(wrap: HTMLElement) {
  wrap.addEventListener("pointerdown", (e) => {
    if (e.pointerType !== "mouse" || e.button !== 0) return;
    if ((e.target as HTMLElement).closest(".bar")) return;
    if (wrap.scrollWidth <= wrap.clientWidth + 1) return;
    e.preventDefault();
    const startX = e.clientX;
    const startLeft = wrap.scrollLeft;
    wrap.setPointerCapture(e.pointerId);
    wrap.classList.add("panning");
    const move = (ev: PointerEvent) => {
      wrap.scrollLeft = startLeft - (ev.clientX - startX);
    };
    const end = () => {
      wrap.removeEventListener("pointermove", move);
      wrap.removeEventListener("pointerup", end);
      wrap.removeEventListener("pointercancel", end);
      wrap.classList.remove("panning");
    };
    wrap.addEventListener("pointermove", move);
    wrap.addEventListener("pointerup", end);
    wrap.addEventListener("pointercancel", end);
  });
}

/** Place the scroll position: today on first draw, otherwise the same centre date as before. */
function positionScroll(wrap: HTMLElement, model: Model, px: number) {
  const viewW = Math.max(0, wrap.clientWidth);
  const centerDay = recentre || lastCenterDay === null ? model.today + 0.5 : lastCenterDay;
  const target = (centerDay - model.from) * px - viewW / 2;
  const max = Math.max(0, wrap.scrollWidth - wrap.clientWidth);
  wrap.scrollLeft = Math.min(max, Math.max(0, target));
  lastCenterDay = model.from + (wrap.scrollLeft + viewW / 2) / px;
  recentre = false;
}

/** Keep the last centre day fresh while the user scrolls, so a redraw or rotation stays put. */
function watchScroll(wrap: HTMLElement, model: Model, px: number) {
  wrap.addEventListener(
    "scroll",
    () => {
      lastCenterDay = model.from + (wrap.scrollLeft + wrap.clientWidth / 2) / px;
    },
    { passive: true },
  );
}

async function draw() {
  if (drawing) {
    pending = true;
    return;
  }
  drawing = true;
  try {
    const data = await nt.data();
    const context = nt.context;
    const t = text(context.language === "en" ? "en" : "zh");
    const narrow = context.layout === "narrow";
    app.dataset.layout = context.layout;
    app.dataset.scheme = context.theme.dark ? "dark" : "light";

    const model = buildModel(data, context.folder, {
      tick: params.tick,
      custom: params.custom,
      show: params.show,
      ungrouped: t.ungrouped,
    });

    const appW = Math.max(280, app.clientWidth || window.innerWidth - 24);
    // Board borders take 1px on each side.
    const avail = Math.max(160, appW - 2);
    const px = pxPerDay(model, avail, narrow);

    const sections: HTMLElement[] = [toolbarEl(model, px, t, narrow)];
    if (model.rows.length) {
      const board = el("div", "board");
      const wrap = el("div", "chart-scroll");
      wrap.append(timelineEl(model, px, t, narrow, avail));
      board.append(wrap);
      if (!narrow) board.append(xbarEl(t));
      sections.push(board);
    } else if (model.hidden > 0) {
      sections.push(filteredState(t));
    } else {
      sections.push(emptyState(t));
    }
    const undated = noDue(model.undated, t);
    if (undated) sections.push(undated);

    app.replaceChildren(...sections);

    const wrap = app.querySelector<HTMLElement>(".chart-scroll");
    if (wrap) {
      positionScroll(wrap, model, px);
      watchScroll(wrap, model, px);
      bindWheel(wrap);
      const board = app.querySelector<HTMLElement>(".board");
      if (board && !narrow) {
        bindXbar(board, wrap);
        bindPan(wrap);
      }
    }
    attachDrag(app, model, {
      px,
      from: model.from,
      narrow,
      t,
      barWidth: (title, days) => barWidth(title, days, px),
      refresh: () => void draw(),
    });
    watchDay();
  } finally {
    drawing = false;
    if (pending) {
      pending = false;
      void draw();
    }
  }
}

nt.on("data", () => void draw());
nt.on("context", () => void draw());

document.addEventListener("click", (e) => {
  if (!paramsOpen) return;
  // Scrolling the chart (drag thumb, click track) should not dismiss the options card.
  if ((e.target as HTMLElement | null)?.closest?.(".params-wrap, .xbar")) return;
  paramsOpen = false;
  void draw();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && paramsOpen) {
    paramsOpen = false;
    void draw();
  }
});

let lastToday = todayISO();
document.addEventListener("visibilitychange", () => {
  if (document.hidden) return;
  const iso = todayISO();
  if (iso !== lastToday) {
    lastToday = iso;
    void draw();
  }
});

// Redraw on resize and on phone rotation (portrait ↔ landscape); the chart keeps its centre date.
let resizeTimer = 0;
function scheduleDraw() {
  clearTimeout(resizeTimer);
  resizeTimer = window.setTimeout(() => void draw(), 120);
}
window.addEventListener("resize", scheduleDraw);
window.addEventListener("orientationchange", scheduleDraw);
if (typeof screen !== "undefined" && screen.orientation) {
  screen.orientation.addEventListener("change", scheduleDraw);
}

void loadParams().then((loaded) => {
  params = loaded;
  void draw();
});
