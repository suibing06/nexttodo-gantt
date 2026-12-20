// Colours: folder-derived bands, classic vs theme-following status colours, auto detection and the user switch.
import { chromium } from "playwright";
const BASE = `http://127.0.0.1:${process.env.GANTT_PORT || "8899"}`;

const browser = await chromium.launch({ channel: "msedge" });
const errors = [];
let failed = false;
function check(name, ok, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failed = true;
}

async function open(query, viewport = { width: 1280, height: 900 }) {
  const page = await browser.newPage({ viewport });
  page.on("pageerror", (e) => errors.push(`${query}: ${e.message}`));
  await page.goto(`${BASE}/dev/test.html${query}`, { waitUntil: "networkidle" });
  await page.waitForTimeout(360);
  return page;
}

const infoOf = (page) =>
  page.evaluate(() => {
    const bands = [...document.querySelectorAll(".band-bg")];
    const titles = [...document.querySelectorAll(".band-title")];
    return {
      mode: document.querySelector("#app")?.dataset.toneMode ?? "",
      bands: bands.map((n, i) => ({
        color: n.style.getPropertyValue("--band-color"),
        bg: getComputedStyle(n).backgroundColor,
        title: getComputedStyle(titles[i]).color,
        cls: n.className,
      })),
      tones: Object.fromEntries(
        ["done", "doing", "todo", "overdue"].map((tone) => {
          const bar = document.querySelector(`.bar.tone-${tone} .bar-shape`);
          const dot = document.querySelector(`.legend-dot.tone-${tone}`);
          const fill = (el) => (el ? getComputedStyle(el).fill : "");
          const bg = (el) => (el ? getComputedStyle(el).backgroundColor : "");
          return [tone, { bar: fill(bar), dot: bg(dot) }];
        }),
      ),
      stored: window.nt.storage._v["gantt-params"]?.toneTheme ?? null,
    };
  });

/** Resolves a color-mix() expression with the page's current theme variables. */
const expectedFill = (page, expr) =>
  page.evaluate((css) => {
    const node = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    node.setAttribute("style", `fill: ${css}`);
    document.body.append(node);
    const value = getComputedStyle(node).fill;
    node.remove();
    return value;
  }, expr);

// 1) Default (classic) with no user theme: folder colours apply, four states keep the chart colours.
{
  const page = await open("?root=1&colors=1");
  const info = await infoOf(page);
  check("default is classic with no user theme", info.mode === "classic" && info.stored === null, JSON.stringify({ mode: info.mode, stored: info.stored }));
  check(
    "folder bands use their own colour, no even/odd alternation",
    info.bands.length === 3 &&
      info.bands[0].color === "var(--nt-color-blue)" &&
      info.bands[1].color === "#ff6b6b" &&
      info.bands[2].color === "" &&
      info.bands.every((b) => !b.cls.includes("even") && !b.cls.includes("odd")),
    JSON.stringify(info.bands.map((b) => b.color)),
  );
  check(
    "a preset, a custom hex and an invalid colour give three distinct / neutral tints",
    info.bands[0].bg !== info.bands[1].bg && info.bands[1].bg !== info.bands[2].bg && info.bands[0].title !== info.bands[2].title,
    JSON.stringify(info.bands.map((b) => b.bg)),
  );
  const wantTodo = await expectedFill(page, "color-mix(in srgb, var(--nt-chart-1) 26%, var(--nt-group))");
  const wantDone = await expectedFill(page, "color-mix(in srgb, var(--nt-chart-3) 30%, var(--nt-group))");
  check(
    "classic status colours still come from chart variables",
    info.tones.todo.bar === wantTodo && info.tones.done.bar === wantDone && info.tones.done.dot !== info.tones.todo.dot,
    JSON.stringify({ todo: info.tones.todo.bar, wantTodo, done: info.tones.done.bar, wantDone }),
  );
  check(
    "SVG bar fills are theme colours, never default black or transparent",
    Object.values(info.tones).every((tone) => tone.bar !== "rgba(0, 0, 0, 0)" && tone.bar !== "none" && tone.bar !== "rgb(0, 0, 0)"),
    JSON.stringify(Object.fromEntries(Object.entries(info.tones).map(([key, value]) => [key, value.bar]))),
  );
  await page.close();
}

