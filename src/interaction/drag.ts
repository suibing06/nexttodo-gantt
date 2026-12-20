import type { PluginOp } from "@nexttodo/plugin";
import type { Model, Row } from "../model.js";
import { dueAnchor } from "../model.js";
import { clockOf, isoOf } from "../date.js";
import type { Text } from "../i18n.js";
import { clearDragAbort, isPinching, setDragAbort } from "./gesture.js";

type Mode = "move" | "start" | "due";

export interface DragContext {
  px: number;
  /** Minutes at the plot's left edge (`model.from * 1440`). */
  baseMin: number;
  narrow: boolean;
  /** 15 minutes on the hourly scale, whole days otherwise. */
  snapMinutes: number;
  t: Text;
  onSelect: (taskId: string) => void;
  refresh: () => void;
}

interface Candidate {
  startMin: number;
  endMin: number;
  reason: string | null;
}

const short = (day: number) => isoOf(day).slice(5).replace("-", "/");
const TOUCH_SLOP = 6;

function candidate(mode: Mode, row: Row, deltaMin: number, t: Text): Candidate {
  const startMin = mode === "due" ? row.startMin : row.startMin + deltaMin;
  const endMin = mode === "start" ? row.endMin : row.endMin + deltaMin;
  const anchor = dueAnchor(endMin, Boolean(row.task.due?.time));
  const valid = anchor.minute === null ? startMin < endMin : startMin <= endMin;
  return valid ? { startMin, endMin, reason: null } : { startMin, endMin, reason: t.errStartAfterDue };
}

function rangeText(startMin: number, endMin: number, hadTime: boolean): string {
  const startDay = Math.floor(startMin / 1440);
  const startClock = startMin - startDay * 1440;
  const head = startClock === 0 ? short(startDay) : `${short(startDay)} ${clockOf(startClock)}`;
  const end = dueAnchor(endMin, hadTime);
  if (end.minute === null) return `${head}–${short(end.day)}`;
  const tail = end.day === startDay && startClock !== 0 ? clockOf(end.minute) : `${short(end.day)} ${clockOf(end.minute)}`;
  return `${head}–${tail}`;
}

