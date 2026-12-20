/**
 * Weekend / holiday / make-up-day marks for the timeline.
 * Holiday and workday data always comes from NextTodo's own calendar API (`nt.dates.day`, API 1.2+):
 * no lunar tables, no region tables and no made-up names live in this plugin.
 */
import type { CalendarDay } from "@nexttodo/plugin";
import { dayOf, weekdayOf } from "./date.js";

export type DayKind = "weekend" | "holiday" | "work" | "normal";

export interface DayMark {
  kind: DayKind;
  /** Holiday name from the calendar API; null when the API gave none. */
  name: string | null;
}

const cache = new Map<string, DayMark>();

/** True when this client exposes the calendar API (1.2+); checked before every call. */
export function calendarSupported(): boolean {
  return typeof nt !== "undefined" && !!nt.dates && typeof nt.dates.day === "function";
}

/** Called when the data changes: the account's holiday region may have changed. */
export function clearCalendarCache(): void {
  cache.clear();
}

/** One calendar day: weekends come from the weekday, off/work days and names from `nt.dates.day`. */
export async function loadDayMark(iso: string): Promise<DayMark> {
  const hit = cache.get(iso);
  if (hit) return hit;

  const weekday = weekdayOf(dayOf(iso));
  const weekend = weekday === 0 || weekday === 6;
  let info: CalendarDay | null = null;
  if (calendarSupported()) {
    try {
      info = (await nt.dates.day(iso)) ?? null;
    } catch {
      // An unavailable calendar for a single day must not break the chart; keep the weekday mark.
      info = null;
    }
  }

  let kind: DayKind = weekend ? "weekend" : "normal";
  let name: string | null = null;
  if (info?.holiday === "work") {
    // Make-up work wins even on a Saturday/Sunday: it is not an ordinary weekend.
    kind = "work";
  } else if (info?.holiday === "off") {
    kind = "holiday";
    name = info.holidayName?.trim() || info.festival?.trim() || null;
  }

  const mark: DayMark = { kind, name };
  cache.set(iso, mark);
  return mark;
}
