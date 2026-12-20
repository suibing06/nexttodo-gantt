import type { Data, FolderColor, FolderId, Status, Task } from "@nexttodo/plugin";
import {
  dayOf,
  mondayOf,
  monthStartOf,
  nextMonthStartOf,
  nextYearStartOf,
  parseClock,
  todayNumber,
  yearStartOf,
} from "./date.js";

/** Bar tone: what the task is doing right now. Each tone has one fixed pastel colour. */
export type Tone = "done" | "doing" | "todo" | "overdue";

/** How often the top ruler gets a tick. */
export type TickStep = "hour" | "day" | "week" | "month" | "year" | "custom";
export type TickChoice = "auto" | TickStep;

/** Which bars the chart draws: one switch per tone, plus repeating tasks as a whole. */
export interface ShowFilter {
  done: boolean;
  doing: boolean;
  todo: boolean;
  overdue: boolean;
  /** Repeating tasks (drawn as their current occurrence). */
  repeat: boolean;
}

/** One task on the chart, drawn as a single bar on its own row. */
export interface Row {
  task: Task & { status: Status };
  /** Inclusive day number of the left edge (task.start, or due itself when it has none). */
  start: number;
  /** Inclusive day number of the right edge (due). */
  end: number;
  /** Exact left edge: minutes since 1970-01-01 00:00 (task.start + start_time, or the due day's 00:00 without a start). */
  startMin: number;
  /** Exact right edge, exclusive: due day + due.time, or the end of the due day when it has no time. */
  endMin: number;
  tone: Tone;
  /** Whether the task repeats (its bar is the current occurrence). */
  repeats: boolean;
}

/** The calendar day and clock time a bar's right edge (exclusive minutes) means for a due with/without a time. */
export interface DueAnchor {
  day: number;
  /** Minutes since midnight, or null when the due covers the whole day. */
  minute: number | null;
}

/** Whole-day dues end at the next midnight (exclusive), which belongs to the previous day; timed dues keep their clock. */
export function dueAnchor(endMin: number, hadTime: boolean): DueAnchor {
  if (!hadTime && endMin % 1440 === 0) return { day: endMin / 1440 - 1, minute: null };
  const day = Math.floor(endMin / 1440);
  return { day, minute: endMin - day * 1440 };
}

/** A band groups the tasks of one folder (or the folder-less ones); each task is one row. */
export interface Band {
  key: string;
  name: string;
  /** The folder's own colour (preset name or custom hex), or null for ungrouped / uncoloured folders. */
  color: FolderColor | null;
  rows: Row[];
}

export interface Model {
  bands: Band[];
  rows: Row[];
  /** Tasks in scope with no due date — listed below the chart. */
  undated: (Task & { status: Status })[];
  /** Tasks in scope left out by the show switches (status or repeating). */
  hidden: number;
  /** Inclusive viewport bounds as day numbers. */
  from: number;
  to: number;
  today: number;
  step: TickStep;
  /** Days between ticks when `step` is "custom" (1 otherwise). */
  every: number;
}

export interface BuildOptions {
  tick: TickChoice;
  /** Custom interval in days, used when `tick` is "custom". */
  custom: number;
  /** One switch per status, plus one for repeating tasks. */
  show: ShowFilter;
  /** Localized name for tasks that have no folder. */
  ungrouped: string;
}

type FolderRow = Data["folders"][number];
export const NONE = "__none";

/** Status → tone. Overdue wins over the base state; a paused task is never chased as late. */
export function toneOf(task: Task & { status: Status }, today: number): Tone {
  if (task.status === "done" || task.status === "dropped") return "done";
  if (task.due && dayOf(task.due.date) < today && task.status !== "paused") return "overdue";
  if (task.status === "ready") return "doing";
  return "todo";
}

/** Which ruler step "auto" picks for a span: fine ticks for short plans, coarse for long ones. */
export function autoStep(span: number): Exclude<TickStep, "hour"> {
  if (span <= 14) return "day";
  if (span <= 70) return "week";
  if (span <= 400) return "month";
  return "year";
}

/** Clamp a custom interval to a whole number of days the ruler can actually draw. */
export function clampEvery(n: number): number {
  if (!Number.isFinite(n)) return 7;
  return Math.min(365, Math.max(1, Math.round(n)));
}

/** All folders at or below `root`, by id. */
function subtree(folders: Data["folders"], root: FolderId): Set<FolderId> {
  const ids = new Set<FolderId>([root]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const f of folders) {
      if (f.parent_id && ids.has(f.parent_id) && !ids.has(f.id)) {
        ids.add(f.id);
        grew = true;
      }
    }
  }
  return ids;
}

/** Depth-first preorder rank of every folder (roots and orphans first, in data order). */
function folderOrder(folders: Data["folders"]): Map<FolderId, number> {
  const ids = new Set(folders.map((f) => f.id));
  const children = new Map<FolderId | null, FolderRow[]>();
  for (const f of folders) {
    const parent = f.parent_id !== null && ids.has(f.parent_id) ? f.parent_id : null;
    const list = children.get(parent);
    if (list) list.push(f);
    else children.set(parent, [f]);
  }
  const order = new Map<FolderId, number>();
  let i = 0;
  const walk = (parent: FolderId | null) => {
    for (const f of children.get(parent) ?? []) {
      order.set(f.id, i++);
      walk(f.id);
    }
  };
  walk(null);
  return order;
}

