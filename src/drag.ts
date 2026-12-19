import type { PluginOp } from "@nexttodo/plugin";
import type { Model, Row } from "./model.js";
import { isoOf } from "./date.js";
import type { Text } from "./i18n.js";

type Mode = "move" | "start" | "due";

export interface DragContext {
  /** Pixels per day on the current chart. */
  px: number;
  /** Day number of the plot's left edge. */
  from: number;
  /** Phones stay read-only: no drag handlers, no edge grips. */
  narrow: boolean;
  t: Text;
  /** Rendered width of a bar spanning `days` days — widened when its label needs more room. */
  barWidth: (title: string, days: number) => number;
  refresh: () => void;
}

interface Candidate {
  start: number;
  end: number;
  reason: string | null;
}

const short = (day: number) => isoOf(day).slice(5).replace("-", "/");

/** A task's start can never pass its due date; that is the only rule a drag must keep. */
function candidate(mode: Mode, row: Row, delta: number, t: Text): Candidate {
  const start = mode === "due" ? row.start : row.start + delta;
  const end = mode === "start" ? row.end : row.end + delta;
  if (start > end) return { start, end, reason: t.errStartAfterDue };
  return { start, end, reason: null };
}

/** Wires pointer dragging on the bars of the timeline plot. */
export function attachDrag(app: HTMLElement, model: Model, ctx: DragContext) {
  if (ctx.narrow) return;
  const plot = app.querySelector<HTMLElement>(".plot");
  if (!plot) return;

  for (const bar of Array.from(plot.querySelectorAll<HTMLElement>(".bar"))) {
    const row = model.rows.find((r) => r.task.id === bar.dataset.task);
    if (!row) continue;
    // Touch dragging must never fight the page: only desktop bars take the pointer exclusively.
    bar.style.touchAction = "none";

    bar.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      let mode: Mode = "move";
      const target = event.target as HTMLElement;
      if (target.classList.contains("edge-l")) mode = "start";
      else if (target.classList.contains("edge-r")) mode = "due";
      event.preventDefault();
      bar.setPointerCapture(event.pointerId);

      const x0 = event.clientX;
      let current: Candidate | null = null;
      const ghost = document.createElement("div");
      ghost.className = "drag-ghost";
      plot.append(ghost);
      const tip = document.createElement("div");
      tip.className = "drag-tip";
      document.body.append(tip);

      const move = (e: PointerEvent) => {
        // Every drag snaps to whole calendar days.
        const delta = Math.round((e.clientX - x0) / ctx.px);
        current = candidate(mode, row, delta, ctx.t);
        bar.classList.add("dragging");
        ghost.style.left = `${(current.start - ctx.from) * ctx.px}px`;
        ghost.style.top = bar.style.top;
        ghost.style.height = bar.style.height;
        ghost.style.width = `${ctx.barWidth(row.task.title, current.end - current.start + 1)}px`;
        ghost.classList.toggle("invalid", Boolean(current.reason));
        tip.textContent = current.reason
          ? `${short(current.start)}–${short(current.end)} · ${current.reason}`
          : `${short(current.start)}–${short(current.end)}`;
        tip.classList.toggle("invalid", Boolean(current.reason));
        tip.style.left = `${e.clientX + 14}px`;
        tip.style.top = `${e.clientY - 34}px`;
      };

      const finish = () => {
        bar.removeEventListener("pointermove", move);
        bar.removeEventListener("pointerup", finish);
        bar.removeEventListener("pointercancel", cancel);
        ghost.remove();
        tip.remove();
        bar.classList.remove("dragging");
        if (!current || current.reason) {
          if (current?.reason) void nt.ui.toast(current.reason);
          return; // snap back: nothing was written
        }
        if (current.start === row.start && current.end === row.end) return;
        void commit(row, current, mode, ctx);
      };

      const cancel = () => {
        bar.removeEventListener("pointermove", move);
        bar.removeEventListener("pointerup", finish);
        bar.removeEventListener("pointercancel", cancel);
        ghost.remove();
        tip.remove();
        bar.classList.remove("dragging");
      };

      bar.addEventListener("pointermove", move);
      bar.addEventListener("pointerup", finish);
      bar.addEventListener("pointercancel", cancel);
    });
  }
}

async function commit(row: Row, next: Candidate, mode: Mode, ctx: DragContext) {
  const op: PluginOp = {
    op: "task.update",
    id: row.task.id,
    // A task that had no start keeps none when only its right end is dragged.
    ...(row.task.start !== null || mode !== "due" ? { start: isoOf(next.start) } : {}),
    // Keep time, reminders and repeat: only the calendar day changes.
    ...(mode !== "start" ? { due: { ...row.task.due!, date: isoOf(next.end) } } : {}),
  };
  const ops: PluginOp[] = [op];
  try {
    await nt.apply(ops);
    void nt.ui.toast(ctx.t.rescheduled(isoOf(next.start).slice(5), isoOf(next.end).slice(5)));
    ctx.refresh();
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e);
    void nt.ui.toast(ctx.t.errWrite(reason));
    ctx.refresh();
  }
}
