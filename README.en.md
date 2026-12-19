# Gantt Chart

[简体中文](README.md)

A gantt with a time ruler on top and no separate side column: lay out a folder on a timeline, one named status bar per task, and drag a bar to reschedule. In any folder, switch to "Gantt Chart" next to List and Graph; the "Gantt Chart" entry in the desktop sidebar or phone bottom bar shows all folders, including the root.

![Light overview: time ruler on top, folder bands and named pastel status bars](screenshots/01-overview-zh-light.png)

The ruler stays on top, two lines per tick: a date (`12-21`) and its ISO week (`W52`); in daily mode the second line is the weekday, monthly shows month over year, yearly shows the year. Today is marked by a small flag in the ruler's upper lane and a full-height accent line through the plot. Folder bands alternate very pale blue and violet, with the folder name pinned at the left edge while the timeline scrolls.

A bar spans from start to due date, as wide as its days; the task name sits inside the bar, and short bars widen so their name still fits (then the right edge is no longer exact — hover shows the real dates, e.g. `2026-12-21 → 2026-12-27`). Bars follow status: **done** (green), **in progress** (amber), **not started** (blue), **overdue** (red). A repeating task draws its current occurrence, and its tooltip says so.

## Chart options

"Options" opens a card whose settings stay on this device. It is a popover on computers and a bottom sheet on phones (backdrop; tap outside or × to close; the title bar sticks while the sheet scrolls so × stays reachable), so it is never cut off by the screen edge.

| Option | Choices | Effect |
|---|---|---|
| Time scale | Auto / Daily / Weekly / Monthly / Yearly / Custom | Auto picks by span: ≤14 days daily, ≤70 weekly, ≤400 monthly, longer yearly. Custom sets a tick every 1–365 days (− / + or type it) |
| Row height | Compact / Normal / Roomy | Row pitch 26 / 32 / 40 px (bar height 16 / 22 / 30) |
| Show | Done / In progress / Not started / Overdue / Repeating, each on or off | Five independent switches: off draws none of that kind and mutes its row. Dropped tasks count as done. Repeating tasks are their own kind: off hides all of them; when on they still obey the status switches (an overdue repeating task needs both Overdue and Repeating on). Repeating is marked with a hollow ring instead of a tone dot |

![Options card: six time scales, three row heights and five show switches (four statuses plus repeating)](screenshots/03-options-zh.png)

## Using it

- **Reschedule on a computer**: drag a bar to move start and due together; drag its ends to change only the start or only the due date (small grips appear on hover). The change is written back to NextTodo on drop and can be undone in one step; a start later than the due date snaps back with a message.
- **Scroll sideways on a computer**: desktop keeps a readable density (44 px/day daily, 28 weekly, 6 monthly, 1.6 yearly) and overflows instead of squeezing. Three ways to move: the themed scrollbar under the chart (drag the thumb or click the track); the mouse wheel over the chart scrolls sideways and hands back to the page at the ends; press and drag any empty space in the chart to pan. The scrollbar hides when the plan fits.
- **On a phone**: read-only; swiping still scrolls horizontally even when the finger starts on a bar, and names stay inside the bars. Options open as a bottom sheet.
- **Phone landscape**: rotating redraws the chart and keeps the ruler on top; a weekly plan that needs sideways scrolling in portrait often fits whole in landscape.
- Tasks with no due date are listed under "No date" below the chart and follow the same show switches.
- When all five kinds are switched off, the chart area says nothing matches the filter and points to Options, instead of falsely claiming nothing is scheduled.
- Every colour is mixed from NextTodo theme variables, so light/dark, theme colours and language all follow; every string exists in Chinese and English.

## Development

You need Node.js 22.12 or later. With `npm install` done, `npm run build` makes `dist/plugin.zip`; install it in NextTodo under Settings → Plugins → Add plugin → Install from file. For live changes use `npm run dev` and turn on Developer mode in Settings → Plugins.

| Command | What it does |
|---|---|
| `npm run dev` | Rebuilds on change for NextTodo's developer mode |
| `npm run build` | Type-checks and makes `dist/plugin.zip` |
| `npm run check -- --strict` | Strict check against the community list's rules |
| `npm test` | Builds, then runs browser tests against the mock host (ruler and bar geometry, drag, six scales, five show switches and migration of old saves, desktop scrollbar/wheel/pan, phone portrait/landscape/rotation) |

`dev/` holds mock data and scripts for local browser testing; it is not packaged.

## Known limits

- A bar shows a task's current start and due dates; future occurrences of repeating tasks are not drawn (the current one is, and the Repeating switch can hide them all).
- Whether a date change applies to one occurrence or all later ones is decided by NextTodo when the change is saved.
- A bar shorter than its name grows to hold the label, so its right edge is approximate then; the tooltip still shows the real dates.
- Custom ticks land every N days counting from 1970-01-01 — a fixed interval, not aligned to Mondays (pick Weekly for Monday ticks).
- When a tick label does not fit, some labels are skipped; grid lines still follow the chosen interval.
- Phones are read-only (no drag to reschedule); dependencies are not drawn here — use the folder page's Graph view for them.