/** Rows read like a cascading plan: earliest start first, then shorter, then by title. */
function compareRows(a: Row, b: Row): number {
  return (
    a.start - b.start ||
    a.end - b.end ||
    a.startMin - b.startMin ||
    a.endMin - b.endMin ||
    a.task.title.localeCompare(b.task.title)
  );
}

/** Build everything the view needs from one `nt.data()` snapshot. */
export function buildModel(data: Data, folder: FolderId | undefined, opts: BuildOptions): Model {
  const today = todayNumber();
  const scope = folder ? subtree(data.folders, folder) : null;
  const order = folderOrder(data.folders);
  const names = new Map<FolderId, string>(data.folders.map((f) => [f.id, f.name]));
  const colors = new Map<FolderId, FolderColor | null>(data.folders.map((f) => [f.id, f.color ?? null]));

  const groups = new Map<string, Row[]>();
  const undated: (Task & { status: Status })[] = [];
  let hidden = 0;

  for (const task of data.tasks) {
    if (scope && !(task.folder_id !== null && scope.has(task.folder_id))) continue;
    const repeats = Boolean(task.due?.repeat);
    // Every switch is independent: a repeating task also has a status and needs both on.
    if (repeats && !opts.show.repeat) {
      hidden++;
      continue;
    }
    const tone = toneOf(task, today);
    if (!opts.show[tone]) {
      hidden++;
      continue;
    }
    // Recurring tasks carry only the current occurrence in `due.date`; we draw that one bar.
    if (!task.due) {
      undated.push(task);
      continue;
    }
    const end = dayOf(task.due.date);
    const start = task.start ? Math.min(dayOf(task.start), end) : end;
    // Times on the task make the bar exact: start_time (or 00:00) to due.time (or the end of the due day).
    const dueMinute = task.due.time ? parseClock(task.due.time) : null;
    const endMin = dueMinute === null ? (end + 1) * 1440 : end * 1440 + dueMinute;
    const rawStartMin = task.start
      ? dayOf(task.start) * 1440 + (task.start_time ? parseClock(task.start_time) : 0)
      : end * 1440;
    const startMin = Math.min(rawStartMin, endMin);
    const key = task.folder_id ?? NONE;
    const row: Row = { task, start, end, startMin, endMin, tone, repeats };
    const list = groups.get(key);
    if (list) list.push(row);
    else groups.set(key, [row]);
  }
  undated.sort((a, b) => a.title.localeCompare(b.title));

  const rank = (key: string) => (key === NONE ? Number.POSITIVE_INFINITY : order.get(key) ?? Number.POSITIVE_INFINITY);
  const bands: Band[] = [...groups.entries()]
    .map(([key, rows]) => ({
      key,
      name: key === NONE ? opts.ungrouped : names.get(key) ?? opts.ungrouped,
      color: key === NONE ? null : colors.get(key as FolderId) ?? null,
      rows: rows.sort(compareRows),
    }))
    .sort((a, b) => rank(a.key) - rank(b.key));

  const rows = bands.flatMap((b) => b.rows);
  // The viewport always contains today so the today line is never off the chart.
  let min = today;
  let max = today;
  for (const r of rows) {
    if (r.start < min) min = r.start;
    if (r.end > max) max = r.end;
  }

  const span = max - min + 1;
  const step: TickStep = opts.tick === "auto" ? autoStep(span) : opts.tick;
  const every = step === "custom" ? clampEvery(opts.custom) : 1;
  let from: number;
  let to: number;
  if (step === "hour") {
    // Hourly view only needs a day of breathing room either side; weeks of padding would make the canvas huge.
    from = min - 1;
    to = max + 1;
  } else if (step === "day" || step === "week") {
    from = mondayOf(min - 2);
    to = mondayOf(max + 3) + 6;
  } else if (step === "month") {
    from = monthStartOf(min - 4);
    to = nextMonthStartOf(max + 4) - 1;
  } else if (step === "year") {
    from = yearStartOf(min);
    to = nextYearStartOf(max) - 1;
  } else {
    // Custom ticks land on multiples of `every` days since 1970-01-01, so they stay still while scrolling.
    from = Math.floor((min - 3) / every) * every;
    to = Math.ceil((max + 3) / every) * every - 1;
  }
  return { bands, rows, undated, from, to, today, step, every, hidden };
}

/** Ruler tick days for a day-and-coarser range and scale: every day, every Monday, each 1st of month, each Jan 1, or every N days. */
export function tickDaysIn(step: Exclude<TickStep, "hour">, from: number, to: number, every: number): number[] {
  const days: number[] = [];
  if (step === "day") {
    for (let d = from; d <= to; d++) days.push(d);
  } else if (step === "week") {
    const firstMonday = mondayOf(from);
    const first = firstMonday < from ? firstMonday + 7 : firstMonday;
    for (let d = first; d <= to; d += 7) days.push(d);
  } else if (step === "month") {
    let d = monthStartOf(from);
    if (d < from) d = nextMonthStartOf(from);
    for (; d <= to; d = nextMonthStartOf(d)) days.push(d);
  } else if (step === "year") {
    let d = yearStartOf(from);
    if (d < from) d = nextYearStartOf(from);
    for (; d <= to; d = nextYearStartOf(d)) days.push(d);
  } else {
    let d = Math.ceil(from / every) * every;
    for (; d <= to; d += every) days.push(d);
  }
  return days;
}

/** Ruler tick days of the model's own scale (the hourly scale has its own slot ticks, not day ticks). */
export function tickDays(model: Model): number[] {
  return model.step === "hour" ? [] : tickDaysIn(model.step, model.from, model.to, model.every);
}
