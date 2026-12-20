import type { Data } from "@nexttodo/plugin";
import type { TickStep } from "./model.js";
import { buildModel, type Model } from "./model.js";
import { text, type Text } from "./i18n.js";
import { todayISO } from "./date.js";
import { calendarSupported, clearCalendarCache } from "./calendar.js";
import { buildDepGraph, type DepGraph } from "./dependencies.js";
import { resolveTone } from "./colors.js";
import { defaultParams, loadParams, saveParams, type Params } from "./params.js";
import { FOCUS_PX_PER_DAY, anchoredScrollLeft, clampZoomPx, zoomTier } from "./zoom.js";
import { createOptionsCard } from "./settings.js";
import { createChart } from "./render/index.js";
import { barWidthPx } from "./render/svg.js";
import { watchAxis } from "./render/axis.js";
import { attachDrag } from "./interaction/drag.js";
import { attachTouch } from "./interaction/gesture.js";
import { attachSelection } from "./interaction/select.js";
import { attachNoDueDrop } from "./interaction/drop-no-due.js";
import "./style.css";

const app = document.querySelector<HTMLElement>("#app")!;

let params: Params = defaultParams();
let paramsOpen = false;
let drawing = false;
let pending = false;
let recentre = true;
let midnight = 0;
let lastCenterDay: number | null = null;
let lastData: Data | null = null;
let phoneZoom: number | null = null;
let pendingAnchor: { day: number; localX: number } | null = null;
let paintedScale = { from: 0, px: FOCUS_PX_PER_DAY };
let warnedCalendar = false;
let selectedTask: string | null = null;
let viewportAbort = new AbortController();

const MAX_PX = 56;
const HOUR_SNAP_MINUTES = 15;
const HOUR_LEAD = 44;
const MIN_PX_WIDE: Record<Exclude<TickStep, "custom">, number> = {
  hour: 80 * 24, day: 44, week: 28, month: 6, year: 1.6,
};
const MIN_PX_NARROW: Record<Exclude<TickStep, "custom">, number> = {
  hour: 80 * 24, day: 34, week: 13, month: 2.6, year: 0.7,
};

function minPx(step: TickStep, every: number, narrow: boolean): number {
  if (step === "custom") {
    return narrow ? Math.min(44, Math.max(0.7, 50 / every)) : Math.min(MAX_PX, Math.max(1.6, 70 / every));
  }
  return (narrow ? MIN_PX_NARROW : MIN_PX_WIDE)[step];
}

function pxPerDay(model: Model, avail: number, narrow: boolean): number {
  const span = model.to - model.from + 1;
  return Math.max(minPx(model.step, model.every, narrow), Math.min(avail / span, MAX_PX));
}

function fontFamily(): string {
  return getComputedStyle(app).fontFamily || "sans-serif";
}

function watchDay() {
  const now = new Date();
  clearTimeout(midnight);
  midnight = window.setTimeout(
    () => void draw(),
    new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() - now.getTime() + 50,
  );
}

function scrollToToday(wrap: HTMLElement, model: Model, px: number, hourView: boolean) {
  if (hourView) {
    const target = Math.max(0, (model.today - model.from) * px - HOUR_LEAD);
    lastCenterDay = model.today + (HOUR_LEAD + wrap.clientWidth / 2) / px;
    wrap.scrollTo({ left: target, behavior: "smooth" });
    return;
  }
  const target = Math.max(0, (model.today - model.from + 0.5) * px - wrap.clientWidth / 2);
  lastCenterDay = model.today + 0.5;
  wrap.scrollTo({ left: target, behavior: "smooth" });
}

function commitParams(next: Params) {
  params = next;
  void saveParams(params);
  if (nt.context.layout === "narrow") {
    phoneZoom = null;
    recentre = true;
  }
  void draw();
}

function legendItems(t: Text): [string, string][] {
  return [
    ["done", t.legendDone], ["doing", t.legendDoing], ["todo", t.legendTodo], ["overdue", t.legendOverdue],
  ];
}

function emptyState(t: Text, filtered: boolean): HTMLElement {
  const box = document.createElement("div");
  box.className = "empty-box";
  const node = document.createElement("nt-empty");
  node.setAttribute("icon", filtered ? "filter-variant" : "calendar-range");
  node.textContent = filtered ? t.filteredTitle : t.emptyTitle;
  const sub = document.createElement("span");
  sub.className = "empty-sub";
  sub.textContent = filtered ? t.filteredSub : t.emptySub;
  node.append(sub);
  box.append(node);
  return box;
}

