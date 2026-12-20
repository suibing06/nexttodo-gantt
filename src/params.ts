import type { ShowFilter, TickChoice } from "./model.js";
import { clampEvery } from "./model.js";
import type { ToneTheme } from "./colors.js";

/** Chart parameters the user can tune in the options card; kept across sessions. */
export type RowSize = "compact" | "normal" | "roomy";

export interface Params {
  tick: TickChoice;
  /** Days between ticks when tick is "custom". */
  custom: number;
  row: RowSize;
  /** Which tasks the chart draws: each status on its own, plus repeating tasks. */
  show: ShowFilter;
  /** Whether the four status colours follow the user's theme: auto detects a chosen theme. */
  toneTheme: ToneTheme;
  /** Show the "no date" section listing tasks without a due date; on by default. */
  showNoDue: boolean;
}

/** Row pitch in pixels for each height preset (bar height = pitch − 10). */
export const ROW_H: Record<RowSize, number> = { compact: 26, normal: 32, roomy: 40 };
/** Phones keep bars at least 28 px tall: 38/44/52 → bars 28/34/42. */
export const NARROW_ROW_H: Record<RowSize, number> = { compact: 38, normal: 44, roomy: 52 };

export function rowHeight(size: RowSize, narrow: boolean): number {
  return (narrow ? NARROW_ROW_H : ROW_H)[size];
}

export const SHOW_DEFAULT: ShowFilter = { done: true, doing: true, todo: true, overdue: true, repeat: true };

export const PARAMS_DEFAULT: Params = {
  tick: "auto",
  custom: 7,
  row: "normal",
  show: SHOW_DEFAULT,
  toneTheme: "classic",
  showNoDue: true,
};

const KEY = "gantt-params";
const TICKS: TickChoice[] = ["auto", "hour", "day", "week", "month", "year", "custom"];
const ROWS: RowSize[] = ["compact", "normal", "roomy"];
const TONE_THEMES: ToneTheme[] = ["auto", "follow", "classic"];

const flag = (v: unknown, fallback: boolean): boolean => (typeof v === "boolean" ? v : fallback);

/** Anything saved earlier is untrusted: keep only known values, fall back per field. */
function normalize(saved: unknown): Params {
  const s = (saved !== null && typeof saved === "object" ? saved : {}) as Partial<Omit<Params, "show">> & {
    showDone?: unknown;
    show?: unknown;
  };
  // Saves from before the per-status switches only had `showDone`; carry it into the new filter.
  const legacyDone = flag(s.showDone, SHOW_DEFAULT.done);
  const show = (s.show !== null && typeof s.show === "object" ? s.show : {}) as Partial<ShowFilter>;
  return {
    tick: TICKS.includes(s.tick as TickChoice) ? (s.tick as TickChoice) : PARAMS_DEFAULT.tick,
    custom: typeof s.custom === "number" ? clampEvery(s.custom) : PARAMS_DEFAULT.custom,
    row: ROWS.includes(s.row as RowSize) ? (s.row as RowSize) : PARAMS_DEFAULT.row,
    toneTheme: TONE_THEMES.includes(s.toneTheme as ToneTheme)
      ? (s.toneTheme as ToneTheme)
      : PARAMS_DEFAULT.toneTheme,
    showNoDue: flag(s.showNoDue, PARAMS_DEFAULT.showNoDue),
    show: {
      done: flag(show.done, legacyDone),
      doing: flag(show.doing, SHOW_DEFAULT.doing),
      todo: flag(show.todo, SHOW_DEFAULT.todo),
      overdue: flag(show.overdue, SHOW_DEFAULT.overdue),
      repeat: flag(show.repeat, SHOW_DEFAULT.repeat),
    },
  };
}

/** A fresh copy of the defaults (never share the nested `show` map). */
export function defaultParams(): Params {
  return { ...PARAMS_DEFAULT, show: { ...SHOW_DEFAULT } };
}

/** Load saved parameters, normalising each field. Falls back to defaults on any error. */
export async function loadParams(): Promise<Params> {
  try {
    return normalize(await nt.storage.get(KEY));
  } catch {
    return defaultParams();
  }
}

export async function saveParams(params: Params): Promise<void> {
  try {
    await nt.storage.set(KEY, { ...params, show: { ...params.show } });
  } catch {
    // The change still applies for this session; only persistence failed.
  }
}
