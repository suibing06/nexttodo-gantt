/** Continuous phone zoom and today-focus density. Pure maths: no DOM, no `nt`. */
export type ZoomTier = "hour" | "day" | "week" | "month";

/** Phone first open (auto time scale): a readable daily density centred on today. */
export const FOCUS_PX_PER_DAY = 32;
/** Pinch range in pixels per day: about a day per 20 px at the coarse end, 100 px per hour at the fine end. */
export const MIN_ZOOM_PX = 1.2;
export const MAX_ZOOM_PX = 2400;
/** Ruler tier switches at these densities; scaling in between is continuous. */
export const HOUR_TIER_MIN_PX = 240;
export const DAY_TIER_MIN_PX = 18;
export const WEEK_TIER_MIN_PX = 3.5;

export function clampZoomPx(px: number): number {
  if (!Number.isFinite(px)) return FOCUS_PX_PER_DAY;
  return Math.min(MAX_ZOOM_PX, Math.max(MIN_ZOOM_PX, px));
}

/** Pixel density to ruler tier: dense hours, dense days, medium weeks, sparse months. */
export function zoomTier(px: number): ZoomTier {
  if (px >= HOUR_TIER_MIN_PX) return "hour";
  if (px >= DAY_TIER_MIN_PX) return "day";
  if (px >= WEEK_TIER_MIN_PX) return "week";
  return "month";
}

/** New pixels per day from a pinch: start density times the finger-distance ratio, clamped. */
export function zoomedPx(startPx: number, startDistance: number, distance: number): number {
  if (!(startDistance > 0) || !(distance > 0)) return clampZoomPx(startPx);
  return clampZoomPx((startPx * distance) / startDistance);
}

/** Calendar day (fractional) under a viewport-local x, for keeping it still while zooming. */
export function anchorDay(from: number, scrollLeft: number, localX: number, px: number): number {
  return from + (scrollLeft + localX) / px;
}

/** Scroll offset that puts `day` at local x with `px` pixels per day. */
export function anchoredScrollLeft(day: number, from: number, px: number, localX: number): number {
  return (day - from) * px - localX;
}