function noDue(tasks: Model["undated"], t: Text): HTMLElement | null {
  if (!tasks.length) return null;
  const section = document.createElement("section");
  section.className = "no-due";
  const heading = document.createElement("h2");
  heading.className = "no-due-title";
  heading.textContent = `${t.noDue} · ${tasks.length}`;
  const list = document.createElement("div");
  list.className = "no-due-list";
  const hint = document.createElement("p");
  hint.className = "no-due-hint";
  hint.textContent = t.noDueHint;
  for (const task of tasks) {
    const row = document.createElement("nt-task");
    row.className = "no-due-task";
    row.setAttribute("task", task.id);
    row.setAttribute("data-task", task.id);
    row.setAttribute("tabindex", "0");
    list.append(row);
  }
  section.append(heading, hint, list);
  return section;
}

function toolbarEl(model: Model, px: number, t: Text, narrow: boolean, hourView: boolean, depGraph: DepGraph): HTMLElement {
  const bar = document.createElement("div");
  bar.className = "toolbar";
  const legend = document.createElement("div");
  legend.className = "legend";
  for (const [tone, label] of legendItems(t)) {
    const item = document.createElement("span");
    item.className = "legend-item";
    const dot = document.createElement("i");
    dot.className = `legend-dot tone-${tone}`;
    item.append(dot, document.createTextNode(label));
    legend.append(item);
  }
  const spacer = document.createElement("span");
  spacer.className = "spacer";
  const hint = document.createElement("span");
  hint.className = "hint";
  hint.textContent = t.hint;
  const touchHint = document.createElement("span");
  touchHint.className = "hint touch-hint";
  touchHint.textContent = t.hintTouch;
  bar.append(legend, spacer, hint, touchHint);

  const depHint = document.createElement("span");
  depHint.className = "dep-hint";
  if (depGraph.hiddenByDensity && !selectedTask) depHint.textContent = t.depDenseHint;
  else if (depGraph.truncated && selectedTask) depHint.textContent = t.depTruncatedHint;
  if (depHint.textContent) bar.append(depHint);

  const todayButton = document.createElement("button");
  todayButton.className = "tb-btn today-btn";
  todayButton.type = "button";
  todayButton.textContent = t.today;
  todayButton.addEventListener("click", () => {
    const wrap = app.querySelector<HTMLElement>(".chart-scroll");
    if (wrap) scrollToToday(wrap, model, px, hourView);
  });
  bar.append(todayButton);

  const optionsWrap = document.createElement("div");
  optionsWrap.className = "params-wrap";
  const optionsButton = document.createElement("button");
  optionsButton.className = `tb-btn params-btn${paramsOpen ? " on" : ""}`;
  optionsButton.type = "button";
  optionsButton.textContent = t.params;
  optionsButton.setAttribute("aria-expanded", String(paramsOpen));
  optionsButton.addEventListener("click", (event) => {
    event.stopPropagation();
    paramsOpen = !paramsOpen;
    void draw();
  });
  optionsWrap.append(optionsButton);
  if (paramsOpen) {
    if (narrow) {
      const backdrop = document.createElement("div");
      backdrop.className = "sheet-backdrop";
      backdrop.addEventListener("click", (event) => {
        event.stopPropagation();
        paramsOpen = false;
        void draw();
      });
      optionsWrap.append(backdrop);
    }
    optionsWrap.append(createOptionsCard(params, t, narrow, {
      onChange: commitParams,
      onClose: () => {
        paramsOpen = false;
        void draw();
      },
    }));
  }
  bar.append(optionsWrap);
  return bar;
}

