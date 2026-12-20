# Gantt Chart

[简体中文](README.md)

A gantt with a time ruler on top and no separate side column: lay out a folder on a timeline, one named status bar per task, and drag a bar to reschedule. In any folder, switch to "Gantt Chart" next to List and Graph; the "Gantt Chart" entry in the desktop sidebar or phone bottom bar shows all folders, including the root.

![Light overview: time ruler on top, folder bands and named pastel status bars](screenshots/01-overview-zh-light.png)

The ruler stays on top, two lines per tick: a date (`12-21`) and its ISO week (`W52`); in daily mode the second line is the weekday, monthly shows month over year, yearly shows the year. In **Hourly** mode every tick is one hour: the first line reads `09:00-10:00`, `10:00-11:00`, …, `23:00-24:00`, and the first slot of each day (`00:00-01:00`) carries the date and weekday on the second line (`12-20 Sun`). Today is marked by a small flag in the ruler's upper lane and a full-height accent line through the plot (at today's midnight in Hourly mode). Folder bands alternate very pale blue and violet, with the folder name pinned at the left edge while the timeline scrolls.

Calendar tints sit over the bands: **weekends** are pale grey, **statutory holidays** pale red with the holiday name in the ruler, and **make-up workdays** grey with a hatch and a small "Work" marker — never treated as an ordinary weekend. Off/work days and names always come from NextTodo's own calendar API `nt.dates.day`, using the account's holiday region; no lunar or holiday table is bundled here. Weekends come from the calendar weekday. This needs a NextTodo that supports **API 1.2**; older clients show the weekend tint only and receive one notice. Day tints are skipped on scales where a day is under 6 px (e.g. monthly/yearly).

Task dependencies come straight from `nt.data().dependencies`: faint **orthogonal** wires under the bars (no Bézier curves). Clicking a task highlights its whole upstream and downstream chain while the rest stay faint; clicking blank space clears the selection. Edges whose other end is outside the current scope or hidden by a filter are not drawn. When there are too many, all wires are hidden with a hint, and selecting a task draws only that chain.

Folder bands now use each folder's **own colour** (a preset name or a custom `#rrggbb`), deriving a pale background and a readable title colour; uncoloured folders and Ungrouped use a neutral grey instead of alternating blue/violet. The four status colours are controlled by Options → Status colours: **Default** keeps the classic chart colours regardless of theme and is the initial choice; Auto keeps them until a theme is set, then follows `--nt-success / --nt-warn / --nt-primary / --nt-error`; Follow theme always follows. Folder bands always use folder colours and ignore this switch.

A bar spans from start to due date, as wide as its days; when a task has clock times the bar covers those exact minutes (`09:00` to `10:00` fills the `09:00-10:00` slot) — without a start date it begins at 00:00 of the due day, and without a due time it runs to the end of the due day (24:00). The task name sits inside the bar, and short bars widen so their name still fits (then the right edge is no longer exact — hover shows the real dates and times, e.g. `2026-12-21 → 2026-12-27`, `2026-12-20 09:00 → 2026-12-20 10:00`). Bars follow status: **done** (green), **in progress** (amber), **not started** (blue), **overdue** (red). A repeating task draws its current occurrence, and its tooltip says so.

## Chart options

"Options" opens a card whose settings stay on this device. It is a popover on computers and a bottom sheet on phones (backdrop; tap outside or × to close; the title bar sticks while the sheet scrolls so × stays reachable), so it is never cut off by the screen edge.

| Option | Choices | Effect |
|---|---|---|
| Time scale | Auto / Hourly / Daily / Weekly / Monthly / Yearly / Custom | Auto picks by span: ≤14 days daily, ≤70 weekly, ≤400 monthly, longer yearly. Hourly gives each hour 80 px (scrolls sideways; see Using it). Custom sets a tick every 1–365 days (− / + or type it) |
| Row height | Compact / Normal / Roomy | Row pitch 26 / 32 / 40 px (bar height 16 / 22 / 30); on phones 38 / 44 / 52 px (bars 28 / 34 / 42), so bars stay at least 28 px tall and names at least 12 px |
| Status colours | Default / Auto / Follow theme | Default (initial choice) always keeps the classic chart colours; Auto keeps them until a theme is set, then follows `--nt-success/warn/primary/error`; Follow theme always follows. Folder bands always use folder colours |
| Show | Done / In progress / Not started / Overdue / Repeating, each on or off | Five independent switches: off draws none of that kind and mutes its row. Dropped tasks count as done. Repeating tasks are their own kind: off hides all of them; when on they still obey the status switches (an overdue repeating task needs both Overdue and Repeating on). Repeating is marked with a hollow ring instead of a tone dot |

![Options card: seven time scales, three row heights and five show switches (four statuses plus repeating)](screenshots/03-options-zh.png)

## Using it

