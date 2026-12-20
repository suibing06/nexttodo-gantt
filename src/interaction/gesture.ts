/**
 * Touch gestures on the timeline: axis-locked horizontal pan with inertia, two-finger pinch
 * zoom around a fixed day, and cancelling a bar drag when a pinch starts. Mouse handling stays
 * in main.ts / drag.ts; this file only sees pointerType !== "mouse".
 */
import { FOCUS_PX_PER_DAY, anchorDay, zoomedPx } from "../zoom.js";

export interface TouchCallbacks {
  /** Day number at the timeline's left edge and current pixels per day. */
  fromDay: () => number;
  pxPerDay: () => number;
  /** Preview while fingers are down: scale around `anchorX` (content px from timeline left). */
  previewZoom: (factor: number, anchorX: number) => void;
  /** Once a pinch ends: final pixels per day and the day to keep under `localX`. */
  commitZoom: (px: number, anchor: { day: number; localX: number }) => void;
}

/** Movement before a touch decides its direction. */
const SLOP_PX = 8;
/** Per-millisecond decay of pan velocity (≈ e-fold in 330 ms). */
const FRICTION = 0.997;
/** Below this speed (px/ms) inertia stops; above the cap it is clamped. */
const MIN_VELOCITY = 0.02;
const MAX_VELOCITY = 4;

let abortDrag: (() => void) | null = null;
let pinching = false;
let inertiaFrame = 0;

/** Lets drag.ts register the drag in progress so a second finger can cancel it. */
export function setDragAbort(abort: () => void): void {
  abortDrag = abort;
}

export function clearDragAbort(abort: () => void): void {
  if (abortDrag === abort) abortDrag = null;
}

/** True while two fingers are pinching; bar drags ignore pointerdown in that moment. */
export function isPinching(): boolean {
  return pinching;
}

export function stopInertia(): void {
  if (inertiaFrame) cancelAnimationFrame(inertiaFrame);
  inertiaFrame = 0;
}

type Mode = "idle" | "candidate" | "pan" | "ignore" | "bar" | "pinch";

interface Sample {
  x: number;
  at: number;
}

