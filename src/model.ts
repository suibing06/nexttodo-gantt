import type { Data, Dependency, FolderId, Status, Task } from "@nexttodo/plugin";
import { dayOf, mondayOf, monthStartOf, nextMonthStartOf, todayNumber } from "./date.js";

export type Scale = "day" | "week" | "month";

/** A read-only row on the chart. Phase 2/3 will keep this stable as the drag/link target. */
export interface Row {
  task: Task & { status: Status };
  /** Inclusive day number of the left edge (task.start, or due − default span). */
  start: number;
  /** Inclusive day number of the right edge (due). */
  end: number;
  /** Fixed chart slot, never depends on the task. */
  tone: "ready" | "waiting" | "done" | "overdue";
  /** The task lives outside the folder the view is open on. */
  away: boolean;
}

export interface Link {
  dep: Dependency;
  from: Row;
  to: Row;
  /** Predecessor and successor are in different folders. */
  away: boolean;
}

export interface Model {
  rows: Row[];
  links: Link[];
  /** Tasks inside the folder/subtree that have no due date — listed below the chart. */
  undated: (Task & { status: Status })[];
  /** Inclusive viewport bounds as day numbers. */
  from: number;
  to: number;
  today: number;
}

/** Fixed status → chart slot. Same meaning always uses the same variable. */
export const TONE_VAR: Record<Row["tone"], string> = {
  ready: "var(--nt-chart-1)",
  waiting: "var(--nt-chart-2)",
  done: "var(--nt-chart-3)",
  overdue: "var(--nt-chart-5)",
};

/** A task with no start gets a bar this many days wide, ending on its due date. */
const DEFAULT_SPAN = 1;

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

/** Derived bar tone. Overdue wins over the base status so a late waiting task still reads as late. */
function toneOf(task: Task & { status: Status }, today: number): Row["tone"] {
  if (task.status === "done" || task.status === "dropped") return "done";
  if (task.due && dayOf(task.due.date) < today && task.status !== "paused") return "overdue";
  if (task.status === "waiting" || task.status === "paused") return "waiting";
  return "ready";
}

/** Rows are ordered by start, then end, then title — a stable project order. */
function compareRows(a: Row, b: Row): number {
  return a.start - b.start || a.end - b.end || a.task.title.localeCompare(b.task.title);
}

/** Scale decides how much breathing room the viewport gets around the data. */
function viewport(rows: Row[], today: number, scale: Scale): { from: number; to: number } {
  if (!rows.length) {
    // A sensible empty window: the current week (or month) with a little context.
    return scale === "month"
      ? { from: monthStartOf(today), to: nextMonthStartOf(today) - 1 }
      : { from: mondayOf(today) - 7, to: mondayOf(today) + 13 };
  }
  let min = today;
  let max = today;
  for (const r of rows) {
    if (r.start < min) min = r.start;
    if (r.end > max) max = r.end;
  }
  const pad = scale === "day" ? 2 : 7;
  if (scale === "month") {
    return { from: monthStartOf(min - pad), to: nextMonthStartOf(max + pad) - 1 };
  }
  return { from: mondayOf(min - pad), to: mondayOf(max + pad) + 6 };
}

/** Builds everything the view needs from one `nt.data()` snapshot. */
export function buildModel(data: Data, folder: FolderId | undefined, scale: Scale): Model {
  const today = todayNumber();
  const scope = folder ? subtree(data.folders, folder) : null;
  const inside = (t: Task) => !scope || (t.folder_id !== null && scope.has(t.folder_id));

  const rows: Row[] = [];
  const undated: (Task & { status: Status })[] = [];

  for (const task of data.tasks) {
    if (!inside(task)) continue;
    if (!task.due) {
      undated.push(task);
      continue;
    }
    // Recurring tasks carry only the current occurrence in `due.date`; we draw that one bar.
    const end = dayOf(task.due.date);
    const start = task.start ? dayOf(task.start) : end - (DEFAULT_SPAN - 1);
    rows.push({
      task,
      start: start <= end ? start : end,
      end,
      tone: toneOf(task, today),
      away: Boolean(folder && task.folder_id !== folder),
    });
  }
  rows.sort(compareRows);
  undated.sort((a, b) => a.title.localeCompare(b.title));

  const byId = new Map(rows.map((r) => [r.task.id, r]));
  const links: Link[] = [];
  for (const dep of data.dependencies) {
    const from = byId.get(dep.before);
    const to = byId.get(dep.after);
    if (!from || !to) continue; // an end that is undated or out of scope has no bar to draw
    links.push({ dep, from, to, away: from.task.folder_id !== to.task.folder_id });
  }

  const { from, to } = viewport(rows, today, scale);
  return { rows, links, undated, from, to, today };
}

/**
 * A page of the model for rendering. Large folders must not push every row into the DOM;
 * the viewport still spans all rows, so the timeline never jumps as pages grow.
 */
export function pageModel(model: Model, count: number): { view: Model; more: number } {
  if (count >= model.rows.length + model.undated.length) return { view: model, more: 0 };
  const rows = model.rows.slice(0, count);
  const undated = model.undated.slice(0, Math.max(0, count - rows.length));
  const ids = new Set(rows.map((r) => r.task.id));
  const links = model.links.filter((l) => ids.has(l.dep.before) && ids.has(l.dep.after));
  return {
    view: { ...model, rows, undated, links },
    more: model.rows.length + model.undated.length - rows.length - undated.length,
  };
}