- **Reschedule on a computer**: drag a bar to move start and due together; drag its ends to change only the start or only the due (small grips appear on hover). The change is written back to NextTodo on drop and can be undone in one step; a start later than the due date snaps back with a message. In Hourly mode drags snap to **15 minutes** and write back the date and clock time (`start_time` / `due.time`); the drag bubble and toast show the clock range, e.g. `12/20 09:15–10:15`.
- **Scroll sideways on a computer**: desktop keeps a readable density (80 px per hour in Hourly, 44 px/day daily, 28 weekly, 6 monthly, 1.6 yearly) and overflows instead of squeezing. Three ways to move: the themed scrollbar under the chart (drag the thumb or click the track); the mouse wheel over the chart scrolls sideways and hands back to the page at the ends; press and drag any empty space in the chart to pan. The scrollbar hides when the plan fits.
- **On a phone**: drag a bar with one finger to reschedule, or drag either end to change only the start or only the due date (the outer third of each end picks the end, the middle moves the whole bar; a start after due snaps back). The change is written to NextTodo only on lift. A tap selects the task and highlights its dependency chain instead of rescheduling; tap blank space to clear. Pinch with two fingers for continuous zoom: pixels per day change smoothly while the ruler switches between hourly slots, days, weeks and months, up to 100 px per hour, and the day under the pinch centre stays put. In the hourly tier drags also snap to 15 minutes and write clock times. Zoom lasts for this session only and does not change the time scale option.
- **Phone panning**: swipe sideways on the ruler or empty plot to pan the timeline with inertia after release; swipe vertically to scroll the page instead (the first 8 px lock the direction, so the two never hijack each other). Dragging a bar never pans the timeline at the same time.
- **Today focus**: a phone opens (with Auto time scale) in today focus — today centred, 32 px per day, a readable daily view you can drag or pinch from. Changing any option returns to focus; the Today button recentres on today at the current zoom (in Hourly mode it brings today's midnight to the left rail so the Today flag is on screen).
- **Phone landscape**: rotating redraws the chart, keeps the ruler on top and keeps the current zoom.
- Tasks with no due date are listed under "No date" below the chart by default; turn off Options → Show → "Show tasks with no date" to hide that section.
- **Drag an undated task onto the chart**: press its name and drop it on a day to set its due date (it leaves the "No date" list and becomes a one-slot bar). The folder band you drop on becomes its folder; gaps between bands leave it unchanged. Day/week/month scales snap to whole days, hourly snaps to 15 minutes and keeps the time. On a phone, **long-press ~0.3 s** first (a short swipe still scrolls the page); dropping outside the timeline cancels without writing.
- **Changed your mind? Drag it back**: drag any bar down onto the "No date" zone to clear its start and due (and any time), returning it to the undated list with its folder unchanged; the zone highlights while you drag. On a phone, **long-press ~0.3 s** first (a short swipe still scrolls), then drag to the bottom edge of the screen.
- When all five kinds are switched off, the chart area says nothing matches the filter and points to Options, instead of falsely claiming nothing is scheduled.
- Every colour is mixed from NextTodo theme variables, so light/dark, theme colours and language all follow; every string exists in Chinese and English.

## Development

You need Node.js 22.12 or later. With `npm install` done, `npm run build` makes `dist/plugin.zip`; install it in NextTodo under Settings → Plugins → Add plugin → Install from file. For live changes use `npm run dev` and turn on Developer mode in Settings → Plugins.

The source is split by responsibility: `src/model.ts` is the pure data model, `src/render/` builds the SVG timeline and paints only visible rows, `src/interaction/` handles drag/touch/selection, `src/settings.ts` is the options card, and `src/main.ts` only orchestrates state. Bars are SVG `<g>` nodes: dragging previews with `transform` and writes to NextTodo only on release; only rows near the viewport exist in the DOM and scrolling refills them.

| Command | What it does |
|---|---|
| `npm run dev` | Rebuilds on change for NextTodo's developer mode |
| `npm run build` | Type-checks and makes `dist/plugin.zip` |
| `npm run check -- --strict` | Strict check against the community list's rules |
| `npm test` | Builds, then runs browser tests against the mock host (ruler and bar geometry, drag and dropping undated tasks onto the chart, seven scales including hourly slots and timed drags, calendar tints and fallback, dependency highlighting and density guard, folder and status colours, virtual rows and transform drag, show switches plus the no-date switch and migration of old saves, desktop scrollbar/wheel/pan, phone portrait/landscape/rotation and pinching into the hourly tier) |

`dev/` holds mock data and scripts for local browser testing; it is not packaged.

## Known limits

- A bar shows a task's current start and due dates; future occurrences of repeating tasks are not drawn (the current one is, and the Repeating switch can hide them all).
- Whether a date change applies to one occurrence or all later ones is decided by NextTodo when the change is saved.
- A bar shorter than its name grows to hold the label, so its right edge is approximate then; the tooltip still shows the real dates.
- Custom ticks land every N days counting from 1970-01-01 — a fixed interval, not aligned to Mondays (pick Weekly for Monday ticks).
- When a tick label does not fit, some labels are skipped; grid lines still follow the chosen interval.
- In Hourly mode only the hour ticks within one day either side of the viewport are drawn; scrolling sideways refills them, so long plans never materialise thousands of ticks at once.
- Hourly drags snap to 15 minutes; midnight (00:00) is the start of the day and writes no explicit time (an existing explicit `00:00` is cleared). A whole-day task shifted sideways in the hourly tier can pick up a non-midnight time (e.g. moved 15 minutes right it becomes 00:15–next day 00:15).
- Holiday and make-up-day marks need a NextTodo supporting API 1.2; without that interface only weekends are tinted and one notice is shown — no invented holidays. Changing the account's holiday region refreshes the cache.
- Phone pinch zoom and panning last for the current session only and are not saved; changing any option in the phone options sheet returns to the today-focus scale.
- Dependency wires only connect tasks currently on the chart; above 30 edges or 2.5 edges per task they are hidden by default, and selection draws at most 60 chain edges. For the full graph (including cycles), use the folder page's Graph view.
- In Follow theme mode the done colour is `--nt-success`; in the current built-in theme it may be the same blue as the primary colour rather than green. That is the theme's definition; the default "Default" mode keeps green.
- Only rows near the viewport are rendered as SVG elements; dependencies only connect rows currently rendered. Scrolling refills them, while the full dataset always stays in the model.