// 2) With an explicit "auto" choice and a user theme, all four states follow semantic variables.
{
  const plain = await open("?root=1&colors=1");
  const before = await infoOf(plain);
  await plain.close();

  const page = await open("?root=1&colors=1&accent=1&tone=auto");
  const info = await infoOf(page);
  check("auto resolves to follow when prefs.accent is set", info.mode === "follow", info.mode);
  const expectations = {
    done: await expectedFill(page, "color-mix(in srgb, var(--nt-success) 30%, var(--nt-group))"),
    doing: await expectedFill(page, "color-mix(in srgb, var(--nt-warn) 38%, var(--nt-group))"),
    todo: await expectedFill(page, "color-mix(in srgb, var(--nt-primary) 26%, var(--nt-group))"),
    overdue: await expectedFill(page, "color-mix(in srgb, var(--nt-error) 32%, var(--nt-group))"),
  };
  check(
    "all four status bars follow --nt-success/warn/primary/error",
    Object.keys(expectations).every((tone) => info.tones[tone].bar === expectations[tone]),
    JSON.stringify({ got: Object.fromEntries(Object.entries(info.tones).map(([k, v]) => [k, v.bar])), want: expectations }),
  );
  check(
    "legend dots follow the same four variables",
    info.tones.done.dot !== info.tones.todo.dot && info.tones.doing.dot !== info.tones.overdue.dot,
    JSON.stringify(Object.fromEntries(Object.entries(info.tones).map(([k, v]) => [k, v.dot]))),
  );
  check(
    "the theme changes status colours but not folder colours",
    info.tones.todo.bar !== before.tones.todo.bar &&
      info.bands.map((b) => b.color).join("|") === before.bands.map((b) => b.color).join("|"),
    JSON.stringify({ before: before.tones.todo.bar, after: info.tones.todo.bar }),
  );
  await page.close();
}

// 3) The user switch overrides auto in both directions.
{
  const page = await open("?root=1");
  await page.locator(".params-btn").click();
  await page.waitForTimeout(260);
  check("options offer auto / follow / default (classic)", (await page.locator('.params-pop .chip[data-tone-theme]').count()) === 3);
  const defaultLabel = await page.locator('.params-pop .chip[data-tone-theme="classic"]').textContent();
  check("classic chip is labelled 默认", (defaultLabel || "").trim() === "默认", defaultLabel);
  await page.locator('.params-pop .chip[data-tone-theme="follow"]').click();
  await page.waitForTimeout(320);
  let info = await infoOf(page);
  check("forcing follow on an unthemed client uses semantic colours", info.mode === "follow" && info.stored === "follow", JSON.stringify({ mode: info.mode, stored: info.stored }));
  await page.locator('.params-pop .chip[data-tone-theme="classic"]').click();
  await page.waitForTimeout(320);
  info = await infoOf(page);
  check("forcing classic persists", info.mode === "classic" && info.stored === "classic", JSON.stringify({ mode: info.mode, stored: info.stored }));
  await page.close();

  const themed = await open("?root=1&accent=1");
  await themed.locator(".params-btn").click();
  await themed.waitForTimeout(260);
  await themed.locator('.params-pop .chip[data-tone-theme="classic"]').click();
  await themed.waitForTimeout(320);
  const override = await infoOf(themed);
  check("classic overrides a user theme", override.mode === "classic", override.mode);
  await themed.close();

  const legacy = await open("?root=1&legacy=1");
  const legacyInfo = await infoOf(legacy);
  check("old saves without the new field default to classic", legacyInfo.mode === "classic" && legacyInfo.stored === null, JSON.stringify({ mode: legacyInfo.mode, stored: legacyInfo.stored }));
  await legacy.close();
}

// 4) Dark scheme keeps folder colours and derives darker status tints from the same variables.
{
  const light = await open("?root=1&colors=1&accent=1&tone=auto");
  const dark = await open("?root=1&colors=1&accent=1&tone=auto&dark=1");
  const l = await infoOf(light);
  const d = await infoOf(dark);
  check(
    "dark scheme changes the tints but keeps mode and folder colour declarations",
    d.mode === "follow" && l.mode === "follow" && d.bands[0].color === l.bands[0].color && d.tones.todo.bar !== l.tones.todo.bar,
    JSON.stringify({ light: l.tones.todo.bar, dark: d.tones.todo.bar, color: d.bands[0].color }),
  );
  await light.close();
  await dark.close();
}

check("no page errors", errors.length === 0, errors.join(" | "));
if (failed) process.exitCode = 1;
await browser.close();
