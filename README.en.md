# Gantt Chart

[简体中文](README.md)

See a folder on a timeline: drag bars to reschedule, draw links to set dependencies, and take in a whole project at a glance. In any folder, switch to "Gantt Chart" next to List and Graph; the "Gantt Chart" entry in the desktop sidebar or phone bottom bar shows all folders, including the root.

Bars sit on a date scale from each task's start to its due date, with day, week and month levels and a line marking today. Dependencies are arrows from the predecessor's right end to the successor's left end; links across folders are dashed. Tasks with no due date are listed below the chart.

## Development

You need Node.js 22.12 or later. With `npm install` done, `npm run build` makes `dist/plugin.zip`; install it in NextTodo under Settings → Plugins → Add plugin → Install from file. For live changes use `npm run dev` and turn on Developer mode in Settings → Plugins.

| Command | What it does |
|---|---|
| `npm run dev` | Rebuilds on change for NextTodo's developer mode |
| `npm run build` | Type-checks and makes `dist/plugin.zip` |
| `npm run check -- --strict` | Strict check against the community list's rules |

`dev/` holds mock data and scripts for local browser testing; it is not packaged.

## Known limits

- A bar shows a task's current start and due dates; future occurrences of repeating tasks are not drawn.
- Whether a date change applies to one occurrence or all later ones is decided by NextTodo when the change is saved.