function xbarEl(t: Text): HTMLElement {
  const bar = document.createElement("div");
  bar.className = "xbar";
  bar.setAttribute("role", "scrollbar");
  bar.setAttribute("aria-orientation", "horizontal");
  bar.setAttribute("aria-label", t.scrollbar);
  const track = document.createElement("div");
  track.className = "xbar-track";
  const thumb = document.createElement("div");
  thumb.className = "xbar-thumb";
  track.append(thumb);
  bar.append(track);
  return bar;
}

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
    const trackW = track.clientWidth;
    const thumbW = Math.max(36, Math.min(trackW, Math.round((trackW * wrap.clientWidth) / Math.max(1, wrap.scrollWidth))));
    thumb.style.width = `${thumbW}px`;
    const travel = Math.max(0, trackW - thumbW);
    thumb.style.transform = `translateX(${travel * (wrap.scrollLeft / max)}px)`;
    bar.setAttribute("aria-valuemin", "0");
    bar.setAttribute("aria-valuemax", String(Math.round(max)));
    bar.setAttribute("aria-valuenow", String(Math.round(wrap.scrollLeft)));
  };
  wrap.addEventListener("scroll", sync, { passive: true });
  let dragging = false;
  let startX = 0;
  let startLeft = 0;
  thumb.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    dragging = true;
    startX = event.clientX;
    startLeft = wrap.scrollLeft;
    thumb.setPointerCapture(event.pointerId);
    thumb.classList.add("drag");
  });
  thumb.addEventListener("pointermove", (event) => {
    if (!dragging) return;
    const max = maxScroll();
    const travel = track.clientWidth - thumb.offsetWidth;
    if (travel <= 0) return;
    wrap.scrollLeft = Math.min(max, Math.max(0, startLeft + ((event.clientX - startX) * max) / travel));
  });
  const end = (event: PointerEvent) => {
    if (!dragging) return;
    dragging = false;
    thumb.classList.remove("drag");
    try {
      thumb.releasePointerCapture(event.pointerId);
    } catch {
      // pointer already gone
    }
  };
  thumb.addEventListener("pointerup", end);
  thumb.addEventListener("pointercancel", end);
  track.addEventListener("pointerdown", (event) => {
    if (event.target === thumb) return;
    event.preventDefault();
    const rect = track.getBoundingClientRect();
    const thumbW = thumb.offsetWidth;
    const span = Math.max(1, rect.width - thumbW);
    const ratio = (event.clientX - rect.left - thumbW / 2) / span;
    const max = maxScroll();
    wrap.scrollTo({ left: Math.min(max, Math.max(0, ratio * max)), behavior: "smooth" });
  });
  sync();
}

function bindWheel(wrap: HTMLElement) {
  wrap.addEventListener("wheel", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
    const max = wrap.scrollWidth - wrap.clientWidth;
    if (max <= 1) return;
    if ((event.deltaY < 0 && wrap.scrollLeft <= 0) || (event.deltaY > 0 && wrap.scrollLeft >= max - 1)) return;
    event.preventDefault();
    wrap.scrollLeft = Math.min(max, Math.max(0, wrap.scrollLeft + event.deltaY));
  }, { passive: false });
}

