/**
 * Calendar-day math. A "day" is an integer count of UTC midnights, so a difference is always a
 * whole number of calendar days: no milliseconds, no daylight-saving or timezone drift.
 * "Today" however comes from the device's local clock, never toISOString() (UTC).
 */

const DAY = 86_400_000;

const pad = (n: number) => String(n).padStart(2, "0");

/** `YYYY-MM-DD` → integer day number. Pure calendar conversion, independent of the local zone. */
export function dayOf(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / DAY);
}

/** Integer day number → `YYYY-MM-DD`. */
export function isoOf(day: number): string {
  const d = new Date(day * DAY);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** Today on this device as `YYYY-MM-DD`, from local fields. */
export function todayISO(): string {
  const now = new Date();
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function todayNumber(): number {
  return dayOf(todayISO());
}

/** 1-based day of the year (Jan 1 is 1); Feb 1 is 32 in a common year. */
export function dayOfYear(day: number): number {
  const d = new Date(day * DAY);
  return day - Date.UTC(d.getUTCFullYear(), 0, 1) / DAY + 1;
}

/** 0 = Sunday … 6 = Saturday. */
export function weekdayOf(day: number): number {
  return new Date(day * DAY).getUTCDay();
}

/** The Monday of the week containing `day`, using Monday-based weeks. */
export function mondayOf(day: number): number {
  return day - ((weekdayOf(day) + 6) % 7);
}

/** The first day of the month containing `day`. */
export function monthStartOf(day: number): number {
  const d = new Date(day * DAY);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / DAY;
}

/** The first day of the month after the one containing `day`. */
export function nextMonthStartOf(day: number): number {
  const d = new Date(day * DAY);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) / DAY;
}

/** The first day of the year containing `day`. */
export function yearStartOf(day: number): number {
  const d = new Date(day * DAY);
  return Date.UTC(d.getUTCFullYear(), 0, 1) / DAY;
}

/** The first day of the year after the one containing `day`. */
export function nextYearStartOf(day: number): number {
  const d = new Date(day * DAY);
  return Date.UTC(d.getUTCFullYear() + 1, 0, 1) / DAY;
}

/** ISO-8601 week number (1–53): the week with the year's first Thursday is week 1. */
export function isoWeek(day: number): number {
  const d = new Date(day * DAY);
  const t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  const sinceMonday = (d.getUTCDay() + 6) % 7;
  const thursday = t + (3 - sinceMonday) * DAY;
  const yearStart = Date.UTC(new Date(thursday).getUTCFullYear(), 0, 1);
  return Math.floor((thursday - yearStart) / (7 * DAY)) + 1;
}

export function addDays(day: number, n: number): number {
  return day + n;
}

/** `HH:MM` → minutes since midnight; absent or malformed reads as the start of the day (0). */
export function parseClock(time?: string): number {
  if (!time) return 0;
  const match = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  if (!match) return 0;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h > 23 || m > 59) return 0;
  return h * 60 + m;
}

/** Minutes since midnight (0–1439) → `HH:MM`, zero-padded. */
export function clockOf(minutes: number): string {
  const m = Math.min(1439, Math.max(0, Math.round(minutes)));
  return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
}

/** Inclusive day count from `from` to `to`. */
export function spanDays(from: number, to: number): number {
  return to - from + 1;
}
