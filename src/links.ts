import type { PluginOp } from "@nexttodo/plugin";
import type { Model } from "./model.js";
import type { Text } from "./i18n.js";

export interface LinkContext {
  narrow: boolean;
  t: Text;
  refresh: () => void;
}

/** Would `before → after` close a cycle? Walk forward from `after` to see if `before` is reachable. */
export function makesCycle(before: string, after: string, model: Model): boolean {
  const edges = new Map<string, string[]>();
  for (const link of model.links) {
    const list = edges.get(link.dep.before) ?? [];
    list.push(link.dep.after);
    edges.set(link.dep.before, list);
  }
  const seen = new Set<string>();
  const stack = [after];
  while (stack.length) {
    const id = stack.pop()!;
    if (id === before) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    stack.push(...(edges.get(id) ?? []));
  }
  return false;
}

/** Rejections for a proposed link, checked in a fixed order. */
export function rejectLink(before: string, after: string, model: Model, t: Text): string | null {
  if (before === after) return t.errSelfLink;
  if (model.links.some((l) => l.dep.before === before && l.dep.after === after)) return t.errDuplicateLink;
  if (makesCycle(before, after, model)) return t.errCycle;
  return null;
}

async function commit(ops: PluginOp[], message: string, ctx: LinkContext) {
  try {
    await nt.apply(ops);
    void nt.ui.toast(message);
    ctx.refresh();
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e);
    void nt.ui.toast(ctx.t.errWrite(reason));
    ctx.refresh(); // a cross-folder dependency the scope forbids bounces back with the reason
  }
}

function barAt(x: number, y: number): string | null {
  return document.elementFromPoint(x, y)?.closest<HTMLElement>(".bar")?.dataset.task ?? null;
}

/** Wires the connect dot on each bar and clicking arrows to delete. Phones stay read-only. */
export function attachLinks(app: HTMLElement, model: Model, ctx: LinkContext) {
  if (ctx.narrow) return;
  const plot = app.querySelector<HTMLElement>(".plot");
  const svg = app.querySelector<SVGSVGElement>("svg.arrows");
  if (!plot || !svg) return;

  // Connect dots: drag from a bar's right end onto another bar's left side.
  for (const dot of Array.from(plot.querySelectorAll<HTMLElement>(".connect-dot"))) {
    const before = dot.dataset.task!;
    dot.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      dot.setPointerCapture(event.pointerId);

      const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
      line.setAttribute("class", "link-preview");
      svg.append(line);
      const rect = svg.getBoundingClientRect();
      line.setAttribute("x1", String(Number(dot.dataset.x) - rect.left));
      line.setAttribute("y1", String(Number(dot.dataset.y) - rect.top));

      const paint = (target: string | null) => {
        for (const b of Array.from(plot.querySelectorAll<HTMLElement>(".bar"))) b.classList.remove("link-target", "link-bad");
        if (!target || target === before) return;
        const bar = plot.querySelector<HTMLElement>(`.bar[data-task="${target}"]`);
        if (!bar) return;
        bar.classList.add(rejectLink(before, target, model, ctx.t) ? "link-bad" : "link-target");
      };

      const move = (e: PointerEvent) => {
        const r = svg.getBoundingClientRect();
        line.setAttribute("x2", String(e.clientX - r.left));
        line.setAttribute("y2", String(e.clientY - r.top));
        const target = barAt(e.clientX, e.clientY);
        line.classList.toggle("invalid", Boolean(target && rejectLink(before, target, model, ctx.t)));
        paint(target);
      };

      const finish = (e: PointerEvent) => {
        dot.removeEventListener("pointermove", move);
        dot.removeEventListener("pointerup", finish);
        dot.removeEventListener("pointercancel", cancel);
        line.remove();
        paint(null);
        const after = barAt(e.clientX, e.clientY);
        if (!after) return;
        const problem = rejectLink(before, after, model, ctx.t);
        if (problem) {
          void nt.ui.toast(problem);
          return;
        }
        const name = (id: string) => model.rows.find((r) => r.task.id === id)?.task.title ?? id;
        void commit([{ op: "dep.add", before, after }], ctx.t.linkCreated(name(before), name(after)), ctx);
      };

      const cancel = () => {
        dot.removeEventListener("pointermove", move);
        dot.removeEventListener("pointerup", finish);
        dot.removeEventListener("pointercancel", cancel);
        line.remove();
        paint(null);
      };

      dot.addEventListener("pointermove", move);
      dot.addEventListener("pointerup", finish);
      dot.addEventListener("pointercancel", cancel);
    });
  }

  // Arrows: click to delete after confirmation.
  for (const hit of Array.from(svg.querySelectorAll<SVGPathElement>(".arrow-hit"))) {
    const before = hit.dataset.before!;
    const after = hit.dataset.after!;
    hit.addEventListener("click", () => {
      const name = (id: string) => model.rows.find((r) => r.task.id === id)?.task.title ?? id;
      void nt.ui.confirm(ctx.t.confirmRemoveLink(name(before), name(after))).then((ok) => {
        if (!ok) return;
        void commit([{ op: "dep.remove", before, after }], ctx.t.linkRemoved(name(before), name(after)), ctx);
      });
    });
  }
}