function bindPan(wrap: HTMLElement) {
  wrap.addEventListener("pointerdown", (event) => {
    if (event.pointerType !== "mouse" || event.button !== 0) return;
    if ((event.target as Element).closest(".bar")) return;
    if (wrap.scrollWidth <= wrap.clientWidth + 1) return;
    event.preventDefault();
    const startX = event.clientX;
    const startLeft = wrap.scrollLeft;
    wrap.setPointerCapture(event.pointerId);
    wrap.classList.add("panning");
    const move = (moveEvent: PointerEvent) => {
      wrap.scrollLeft = startLeft - (moveEvent.clientX - startX);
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

function positionScroll(wrap: HTMLElement, model: Model, px: number, hourView: boolean) {
  const viewW = Math.max(0, wrap.clientWidth);
  const max = Math.max(0, wrap.scrollWidth - wrap.clientWidth);
  if (pendingAnchor) {
    const anchor = pendingAnchor;
    pendingAnchor = null;
    wrap.scrollLeft = Math.min(max, Math.max(0, anchoredScrollLeft(anchor.day, model.from, px, anchor.localX)));
    lastCenterDay = model.from + (wrap.scrollLeft + viewW / 2) / px;
    recentre = false;
    return;
  }
  const first = recentre || lastCenterDay === null;
  const day = first ? model.today : lastCenterDay!;
  const target = hourView
    ? first ? (day - model.from) * px - HOUR_LEAD : (day - model.from) * px - viewW / 2
    : (day - model.from + (first ? 0.5 : 0)) * px - viewW / 2;
  wrap.scrollLeft = Math.min(max, Math.max(0, target));
  lastCenterDay = model.from + (wrap.scrollLeft + viewW / 2) / px;
  recentre = false;
}

function watchScroll(wrap: HTMLElement, model: Model, px: number) {
  wrap.addEventListener("scroll", () => {
    lastCenterDay = model.from + (wrap.scrollLeft + wrap.clientWidth / 2) / px;
  }, { passive: true });
}

function previewZoom(factor: number, anchorX: number) {
  const wrap = app.querySelector<HTMLElement>(".chart-scroll");
  const timeline = wrap?.querySelector<HTMLElement>(".timeline");
  if (!wrap || !timeline) return;
  wrap.classList.add("pinching");
  timeline.style.transformOrigin = `${anchorX}px 0px`;
  timeline.style.transform = `scaleX(${factor})`;
}

function commitZoom(px: number, anchor: { day: number; localX: number }) {
  phoneZoom = clampZoomPx(px);
  pendingAnchor = anchor;
  recentre = false;
  paint();
}

function paint() {
  const data = lastData;
  if (!data) return;
  const context = nt.context;
  const t = text(context.language === "en" ? "en" : "zh");
  const narrow = context.layout === "narrow";
  if (!calendarSupported() && !warnedCalendar) {
    warnedCalendar = true;
    void nt.ui.toast(t.calendarUnsupported);
  }
  app.dataset.layout = context.layout;
  app.dataset.scheme = context.theme.dark ? "dark" : "light";
  app.dataset.toneMode = resolveTone(params.toneTheme, data, context.theme.base);

  const model = buildModel(data, context.folder, {
    tick: params.tick, custom: params.custom, show: params.show, ungrouped: t.ungrouped,
  });
  const depGraph = buildDepGraph(model.rows, data.dependencies, selectedTask);
  const appW = Math.max(280, app.clientWidth || window.innerWidth - 24);
  const avail = Math.max(160, appW - 2);
  const focusMode = narrow && params.tick === "auto" && phoneZoom === null;
  const px = narrow ? (phoneZoom ?? (focusMode ? FOCUS_PX_PER_DAY : pxPerDay(model, avail, narrow))) : pxPerDay(model, avail, narrow);
  const rulerStep: TickStep = narrow && (focusMode || phoneZoom !== null) ? zoomTier(px) : model.step;
  const hourView = rulerStep === "hour";
  paintedScale = { from: model.from, px };
  const family = fontFamily();

  const chart = createChart({
    model, px, t, narrow, avail, rulerStep, depGraph, selected: selectedTask, params, fontFamily: family,
    barWidth: (title, naturalPx) => barWidthPx(title, naturalPx, narrow, family),
  });

  const sections: HTMLElement[] = [toolbarEl(model, px, t, narrow, hourView, depGraph)];
  if (model.rows.length) {
    const board = document.createElement("div");
    board.className = "board";
    const wrap = document.createElement("div");
    wrap.className = "chart-scroll";
    wrap.append(chart.element);
    board.append(wrap);
    if (!narrow) board.append(xbarEl(t));
    sections.push(board);
  } else {
    sections.push(emptyState(t, model.hidden > 0));
  }
  const undated = params.showNoDue ? noDue(model.undated, t) : null;
  if (undated) sections.push(undated);
  app.replaceChildren(...sections);

  viewportAbort.abort();
  viewportAbort = new AbortController();
  const wrap = app.querySelector<HTMLElement>(".chart-scroll");
  if (wrap) {
    positionScroll(wrap, model, px, hourView);
    watchAxis(wrap, chart.axis, model, px, t, chart.geometry, family);
    watchScroll(wrap, model, px);
    bindWheel(wrap);
    const board = app.querySelector<HTMLElement>(".board");
    if (board && !narrow) {
      bindXbar(board, wrap);
      bindPan(wrap);
    }
    attachTouch(wrap, {
      fromDay: () => paintedScale.from,
      pxPerDay: () => paintedScale.px,
      previewZoom,
      commitZoom,
    });
  }
  const refreshViewport = () => chart.updateViewport();
  window.addEventListener("scroll", refreshViewport, { passive: true, signal: viewportAbort.signal });
  window.addEventListener("resize", refreshViewport, { passive: true, signal: viewportAbort.signal });
  refreshViewport();

  attachDrag(app, model, {
    px,
    baseMin: model.from * 1440,
    narrow,
    snapMinutes: hourView ? HOUR_SNAP_MINUTES : 1440,
    t,
    onSelect: (id) => {
      selectedTask = id;
      void draw();
    },
    refresh: () => void draw(),
  });
  attachNoDueDrop(app, {
    model, px, baseMin: model.from * 1440,
    snapMinutes: hourView ? HOUR_SNAP_MINUTES : 1440,
    t, refresh: () => void draw(),
  });
  watchDay();
}

async function draw() {
  if (drawing) {
    pending = true;
    return;
  }
  drawing = true;
  try {
    lastData = await nt.data();
    paint();
  } finally {
    drawing = false;
    if (pending) {
      pending = false;
      void draw();
    }
  }
}

nt.on("data", () => {
  clearCalendarCache();
  void draw();
});
nt.on("context", () => void draw());

attachSelection(
  () => selectedTask,
  (id) => {
    selectedTask = id;
    void draw();
  },
);

document.addEventListener("click", (event) => {
  if (!paramsOpen) return;
  if ((event.target as Element | null)?.closest?.(".params-wrap, .xbar")) return;
  paramsOpen = false;
  void draw();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && paramsOpen) {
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
