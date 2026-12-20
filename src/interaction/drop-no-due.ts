/**
 * Drag an undated task from the "no date" list onto the timeline to give it a due date.
 * Desktop: press and drag. Phone: long-press ~300 ms to arm, then drag (vertical swipes
 * still scroll the page until armed). Drop writes once on release via `nt.apply`.
 */
import type { PluginOp } from "@nexttodo/plugin";
import type { Model } from "../model.js";
import { NONE } from "../model.js";
import { clockOf, isoOf } from "../date.js";
import type { Text } from "../i18n.js";

export interface DropContext {
  model: Model;
  px: number;
  /** Minutes at the timeline's left edge (`model.from * 1440`). */
  baseMin: number;
  /** 1440 on day/week/month scales, 15 on the hourly scale. */
  snapMinutes: number;
  t: Text;
  refresh: () => void;
}

const LONG_PRESS_MS = 300;
const SLOP_PX = 10;

/** Short human label for the drop target, used in the toast. */
function dropLabel(day: number, minute: number): string {
  const short = isoOf(day).slice(5).replace("-", "/");
  return minute === 0 ? short : `${short} ${clockOf(minute)}`;
}

export function attachNoDueDrop(app: HTMLElement, ctx: DropContext): void {
  const rows = app.querySelectorAll<HTMLElement>(".no-due-task");
  for (const row of rows) {
    const taskId = row.dataset.task;
    if (!taskId) continue;
    const task = ctx.model.undated.find((item) => item.id === taskId);
    if (!task) continue;
    row.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      const touch = event.pointerType !== "mouse";
      const startX = event.clientX;
      const startY = event.clientY;
      let armed = !touch;
      let moved = false;
      let timer = 0;
      let ghost: HTMLElement | null = null;
      let floating: HTMLElement | null = null;
      let lastTarget: { day: number; minute: number; folder: string | null | undefined } | null = null;

      const arm = () => {
        if (armed) return;
        armed = true;
        row.classList.add("armed");
      };
      const blockScroll = (e: TouchEvent) => {
        if (armed) e.preventDefault();
      };
      document.addEventListener("touchmove", blockScroll, { passive: false });

      const clearVisuals = () => {
        ghost?.remove();
        floating?.remove();
        ghost = null;
        floating = null;
        row.classList.remove("armed", "dragging");
      };

      const finish = () => {
        window.clearTimeout(timer);
        document.removeEventListener("touchmove", blockScroll);
        document.removeEventListener("pointermove", onMove);
        document.removeEventListener("pointerup", onUp);
        document.removeEventListener("pointercancel", onCancel);
        clearVisuals();
      };

      const onMove = (e: PointerEvent) => {
        const dx = e.clientX - startX;
        const dy = e.clientY - startY;
        if (!armed) {
          if (Math.hypot(dx, dy) > SLOP_PX) onCancel(); // let the page scroll
          return;
        }
        if (!moved && Math.hypot(dx, dy) <= SLOP_PX) return;
        moved = true;
        row.classList.add("dragging");

        const plot = app.querySelector<HTMLElement>(".plot");
        const timeline = app.querySelector<HTMLElement>(".timeline");
        if (!plot || !timeline) {
          lastTarget = null;
          ghost?.remove();
          ghost = null;
          return;
        }
        const plotRect = plot.getBoundingClientRect();
        const timelineRect = timeline.getBoundingClientRect();
        const inside = e.clientX >= plotRect.left && e.clientX <= plotRect.right &&
          e.clientY >= plotRect.top && e.clientY <= plotRect.bottom;
        if (!inside) {
          lastTarget = null;
          ghost?.remove();
          ghost = null;
          return;
        }

        // Horizontal position → day / minute, snapped to whole days or 15 minutes.
        const contentX = Math.max(0, e.clientX - timelineRect.left);
        const rawMin = ctx.baseMin + (contentX / ctx.px) * 1440;
        const step = ctx.snapMinutes;
        const snapped = Math.round(rawMin / step) * step;
        const day = Math.floor(snapped / 1440);
        const minute = snapped - day * 1440;

        // Vertical position → which folder band the pointer is over.
        const y = e.clientY - plotRect.top;
        let folder: string | null | undefined;
        const bands = [...plot.querySelectorAll<HTMLElement>(".band-bg")];
        const index = bands.findIndex((band) => {
          const top = parseFloat(band.style.top) || 0;
          const height = parseFloat(band.style.height) || 0;
          return y >= top && y < top + height;
        });
        if (index >= 0) {
          const key = ctx.model.bands[index]?.key;
          folder = key === undefined || key === NONE ? null : key;
        }
        lastTarget = { day, minute, folder };

        // Ghost: a one-slot bar at the target, inside the plot's content coordinates.
        const left = ((day * 1440 + minute - ctx.baseMin) * ctx.px) / 1440;
        const width = Math.max(4, (step * ctx.px) / 1440);
        if (!ghost) {
          ghost = document.createElement("div");
          ghost.className = "drop-ghost";
          plot.append(ghost);
        }
        ghost.style.left = `${left}px`;
        ghost.style.width = `${width}px`;
        ghost.style.top = index >= 0 ? `${(parseFloat(bands[index].style.top) || 0) + 24}px` : "24px";
        ghost.style.height = "22px";
      };

      const onUp = async (e: PointerEvent) => {
        if (armed && moved) onMove(e);
        const target = lastTarget;
        finish();
        if (!target) return;
        const due: { date: string; time?: string } = { date: isoOf(target.day) };
        if (target.minute !== 0) due.time = clockOf(target.minute);
        const patch: Extract<PluginOp, { op: "task.update" }> = {
          op: "task.update", id: taskId, due,
        };
        if (target.folder !== undefined) patch.folder_id = target.folder;
        try {
          await nt.apply([patch]);
          void nt.ui.toast(ctx.t.dropScheduled(dropLabel(target.day, target.minute)));
          ctx.refresh();
        } catch (error) {
          void nt.ui.toast(error instanceof Error ? error.message : String(error));
        }
      };

      const onCancel = () => {
        finish();
      };

      if (!armed) timer = window.setTimeout(arm, LONG_PRESS_MS);
      document.addEventListener("pointermove", onMove);
      document.addEventListener("pointerup", onUp);
      document.addEventListener("pointercancel", onCancel);
    });
  }
}