export function attachTouch(wrap: HTMLElement, host: TouchCallbacks): void {
  stopInertia();
  pinching = false;

  const pointers = new Map<number, { x: number; y: number }>();
  let mode: Mode = "idle";
  let activeId = -1;
  let startX = 0;
  let startY = 0;
  let startScroll = 0;
  let samples: Sample[] = [];

  let pinch = {
    ids: [-1, -1] as [number, number],
    startPx: FOCUS_PX_PER_DAY,
    startDistance: 1,
    nextPx: FOCUS_PX_PER_DAY,
    anchorX: 0,
    anchorDay: 0,
    localX: 0,
  };
  function localOf(clientX: number): number {
    return clientX - wrap.getBoundingClientRect().left;
  }

  function releasePointer(id: number): void {
    try {
      wrap.releasePointerCapture(id);
    } catch {
      // the pointer is already gone
    }
  }

  function capturePointer(id: number): void {
    try {
      wrap.setPointerCapture(id);
    } catch {
      // synthetic tests may not expose the pointer
    }
  }

  function beginPinch(): void {
    abortDrag?.();
    abortDrag = null;
    mode = "pinch";
    pinching = true;
    stopInertia();
    wrap.classList.remove("panning");
    wrap.classList.add("pinching");
    const [first, second] = [...pointers.entries()].slice(0, 2);
    const px = host.pxPerDay();
    const centerClientX = (first[1].x + second[1].x) / 2;
    const localX = Math.max(0, Math.min(wrap.clientWidth, localOf(centerClientX)));
    const contentX = wrap.scrollLeft + localX;
    pinch = {
      ids: [first[0], second[0]],
      startPx: px,
      startDistance: Math.max(1, Math.hypot(first[1].x - second[1].x, first[1].y - second[1].y)),
      nextPx: px,
      anchorX: contentX,
      anchorDay: anchorDay(host.fromDay(), wrap.scrollLeft, localX, px),
      localX,
    };
    capturePointer(first[0]);
    capturePointer(second[0]);
    host.previewZoom(1, pinch.anchorX);
  }

  function finishPinch(): void {
    pinching = false;
    mode = "idle";
    wrap.classList.remove("pinching");
    releasePointer(pinch.ids[0]);
    releasePointer(pinch.ids[1]);
    const finalPx = pinch.nextPx;
    host.commitZoom(finalPx, { day: pinch.anchorDay, localX: pinch.localX });
  }

  function startInertia(): void {
    const now = performance.now();
    const recent = samples.filter((s) => now - s.at <= 100);
    if (recent.length < 2) return;
    const first = recent[0];
    const last = recent[recent.length - 1];
    const elapsed = last.at - first.at;
    if (elapsed <= 0) return;
    let velocity = Math.max(-MAX_VELOCITY, Math.min(MAX_VELOCITY, -(last.x - first.x) / elapsed));
    if (Math.abs(velocity) < MIN_VELOCITY) return;

    let previous = now;
    const step = (time: number) => {
      const dt = Math.min(40, Math.max(1, time - previous));
      previous = time;
      const max = Math.max(0, wrap.scrollWidth - wrap.clientWidth);
      const next = Math.min(max, Math.max(0, wrap.scrollLeft + velocity * dt));
      wrap.scrollLeft = next;
      velocity *= Math.pow(FRICTION, dt);
      if (next <= 0 || next >= max || Math.abs(velocity) < MIN_VELOCITY) {
        inertiaFrame = 0;
        return;
      }
      inertiaFrame = requestAnimationFrame(step);
    };
    inertiaFrame = requestAnimationFrame(step);
  }

  const onDown = (event: PointerEvent) => {
    if (event.pointerType === "mouse") return;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

    if (pointers.size === 1) {
      stopInertia();
      activeId = event.pointerId;
      const target = event.target as Element | null;
      if (target?.closest?.(".bar")) {
        mode = "bar";
        return;
      }
      mode = "candidate";
      startX = event.clientX;
      startY = event.clientY;
      startScroll = wrap.scrollLeft;
      samples = [{ x: event.clientX, at: performance.now() }];
      return;
    }
    if (pointers.size === 2 && mode !== "pinch") beginPinch();
  };

  const onMove = (event: PointerEvent) => {
    const record = pointers.get(event.pointerId);
    if (!record) return;
    record.x = event.clientX;
    record.y = event.clientY;

    if (mode === "candidate" && event.pointerId === activeId) {
      const dx = event.clientX - startX;
      const dy = event.clientY - startY;
      if (Math.hypot(dx, dy) < SLOP_PX) return;
      if (Math.abs(dx) <= Math.abs(dy)) {
        // Vertical: leave it to the browser so the page scrolls natively.
        mode = "ignore";
        return;
      }
      mode = "pan";
      wrap.classList.add("panning");
      capturePointer(event.pointerId);
    }

    if (mode === "pan" && event.pointerId === activeId) {
      wrap.scrollLeft = startScroll - (event.clientX - startX);
      samples.push({ x: event.clientX, at: performance.now() });
      if (samples.length > 6) samples.shift();
      return;
    }

    if (mode === "pinch") {
      const a = pointers.get(pinch.ids[0]);
      const b = pointers.get(pinch.ids[1]);
      if (!a || !b) return;
      const distance = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
      pinch.nextPx = zoomedPx(pinch.startPx, pinch.startDistance, distance);
      host.previewZoom(pinch.nextPx / pinch.startPx, pinch.anchorX);
    }
  };

  const finishPointer = (event: PointerEvent, cancelled: boolean) => {
    if (!pointers.has(event.pointerId)) return;
    pointers.delete(event.pointerId);

    if (mode === "pinch") {
      if (event.pointerId === pinch.ids[0] || event.pointerId === pinch.ids[1]) finishPinch();
      return;
    }
    if (event.pointerId !== activeId) return;

    if (mode === "pan") {
      wrap.classList.remove("panning");
      releasePointer(event.pointerId);
      if (!cancelled) startInertia();
    }
    mode = "idle";
    activeId = -1;
  };

  const onUp = (event: PointerEvent) => finishPointer(event, false);
  const onCancel = (event: PointerEvent) => finishPointer(event, true);

  wrap.addEventListener("pointerdown", onDown, { capture: true, passive: true });
  wrap.addEventListener("pointermove", onMove, { capture: true, passive: true });
  wrap.addEventListener("pointerup", onUp, { capture: true });
  wrap.addEventListener("pointercancel", onCancel, { capture: true });
}
