// Hourly scale: slot labels (`09:00-10:00`, `10:00-11:00`), timed bars at their exact minutes,
// quarter-hour drag snapping, windowed hour ticks that follow scrolling, and today leading the view.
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
  await page.waitForTimeout(320);
  return page;
}

/** Opens the options card and picks the hourly time scale; returns the chip's label. */
async function chooseHour(page, close = true) {
  await page.locator(".params-btn").click();
  await page.waitForTimeout(260);
  const label = (await page.locator('.params-pop .chip[data-tick="hour"]').textContent()) ?? "";
  await page.locator('.params-pop .chip[data-tick="hour"]').click();
  await page.waitForTimeout(380);
  if (close) {
    await page.locator(".params-pop .pop-close").click();
    await page.waitForTimeout(280);
  }
  return label.trim();
}

const SLOT = /^\d{2}:00-\d{2}:00$/;
const DAY_SUB = /^\d{2}-\d{2} 周[日一二三四五六]$/;
const daySubEn = /^\d{2}-\d{2} (Sun|Mon|Tue|Wed|Thu|Fri|Sat)$/;

const chartInfo = (page) =>
  page.evaluate(() => {
    const ticks = [...document.querySelectorAll(".axis-tick")].map((n) => ({
      main: n.querySelector(".tick-main")?.textContent ?? "",
      sub: n.querySelector(".tick-sub")?.textContent ?? "",
      left: parseFloat(n.style.left),
    }));
    const bar = (id) => {
      const el = document.querySelector(`.bar[data-task="${id}"]`);
      return el
        ? { left: parseFloat(el.style.left), width: parseFloat(el.style.width), title: el.getAttribute("title") ?? "" }
        : null;
    };
    const wrap = document.querySelector(".chart-scroll");
    return {
      step: document.querySelector(".timeline").dataset.step,
      ticks,
      marks: document.querySelectorAll(".ruler-tick").length,
      lines: document.querySelectorAll(".grid-line").length,
      hourAxes: document.querySelectorAll(".hour-axis").length,
      hourLines: document.querySelectorAll(".hour-lines").length,
      stored: window.nt.storage._v["gantt-params"]?.tick ?? null,
      scheme: document.querySelector("#app").dataset.scheme,
      today: window.__today,
      sw: wrap.scrollWidth,
      cw: wrap.clientWidth,
      bars: Object.fromEntries(["h1", "h2", "h3", "h4"].map((id) => [id, bar(id)])),
    };
  });

/** Left edge (content px) of the tick labelled `main` nearest `x` (the window shows several days). */
function tickLeftNear(info, main, x) {
  const matches = info.ticks.filter((t) => t.main === main);
  if (!matches.length) return null;
  const best = matches.reduce((a, b) => (Math.abs(a.left - 6 - x) <= Math.abs(b.left - 6 - x) ? a : b));
  return best.left - 6;
}

/** Drags a bar with the mouse: middle moves it, start/due grab that end; returns what showed mid-drag. */
async function dragBar(page, id, dx, edge = "body") {
  const el = page.locator(`.bar[data-task="${id}"]`);
  await el.scrollIntoViewIfNeeded();
  const box = await el.boundingBox();
  let x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  if (edge === "start") x = box.x + 3;
  if (edge === "due") x = box.x + box.width - 3;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y, { steps: 6 });
  const seen = await page.evaluate(() => ({
    dragging: document.querySelectorAll(".bar.dragging").length,
    invalid: document.querySelectorAll(".bar.dragging.invalid").length,
    transform: document.querySelector(".bar.dragging")?.getAttribute("transform") ?? "",
    tip: document.querySelector(".drag-tip")?.textContent ?? "",
  }));
  await page.mouse.up();
  await page.waitForTimeout(340);
  return seen;
}

const resetOps = (page) =>
  page.evaluate(() => {
    window.__applied = [];
    document.querySelectorAll("#toast").forEach((n) => n.remove());
  });