/** Pointer dragging previews with a transform on the SVG bar; only release writes to NextTodo. */
export function attachDrag(app: HTMLElement, model: Model, ctx: DragContext) {
  const layer = app.querySelector<SVGGElement>(".bars-layer");
  if (!layer) return;
  const toPx = (absMin: number) => ((absMin - ctx.baseMin) / 1440) * ctx.px;

  const bars = Array.from(layer.querySelectorAll<SVGGElement>(".bar"));
  for (const bar of bars) {
    const row = model.rows.find((candidateRow) => candidateRow.task.id === bar.dataset.task);
    if (!row) continue;
    const baseX = Number(bar.getAttribute("data-x"));
    const baseY = Number(bar.getAttribute("data-y"));
    const baseW = Math.max(1, Number(bar.getAttribute("data-w")));

    bar.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      const touch = event.pointerType !== "mouse";
      if (touch && (!event.isPrimary || isPinching())) return;

      let mode: Mode = "move";
      if (ctx.narrow) {
        const rect = bar.getBoundingClientRect();
        const localX = event.clientX - rect.left;
        const zone = Math.min(24, rect.width / 3);
        if (localX <= zone) mode = "start";
        else if (localX >= rect.width - zone) mode = "due";
      } else {
        const target = event.target as Element;
        if (target.classList.contains("edge-l")) mode = "start";
        else if (target.classList.contains("edge-r")) mode = "due";
      }
      if (!touch) event.preventDefault();
      bar.setPointerCapture(event.pointerId);

      const x0 = event.clientX;
      const y0 = event.clientY;
      let started = !touch;
      // A long press on a bar arms a vertical drag toward the no-date zone; without it,
      // vertical swipes keep scrolling the page as before.
      let armed = false;
      const armTimer = touch ? window.setTimeout(() => {
        armed = true;
        bar.classList.add("armed");
      }, 300) : 0;
      let cancelled = false;
      let current: Candidate | null = null;
      let tip: HTMLElement | null = null;
      let overNoDue = false;
      // Once a touch drag is under way, block native vertical panning so a bar can be dropped
      // into the no-date zone below the chart. Short vertical swipes are aborted before this.
      const blockScroll = (e: TouchEvent) => {
        if (started) e.preventDefault();
      };
      if (touch) document.addEventListener("touchmove", blockScroll, { passive: false });

      const cleanup = () => {
        if (armTimer) window.clearTimeout(armTimer);
        bar.classList.remove("armed");
        bar.removeEventListener("pointermove", move);
        bar.removeEventListener("pointerup", finish);
        bar.removeEventListener("pointercancel", cancel);
        if (touch) document.removeEventListener("touchmove", blockScroll);
        tip?.remove();
        tip = null;
        bar.removeAttribute("transform");
        bar.classList.remove("dragging", "invalid");
        app.querySelector(".no-due")?.classList.remove("drop-target");
        delete bar.dataset.dragTransform;
        clearDragAbort(abort);
        try {
          bar.releasePointerCapture(event.pointerId);
        } catch {
          // pointer already gone
        }
      };

      const abort = () => {
        if (cancelled) return;
        cancelled = true;
        cleanup();
      };
      const cancel = () => {
        cancelled = true;
        cleanup();
      };

      const move = (pointerEvent: PointerEvent) => {
        if (cancelled) return;
        const dx = pointerEvent.clientX - x0;
        const dy = pointerEvent.clientY - y0;
        // Is the pointer over the "no date" zone below the chart? Dragging there clears the date.
        const zone = app.querySelector<HTMLElement>(".no-due");
        const zoneRect = zone?.getBoundingClientRect();
        overNoDue = Boolean(zoneRect && pointerEvent.clientX >= zoneRect.left &&
          pointerEvent.clientX <= zoneRect.right && pointerEvent.clientY >= zoneRect.top &&
          pointerEvent.clientY <= zoneRect.bottom);
        // On phones the list may sit just below the viewport: the bottom edge acts as a
        // drop target once the bar has been armed by a long press.
        if (!overNoDue && armed && pointerEvent.clientY >= window.innerHeight - 40) overNoDue = true;

        if (!started) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) < TOUCH_SLOP) return;
          // A vertical swipe normally scrolls the page; allow it only when it aims at the drop zone.
          if (Math.abs(dy) > Math.abs(dx) && !overNoDue && !armed) {
            abort();
            return;
          }
          started = true;
        }
        if (!tip) {
          tip = document.createElement("div");
          tip.className = "drag-tip";
          document.body.append(tip);
          bar.classList.add("dragging");
        }
        // Preview follows the pointer continuously; snapping only determines the range shown in the tip
        // and what gets committed on release.
        const rawDeltaMin = (dx / ctx.px) * 1440;
        const step = ctx.snapMinutes;
        const deltaMin = Math.round(rawDeltaMin / step) * step;
        current = candidate(mode, row, deltaMin, ctx.t);
        const previewStart = mode === "due" ? row.startMin : row.startMin + rawDeltaMin;
        const previewEnd = mode === "start" ? row.endMin : row.endMin + rawDeltaMin;
        const startPx = toPx(previewStart);
        const endPx = toPx(previewEnd);
        const width = Math.max(1, endPx - startPx);
        // The group sits at absolute content coordinates: translation must be the new left edge,
        // not the pointer delta. For a right-end resize the left edge stays put.
        const translateX = mode === "due" ? baseX : startPx;
        const scaleX = mode === "move" ? 1 : width / baseW;
        const transform = `translate(${translateX.toFixed(1)} ${baseY.toFixed(1)}) scale(${scaleX.toFixed(4)} 1)`;
        bar.setAttribute("transform", transform);
        bar.dataset.dragTransform = transform;
        bar.classList.toggle("invalid", !overNoDue && Boolean(current.reason));
        zone?.classList.toggle("drop-target", overNoDue);
        const range = rangeText(current.startMin, current.endMin, Boolean(row.task.due?.time));
        tip.textContent = overNoDue ? ctx.t.dropToNoDue : current.reason ? `${range} · ${current.reason}` : range;
        tip.classList.toggle("invalid", !overNoDue && Boolean(current.reason));
        tip.style.left = `${pointerEvent.clientX + 14}px`;
        tip.style.top = `${pointerEvent.clientY - 34}px`;
      };

      const finish = () => {
        const result = current;
        const clearDate = overNoDue && started;
        cleanup();
        if (clearDate) {
          void clearDue(row, ctx);
          return;
        }
        if (!started || !result || result.reason) {
          if (result?.reason) void nt.ui.toast(result.reason);
          else ctx.onSelect(row.task.id);
          return;
        }
        if (result.startMin === row.startMin && result.endMin === row.endMin) {
          ctx.onSelect(row.task.id);
          return;
        }
        void commit(row, result, mode, ctx);
      };

      setDragAbort(abort);
      bar.addEventListener("pointermove", move);
      bar.addEventListener("pointerup", finish);
      bar.addEventListener("pointercancel", cancel);
    });
  }
}

/** Drops a dated bar back into the "no date" zone: clear start and due in one write. */
async function clearDue(row: Row, ctx: DragContext) {
  const patch: Extract<PluginOp, { op: "task.update" }> = {
    op: "task.update", id: row.task.id, due: null, start: null, start_time: null,
  };
  try {
    await nt.apply([patch]);
    void nt.ui.toast(ctx.t.movedToNoDue(row.task.title));
    ctx.refresh();
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    void nt.ui.toast(ctx.t.errWrite(reason));
  }
}

async function commit(row: Row, next: Candidate, mode: Mode, ctx: DragContext) {
  const patch: Extract<PluginOp, { op: "task.update" }> = { op: "task.update", id: row.task.id };

  if (mode !== "due") {
    const day = Math.floor(next.startMin / 1440);
    const minute = next.startMin - day * 1440;
    patch.start = isoOf(day);
    patch.start_time = minute === 0 ? null : clockOf(minute);
  } else if (row.task.start !== null) {
    patch.start = isoOf(row.start);
  }

  if (mode !== "start") {
    const anchor = dueAnchor(next.endMin, Boolean(row.task.due?.time));
    const due: NonNullable<Row["task"]["due"]> = { ...row.task.due!, date: isoOf(anchor.day) };
    if (anchor.minute === null) delete due.time;
    else due.time = clockOf(anchor.minute);
    patch.due = due;
  }

  try {
    await nt.apply([patch]);
    void nt.ui.toast(ctx.t.rescheduled(rangeText(next.startMin, next.endMin, Boolean(row.task.due?.time))));
    ctx.refresh();
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    void nt.ui.toast(ctx.t.errWrite(reason));
    ctx.refresh();
  }
}