const appliedOf = (page) => page.evaluate(() => window.__applied || []);
const toastOf = async (page) => (await page.locator("#toast").last().textContent()) ?? "";
const h1Of = (page) =>
  page.evaluate(() => {
    const t = window.__data.tasks.find((x) => x.id === "h1");
    return { start: t.start, start_time: t.start_time ?? null, due: t.due?.date ?? null, time: t.due?.time ?? null };
  });

// 1) Hourly option: the chip persists the choice; every visible slot is labelled and all 24 fit per day.
{
  const page = await open("?root=1&timed=1");
  const label = await chooseHour(page);
  check("options offer 按时段 and picking it persists", label === "按时段", label);
  const info = await chartInfo(page);
  check("hourly choice stored", info.stored === "hour", String(info.stored));
  check("timeline is on the hourly scale with one hour layer", info.step === "hour" && info.hourAxes === 1 && info.hourLines === 1, JSON.stringify({ step: info.step, axes: info.hourAxes, lines: info.hourLines }));
  const perDay = info.marks / 24;
  check(
    "only the days around the viewport are drawn (bounded, whole days)",
    info.marks % 24 === 0 && info.ticks.length === info.marks && info.marks >= 48 && info.marks <= 96,
    `marks=${info.marks} labels=${info.ticks.length}`,
  );
  check("ruler ticks and grid lines stay equal", info.lines === info.marks, `${info.lines}/${info.marks}`);
  check(
    "every slot is labelled HH:00-HH:00, 00:00 through 23:00-24:00, in order",
    info.ticks.every((t, i) => {
      const h = i % 24;
      const pad = (n) => String(n).padStart(2, "0");
      return t.main === `${pad(h)}:00-${pad(h + 1)}:00`;
    }) && info.ticks.some((t) => t.main === "09:00-10:00" && info.ticks[info.ticks.indexOf(t) + 1]?.main === "10:00-11:00"),
    JSON.stringify(info.ticks.slice(8, 12).map((t) => t.main)),
  );
  const midnights = info.ticks.filter((t) => t.sub !== "");
  check(
    "only the first slot of each day carries the date + weekday sub-line",
    midnights.length === perDay && midnights.every((t) => DAY_SUB.test(t.sub) && t.main === "00:00-01:00"),
    JSON.stringify(midnights.slice(0, 2)),
  );

  // Exact geometry: bars start and end on their real clock times, whole-day tasks still span the full day.
  const b = info.bars;
  const sameDay = !!(b.h1 && b.h2 && b.h3 && b.h4);
  const t9 = sameDay ? tickLeftNear(info, "09:00-10:00", b.h1.left) : null;
  const t10 = sameDay ? tickLeftNear(info, "10:00-11:00", b.h2.left) : null;
  const t14 = sameDay ? tickLeftNear(info, "14:00-15:00", b.h3.left + b.h3.width) : null;
  const t0 = sameDay ? tickLeftNear(info, "00:00-01:00", b.h4.left) : null;
  check(
    "09:00-10:00 bar is exactly 80px wide (80 px per hour) and sits on its slot",
    sameDay && Math.abs(b.h1.width - 80) < 0.6 && Math.abs(b.h1.left - t9) < 0.8,
    JSON.stringify({ h1: b.h1, t9 }),
  );
  check(
    "10:00-11:00 bar starts on the next slot; whole-day bar spans 24 hours",
    sameDay && Math.abs(b.h2.left - t10) < 0.8 && Math.abs(b.h4.left - t0) < 0.8 && Math.abs(b.h4.width - 1920) < 0.8,
    JSON.stringify({ h2: b.h2, h4: b.h4, t10, t0 }),
  );
  check(
    "a due-only task ends at its due time (14:00)",
    sameDay && Math.abs(b.h3.left + b.h3.width - t14) < 0.8,
    JSON.stringify({ h3: b.h3, t14 }),
  );
  check(
    "tooltip keeps the real clock range; undated-time tasks read as whole days",
    b.h1.title.includes(`${info.today} 09:00 → ${info.today} 10:00`) && b.h4.title.includes(`${info.today} → ${info.today}`),
    `${b.h1.title} | ${b.h4.title}`,
  );

  // "Today" in the hourly view brings today's midnight to the left rail so its chip is on screen.
  await page.locator(".today-btn").click();
  await page.waitForTimeout(750);
  const lead = await page.evaluate(() => {
    const wrap = document.querySelector(".chart-scroll").getBoundingClientRect();
    const line = document.querySelector(".today-line").getBoundingClientRect();
    const chip = document.querySelector(".today-chip").getBoundingClientRect();
    return {
      lineOffset: line.left + line.width / 2 - wrap.left,
      chipInView: chip.left >= wrap.left - 1 && chip.right <= wrap.right + 1 && chip.top >= wrap.top && chip.bottom <= wrap.bottom,
    };
  });
  check("today button leads the hourly view with today's midnight and chip visible", Math.abs(lead.lineOffset - 44) <= 2 && lead.chipInView, JSON.stringify(lead));
  await page.close();
}

// 2) Dragging in the hourly scale snaps to quarter hours and writes start_time / due.time.
{
  const page = await open("?root=1&timed=1");
  await chooseHour(page);
  const today = await page.evaluate(() => window.__today);
  await resetOps(page);
  const before = await h1Of(page);
  const seen = await dragBar(page, "h2", 20, "body"); // 20px = 15 minutes
  const applied = await appliedOf(page);
  const toast = await toastOf(page);
  check("the SVG bar previews the clock range with a transform", seen.dragging === 1 && /translate\(/.test(seen.transform) && /^\d{2}\/\d{2} 10:15–11:15$/.test(seen.tip), `${seen.transform} ${seen.tip}`);
  check(
    "+15 minutes moves h2 to 10:15-11:15 and sends start_time + due.time once",
    applied.length === 1 &&
      applied[0].op === "task.update" &&
      applied[0].id === "h2" &&
      applied[0].start === today &&
      applied[0].start_time === "10:15" &&
      applied[0].due?.date === today &&
      applied[0].due?.time === "11:15",
    JSON.stringify(applied[0]),
  );
  check("toast shows the new clock range", /10:15–11:15/.test(toast) && /可撤销/.test(toast), toast);
  check("h1 stays untouched", JSON.stringify(await h1Of(page)) === JSON.stringify(before));
  await page.close();
}

// 3) Ends: right end changes only due.time; left end only start_time; start past due reverts.
{
  const page = await open("?root=1&timed=1");
  await chooseHour(page);
  const today = await page.evaluate(() => window.__today);
  await resetOps(page);
  const seenDue = await dragBar(page, "h1", -40, "due"); // -30 minutes
  let applied = await appliedOf(page);
  let h1 = await h1Of(page);
  check(
    "dragging the right end keeps start_time 09:00 and sets due.time 09:30",
    applied.length === 1 &&
      applied[0].id === "h1" &&
      applied[0].start === today &&
      applied[0].start_time === undefined &&
      applied[0].due?.date === today &&
      applied[0].due?.time === "09:30" &&
      h1.start_time === "09:00" &&
      h1.time === "09:30",
    JSON.stringify({ op: applied[0], h1, tip: seenDue.tip }),
  );
  check("right-end drag bubble reads 09:00–09:30", /09:00–09:30/.test(seenDue.tip), seenDue.tip);
  await page.close();

  const page2 = await open("?root=1&timed=1");
  await chooseHour(page2);
  await resetOps(page2);
  const seenStart = await dragBar(page2, "h1", -40, "start"); // -30 minutes
  applied = await appliedOf(page2);
  h1 = await h1Of(page2);
  check(
    "dragging the left end keeps the due and sets start_time 08:30",
    applied.length === 1 &&
      applied[0].id === "h1" &&
      applied[0].start === (await page2.evaluate(() => window.__today)) &&
      applied[0].start_time === "08:30" &&
      applied[0].due === undefined &&
      h1.start_time === "08:30" &&
      h1.time === "10:00",
    JSON.stringify({ op: applied[0], h1, tip: seenStart.tip }),
  );
  await page2.close();
}

// 4) Invalid start-after-due reverts; a sub-snap move writes nothing.
{
  const page = await open("?root=1&timed=1");
  await chooseHour(page);
  await resetOps(page);
  const before = await h1Of(page);
  const invalid = await dragBar(page, "h1", 120, "start"); // +90 minutes → 10:30 after due 10:00
  const applied = await appliedOf(page);
  const toast = await toastOf(page);
  check(
    "start past due at the hourly scale shows the invalid ghost and writes nothing",
    invalid.invalid === 1 && /开始不能晚于截止/.test(invalid.tip) && applied.length === 0,
    JSON.stringify({ invalid, applied }),
  );
  check("invalid hourly drag explains with a toast and keeps the dates", /开始不能晚于截止/.test(toast) && JSON.stringify(await h1Of(page)) === JSON.stringify(before), toast);
  await resetOps(page);
  const tiny = await dragBar(page, "h1", 4, "body"); // 3 minutes: rounds to 0
  check("a drag under half a 15-minute snap writes nothing", (await appliedOf(page)).length === 0 && /09:00–10:00/.test(tiny.tip), tiny.tip);
  await page.close();
}

// 5) Hour ticks are windowed: panning sideways swaps the rendered days without growing the DOM.
{
  const page = await open("?root=1&timed=1");
  await chooseHour(page);
  const res = await page.evaluate(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const snap = () => ({
      count: document.querySelectorAll(".axis-tick").length,
      marks: document.querySelectorAll(".ruler-tick").length,
      subs: [...document.querySelectorAll(".axis-tick .tick-sub")].map((n) => n.textContent ?? ""),
      mains: [...document.querySelectorAll(".axis-tick .tick-main")].map((n) => n.textContent ?? ""),
    });
    const w = document.querySelector(".chart-scroll");
    const before = snap();
    w.scrollLeft += 1920 * 2;
    await wait(240);
    const moved = snap();
    w.scrollLeft = w.scrollWidth;
    await wait(240);
    const end = snap();
    w.scrollLeft = 0;
    await wait(240);
    const start = snap();
    return { before, moved, end, start };
  });
  const bounded = (s) => s.count >= 48 && s.count <= 96 && s.count % 24 === 0 && s.count === s.marks;
  check("initial window stays small and whole-day", bounded(res.before) && res.before.subs.length === res.before.count / 24, JSON.stringify(res.before.subs));
  check("panning two days forward re-renders the date labels", bounded(res.moved) && res.moved.subs[0] !== res.before.subs[0], `${res.before.subs[0]} → ${res.moved.subs[0]}`);
  check("panning to the far end shows the last day and stays bounded", bounded(res.end) && res.end.mains.includes("23:00-24:00"), `count=${res.end.count}`);
  check("panning back to the start still stays bounded", bounded(res.start) && res.start.subs[0] !== res.moved.subs[0], `${res.moved.subs[0]} → ${res.start.subs[0]}`);
  await page.close();
}

// 6) English + dark use the same numeric slot labels and English weekday sub-line.
{
  const page = await open("?root=1&timed=1&lang=en&dark=1");
  const label = await chooseHour(page);
  const info = await chartInfo(page);
  const subs = info.ticks.filter((t) => t.sub !== "");
  check("English option label is Hourly", label === "Hourly", label);
  check(
    "English hour slots keep HH:00-HH:00 labels with English date + weekday",
    info.ticks.length > 0 &&
      info.ticks.every((t) => SLOT.test(t.main)) &&
      subs.length > 0 &&
      subs.every((t) => daySubEn.test(t.sub)) &&
      info.scheme === "dark",
    JSON.stringify({ first: info.ticks[0], sub: subs[0]?.sub, scheme: info.scheme }),
  );
  await page.close();
}

check("no page errors", errors.length === 0, errors.join(" | "));
if (failed) process.exitCode = 1;
await browser.close();
