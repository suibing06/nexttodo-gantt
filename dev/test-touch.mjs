// Touch on a phone-width chart: single-finger reschedule, drag either end, pinch zoom across
// day/week/month, horizontal inertia with axis lock, 28 px bars and the default today focus.
import { chromium } from "playwright";
const BASE = `http://127.0.0.1:${process.env.GANTT_PORT || "8899"}`;
const W = 390;
const H = 844;

const browser = await chromium.launch({ channel: "msedge" });
const context = await browser.newContext({ viewport: { width: W, height: H }, hasTouch: true, deviceScaleFactor: 1 });
const errors = [];
let failed = false;
function check(name, ok, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failed = true;
}

async function openPage(query = "?root=1&narrow=1") {
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(`${query}: ${e.message}`));
  await page.goto(`${BASE}/dev/test.html${query}`, { waitUntil: "networkidle" });
  await page.waitForTimeout(320);
  const cdp = await context.newCDPSession(page);
  return { page, cdp };
}

const pts = (points) => points.map(([x, y, id], i) => ({ x, y, id: id ?? i + 1, radiusX: 2, radiusY: 2, force: 1 }));
async function touch(cdp, type, points = []) {
  await cdp.send("Input.dispatchTouchEvent", { type, touchPoints: pts(points) });
}
async function pinch(cdp, cx, cy, fromHalf, toHalf, hold) {
  await touch(cdp, "touchStart", [[cx - fromHalf, cy, 1], [cx + fromHalf, cy, 2]]);
  await touch(cdp, "touchMove", [[cx - toHalf, cy, 1], [cx + toHalf, cy, 2]]);
  // Give the renderer a frame to handle both pointermove events before inspecting the preview.
  await new Promise((r) => setTimeout(r, 40));
  if (hold) await hold();
  await touch(cdp, "touchEnd", []);
}

const shift = (iso, days) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
};

async function bringIntoView(page, id) {
  // Virtual rows may not be in the DOM yet: walk the page until this task's row is rendered.
  for (let attempt = 0; attempt < 20; attempt++) {
    const found = await page.evaluate((taskId) => {
      const bar = document.querySelector(`.bar[data-task="${taskId}"]`);
      if (!bar) return false;
      const wrap = document.querySelector(".chart-scroll");
      const wr = wrap.getBoundingClientRect();
      const br = bar.getBoundingClientRect();
      if (br.left < wr.left + 30 || br.right > wr.right - 30) {
        wrap.scrollLeft += br.left - (wr.left + wr.width / 2) + br.width / 2;
      }
      if (br.top < 110 || br.bottom > innerHeight - 140) {
        window.scrollBy(0, br.top - innerHeight / 2 + br.height / 2);
      }
      return true;
    }, id);
    if (found) {
      await page.waitForTimeout(140);
      break;
    }
    await page.evaluate(() => window.scrollBy(0, 260));
    await page.waitForTimeout(90);
  }
  return page.evaluate((taskId) => {
    const bar = document.querySelector(`.bar[data-task="${taskId}"]`);
    if (!bar) return { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 };
    const r = bar.getBoundingClientRect();
    return { left: r.left, top: r.top, width: r.width, height: r.height, right: r.right, bottom: r.bottom };
  }, id);
}

const chartPx = (page) =>
  page.evaluate(() => {
    const t4 = parseFloat(document.querySelector('.bar[data-task="t4"]').style.left);
    const t5 = parseFloat(document.querySelector('.bar[data-task="t5"]').style.left);
    return (t5 - t4) / 5;
  });

const appliedOf = (page) => page.evaluate(() => window.__applied || []);
const taskOf = (page, id) =>
  page.evaluate((taskId) => {
    const t = window.__data.tasks.find((x) => x.id === taskId);
    return { start: t.start, due: t.due?.date ?? null };
  }, id);

// 1) Today focus by default: 32 px/day, today centred, day ruler, bars >= 28 px, label >= 12 px.
{
  const { page } = await openPage();
  const info = await page.evaluate(() => {
    const wrap = document.querySelector(".chart-scroll");
    const wr = wrap.getBoundingClientRect();
    const line = document.querySelector(".today-line").getBoundingClientRect();
    const bars = [...document.querySelectorAll(".bar .bar-shape")].map((shape) => shape.getBoundingClientRect().height);
    const label = getComputedStyle(document.querySelector(".bar-label")).fontSize;
    const t4 = parseFloat(document.querySelector('.bar[data-task="t4"]').style.left);
    const t5 = parseFloat(document.querySelector('.bar[data-task="t5"]').style.left);
    return {
      px: (t5 - t4) / 5,
      todayOffset: Math.abs(line.left + line.width / 2 - (wr.left + wr.width / 2)),
      minBar: Math.min(...bars),
      label: parseFloat(label),
      sw: wrap.scrollWidth,
      cw: wrap.clientWidth,
      main: document.querySelector(".axis-tick .tick-main")?.textContent ?? "",
      sub: document.querySelector(".axis-tick .tick-sub")?.textContent ?? "",
    };
  });
  check("phone opens on today focus at 32 px/day", Math.abs(info.px - 32) < 0.2, JSON.stringify(info));
  check("today is centred on first open", info.todayOffset <= 2, String(info.todayOffset));
  check("focus ruler uses day ticks", /^\d{2}-\d{2}$/.test(info.main) && /周/.test(info.sub), `${info.main} / ${info.sub}`);
  check("focus view overflows so the timeline scrolls", info.sw > info.cw + 40, `${info.sw} > ${info.cw}`);
  check("bars are at least 28 px tall", info.minBar >= 28, String(info.minBar));
  check("bar labels are at least 12 px", info.label >= 12, String(info.label));
  await page.close();
}

// 2) Single-finger drag moves a bar by two days; one apply on release.
{
  const { page, cdp } = await openPage();
  const before = await taskOf(page, "t8");
  const r = await bringIntoView(page, "t8");
  const px = await chartPx(page);
  const x = r.left + r.width * 0.55;
  const y = r.top + r.height / 2;

  await touch(cdp, "touchStart", [[x, y, 1]]);
  for (const dx of [10, 24, 44, 64]) {
    await touch(cdp, "touchMove", [[x + dx, y, 1]]);
    await page.waitForTimeout(16);
  }
  const mid = await page.evaluate(() => ({
    dragging: document.querySelectorAll(".bar.dragging").length,
    transform: document.querySelector(".bar.dragging")?.getAttribute("transform") ?? "",
    tip: document.querySelector(".drag-tip")?.textContent ?? "",
  }));
  check("touch drag transforms the SVG bar and shows a tip", mid.dragging === 1 && /translate\(/.test(mid.transform) && /\d{2}\/\d{2}–\d{2}\/\d{2}/.test(mid.tip), JSON.stringify(mid));
  await touch(cdp, "touchEnd", []);
  await page.waitForTimeout(400);

  const applied = await appliedOf(page);
  const op = applied[applied.length - 1];
  check(
    "dropping a bar writes one task.update moved by two days",
    applied.length === 1 && op?.op === "task.update" && op.id === "t8" && op.start === shift(before.start, 2) && op.due.date === shift(before.due, 2),
    JSON.stringify({ applied, before, px }),
  );
  const toast = (await page.locator("#toast").last().textContent()) ?? "";
  check("a toast confirms the new dates", /已改到/.test(toast), toast);
  await page.close();
}

// 3) Dragging either end changes only that end; invalid start > due snaps back with a toast.
{
  const { page, cdp } = await openPage();
  const before = await taskOf(page, "t8");
  let r = await bringIntoView(page, "t8");
  const px = await chartPx(page);
  const zone = Math.min(24, r.width / 3);

  // left end: +1 day
  let y = r.top + r.height / 2;
  await touch(cdp, "touchStart", [[r.left + zone / 2, y, 1]]);
  for (const dx of [10, 20, px]) await touch(cdp, "touchMove", [[r.left + zone / 2 + dx, y, 1]]);
  await touch(cdp, "touchEnd", []);
  await page.waitForTimeout(380);
  let applied = await appliedOf(page);
  check(
    "dragging the left end moves only the start",
    applied.length === 1 && applied[0].start === shift(before.start, 1) && applied[0].due === undefined,
    JSON.stringify(applied[0]),
  );

  // right end: +1 day (data already moved by one day on the left)
  const midState = await taskOf(page, "t8");
  r = await bringIntoView(page, "t8");
  y = r.top + r.height / 2;
  await touch(cdp, "touchStart", [[r.right - zone / 2, y, 1]]);
  for (const dx of [10, 20, px]) await touch(cdp, "touchMove", [[r.right - zone / 2 + dx, y, 1]]);
  await touch(cdp, "touchEnd", []);
  await page.waitForTimeout(380);
  applied = await appliedOf(page);
  check(
    "dragging the right end moves only the due date",
    applied.length === 2 && applied[1].start === midState.start && applied[1].due?.date === shift(midState.due, 1) && applied[1].due.repeat === undefined,
    JSON.stringify(applied[1]),
  );
  await page.close();
}
{
  const { page, cdp } = await openPage();
  const before = await taskOf(page, "t6");
  const r = await bringIntoView(page, "t6");
  const px = await chartPx(page);
  const zone = Math.min(24, r.width / 3);
  const x = r.left + zone / 2;
  const y = r.top + r.height / 2;
  await touch(cdp, "touchStart", [[x, y, 1]]);
  for (const dx of [10, 40, 80, 3 * px]) await touch(cdp, "touchMove", [[x + dx, y, 1]]);
  const invalid = await page.evaluate(() => document.querySelectorAll(".bar.dragging.invalid").length);
  await touch(cdp, "touchEnd", []);
  await page.waitForTimeout(300);
  const applied = await appliedOf(page);
  const toast = (await page.locator("#toast").last().textContent()) ?? "";
  check("dragging start past due marks the bar invalid and writes nothing", invalid === 1 && applied.length === 0, JSON.stringify({ invalid, applied }));
  check("start-after-due explains itself with a toast and keeps the dates", /开始不能晚于截止/.test(toast) && (await taskOf(page, "t6")).start === before.start, toast);
  await page.close();
}

// 4) Two-finger pinch zooms continuously (32 → 40 → 10 → 2 px/day) and switches ruler tiers.
{
  const { page, cdp } = await openPage();
  const wrapCenter = () =>
    page.evaluate(() => {
      const r = document.querySelector(".chart-scroll").getBoundingClientRect();
      return { cx: r.left + r.width / 2, cy: r.top + 120 };
    });
  const todayOffset = () =>
    page.evaluate(() => {
      const wrap = document.querySelector(".chart-scroll").getBoundingClientRect();
      const line = document.querySelector(".today-line").getBoundingClientRect();
      return Math.abs(line.left + line.width / 2 - (wrap.left + wrap.width / 2));
    });

  let c = await wrapCenter();
  await pinch(cdp, c.cx, c.cy, 50, 62.5, async () => {
    const preview = await page.evaluate(() => ({
      pinching: document.querySelector(".chart-scroll").classList.contains("pinching"),
      transform: document.querySelector(".timeline").style.transform,
    }));
    check("pinch previews with a transform before committing", preview.pinching && preview.transform.includes("scaleX(1.25"), JSON.stringify(preview));
  });
  await page.waitForTimeout(220);
  let px = await chartPx(page);
  check("pinching 1.25× gives 40 px/day (continuous, not a discrete step)", Math.abs(px - 40) < 0.4, String(px));
  check("the day under the pinch centre stays put", (await todayOffset()) <= 2.5, String(await todayOffset()));

  // zoom out to 10 px/day: week tier
  c = await wrapCenter();
  await pinch(cdp, c.cx, c.cy, 50, 12.5);
  await page.waitForTimeout(220);
  px = await chartPx(page);
  const weekLabel = await page.evaluate(() => ({
    main: document.querySelector(".axis-tick .tick-main")?.textContent ?? "",
    sub: document.querySelector(".axis-tick .tick-sub")?.textContent ?? "",
  }));
  check("pinching out to 10 px/day zooms continuously", Math.abs(px - 10) < 0.3, String(px));
  check("10 px/day uses week ticks", /^\d{2}-\d{2}$/.test(weekLabel.main) && /周$/.test(weekLabel.sub), JSON.stringify(weekLabel));

  // zoom out to 2 px/day: month tier
  c = await wrapCenter();
  await pinch(cdp, c.cx, c.cy, 50, 10);
  await page.waitForTimeout(220);
  px = await chartPx(page);
  const monthLabel = await page.evaluate(() => ({
    main: document.querySelector(".axis-tick .tick-main")?.textContent ?? "",
    sub: document.querySelector(".axis-tick .tick-sub")?.textContent ?? "",
  }));
  check("pinching further to 2 px/day stays continuous", Math.abs(px - 2) < 0.2, String(px));
  check("2 px/day uses month ticks", /月$/.test(monthLabel.main), JSON.stringify(monthLabel));

  // changing a parameter on a phone returns to the today-focus scale
  await page.locator(".params-btn").click();
  await page.waitForTimeout(260);
  await page.locator('.params-pop .chip[data-row="compact"]').click();
  await page.waitForTimeout(320);
  px = await chartPx(page);
  check("changing an option resets a phone to the focus scale", Math.abs(px - 32) < 0.3, String(px));
  await page.close();
}

// 4b) Phones can keep pinching into hourly slots (up to 2400 px/day = 100 px/hour), and drag there snaps to 15 minutes.
{
  const { page, cdp } = await openPage("?root=1&narrow=1&timed=1");
  const wrapCenter = () =>
    page.evaluate(() => {
      const r = document.querySelector(".chart-scroll").getBoundingClientRect();
      return { cx: r.left + r.width / 2, cy: r.top + 120 };
    });
  const hourInfo = () =>
    page.evaluate(() => ({
      step: document.querySelector(".timeline").dataset.step,
      mains: [...document.querySelectorAll(".axis-tick .tick-main")].map((n) => n.textContent ?? ""),
      labels: document.querySelectorAll(".axis-tick").length,
      marks: document.querySelectorAll(".ruler-tick").length,
      layers: document.querySelectorAll(".hour-axis").length,
      h1: (() => {
        const el = document.querySelector('.bar[data-task="h1"]');
        return el ? { left: parseFloat(el.style.left), width: parseFloat(el.style.width) } : null;
      })(),
    }));

  // 32 → 256 px/day (8×): now in the hourly tier, 3 days of slots in the window but sparse labels at ~10.7 px/hour.
  let c = await wrapCenter();
  await pinch(cdp, c.cx, c.cy, 20, 160);
  await page.waitForTimeout(300);
  let px = await chartPx(page);
  let info = await hourInfo();
  check("pinching 8× from focus reaches 256 px/day", Math.abs(px - 256) < 3, String(px));
  check(
    "256 px/day switches the ruler to windowed hourly slots",
    info.step === "hour" &&
      info.marks % 24 === 0 &&
      info.marks <= 120 &&
      info.layers === 1 &&
      info.labels > 0 &&
      info.labels < info.marks &&
      info.mains.every((m) => /^\d{2}:00-\d{2}:00$/.test(m)),
    JSON.stringify({ step: info.step, labels: info.labels, marks: info.marks, first: info.mains.slice(0, 3) }),
  );

  // 256 → 1536 px/day (6×): 64 px/hour, still hourly.
  c = await wrapCenter();
  await pinch(cdp, c.cx, c.cy, 25, 150);
  await page.waitForTimeout(300);
  px = await chartPx(page);
  info = await hourInfo();
  check(
    "pinching on to 1536 px/day keeps continuous hourly zoom",
    Math.abs(px - 1536) < 12 && info.step === "hour" && info.mains.every((m) => /^\d{2}:00-\d{2}:00$/.test(m)),
    `${px} ${JSON.stringify(info.mains.slice(0, 2))}`,
  );

  // 1536 × 6.4 would exceed the ceiling: clamped at 100 px/hour, where every hourly slot fits its label.
  c = await wrapCenter();
  await pinch(cdp, c.cx, c.cy, 25, 160);
  await page.waitForTimeout(320);
  px = await chartPx(page);
  info = await hourInfo();
  const i9 = info.mains.indexOf("09:00-10:00");
  check("pinch zoom clamps at 2400 px/day (100 px/hour)", Math.abs(px - 2400) < 2, String(px));
  check(
    "at 100 px/hour every hour is labelled back to back (09:00-10:00 then 10:00-11:00)",
    info.step === "hour" && info.labels === info.marks && i9 >= 0 && info.mains[i9 + 1] === "10:00-11:00" && info.mains.includes("23:00-24:00"),
    JSON.stringify({ labels: info.labels, marks: info.marks, i9, around: info.mains.slice(Math.max(0, i9 - 1), i9 + 2) }),
  );
  check("a 09:00-10:00 task is 100 px wide at the clamped scale", info.h1 && Math.abs(info.h1.width - 100) < 0.6, JSON.stringify(info.h1));

  // Single-finger drag on the 09:00-10:00 bar: +25 px = +15 minutes.
  await page.evaluate(() => {
    window.__applied = [];
    document.querySelectorAll("#toast").forEach((n) => n.remove());
  });
  const r = await bringIntoView(page, "h1");
  const tx = r.left + r.width * 0.5;
  const ty = r.top + r.height / 2;
  await touch(cdp, "touchStart", [[tx, ty, 1]]);
  for (const dx of [10, 25]) {
    await touch(cdp, "touchMove", [[tx + dx, ty, 1]]);
    await page.waitForTimeout(40);
  }
  const dragTip = await page.evaluate(() => document.querySelector(".drag-tip")?.textContent ?? "");
  await touch(cdp, "touchEnd", []);
  await page.waitForTimeout(420);
  const applied = await appliedOf(page);
  check(
    "touch drag in the hourly view snaps to 15 minutes and writes start_time + due.time",
    /09:15–10:15/.test(dragTip) &&
      applied.length === 1 &&
      applied[0].id === "h1" &&
      applied[0].start_time === "09:15" &&
      applied[0].due?.time === "10:15",
    JSON.stringify({ dragTip, applied }),
  );
  await page.close();
}

// 4c) The phone bottom sheet also offers 按时段 directly: 80 px/hour day view with today leading.
{
  const { page } = await openPage("?root=1&narrow=1&timed=1");
  await page.locator(".params-btn").click();
  await page.waitForTimeout(260);
  const chip = page.locator('.params-pop .chip[data-tick="hour"]');
  const label = ((await chip.textContent()) ?? "").trim();
  check("phone options sheet has the 按时段 chip", (await chip.count()) === 1 && label === "按时段", label);
  await chip.click();
  await page.waitForTimeout(420);
  const state = await page.evaluate(() => {
    const wrap = document.querySelector(".chart-scroll");
    const ticks = [...document.querySelectorAll(".axis-tick")];
    const line = document.querySelector(".today-line").getBoundingClientRect();
    const wr = wrap.getBoundingClientRect();
    const h1 = document.querySelector('.bar[data-task="h1"]');
    return {
      step: document.querySelector(".timeline").dataset.step,
      labels: ticks.length,
      first: ticks[0]?.querySelector(".tick-main")?.textContent ?? "",
      h1w: h1 ? parseFloat(h1.style.width) : null,
      lineOffset: line.left + line.width / 2 - wr.left,
      sheetStillOpen: document.querySelectorAll(".params-pop").length === 1,
    };
  });
  check(
    "picking 按时段 on a phone opens at 80 px/hour (h1 = 80 px) with today's midnight leading",
    state.step === "hour" && state.h1w !== null && Math.abs(state.h1w - 80) < 0.6 && Math.abs(state.lineOffset - 44) <= 2,
    JSON.stringify(state),
  );
  check("hour slots are labelled in the phone sheet view too", /^\d{2}:00-\d{2}:00$/.test(state.first) && state.labels > 0, `${state.first} ×${state.labels}`);
  await page.close();
}

// 5) A second finger cancels a drag in progress and starts the pinch instead.
{
  const { page, cdp } = await openPage();
  await page.evaluate(() => {
    window.__applied = [];
  });
  const r = await bringIntoView(page, "t8");
  const x = r.left + r.width * 0.55;
  const y = r.top + r.height / 2;
  await touch(cdp, "touchStart", [[x, y, 1]]);
  await touch(cdp, "touchMove", [[x + 14, y, 1]]);
  await page.waitForTimeout(40);
  const dragging = await page.evaluate(() => document.querySelectorAll(".bar.dragging").length);
  await touch(cdp, "touchStart", [[x + 14, y, 1], [x + 90, y, 2]]);
  await page.waitForTimeout(50);
  const pinched = await page.evaluate(() => ({
    dragging: document.querySelectorAll(".bar.dragging").length,
    pinching: document.querySelector(".chart-scroll").classList.contains("pinching"),
  }));
  await touch(cdp, "touchMove", [[x - 6, y, 1], [x + 110, y, 2]]);
  await page.waitForTimeout(40);
  await touch(cdp, "touchEnd", []);
  await page.waitForTimeout(320);
  const applied = await appliedOf(page);
  check(
    "a second finger cancels a drag in progress and starts pinch zoom",
    dragging === 1 && pinched.dragging === 0 && pinched.pinching && applied.length === 0,
    JSON.stringify({ dragging, pinched, applied }),
  );
  await page.close();
}

// 6) Horizontal pan inertia, vertical page scroll, axis lock; grabbing a bar does not scroll.
{
  const { page, cdp } = await openPage("?root=1&narrow=1&many=30");
  const metrics = await page.evaluate(() => {
    const wrap = document.querySelector(".chart-scroll");
    wrap.scrollLeft = 300;
    window.scrollTo(0, 0);
    const r = wrap.getBoundingClientRect();
    return { left: r.left, top: r.top, width: r.width, height: r.height, sw: wrap.scrollWidth, cw: wrap.clientWidth };
  });
  await page.waitForTimeout(120);
  const y = metrics.top + 30;
  const startX = metrics.left + metrics.width - 40;

  await touch(cdp, "touchStart", [[startX, y, 1]]);
  for (const dx of [-10, -30, -70, -120, -170]) {
    await touch(cdp, "touchMove", [[startX + dx, y, 1]]);
    await page.waitForTimeout(12);
  }
  const releaseState = await page.evaluate(() => {
    const wrap = document.querySelector(".chart-scroll");
    return { left: wrap.scrollLeft, y: window.scrollY };
  });
  await touch(cdp, "touchEnd", []);
  await page.waitForTimeout(500);
  const afterState = await page.evaluate(() => {
    const wrap = document.querySelector(".chart-scroll");
    return { left: wrap.scrollLeft, y: window.scrollY };
  });
  check("horizontal swipe pans the timeline while the finger is down", releaseState.left > 380, JSON.stringify(releaseState));
  check("release keeps gliding with inertia", afterState.left > releaseState.left + 15 || afterState.left >= metrics.sw - metrics.cw - 1, `${releaseState.left} → ${afterState.left}`);
  check("horizontal panning never scrolls the page vertically", afterState.y === 0, String(afterState.y));

  // let the inertia settle before testing vertical swipes
  let stable = -1;
  for (let i = 0; i < 30; i++) {
    await page.waitForTimeout(120);
    const now = await page.evaluate(() => document.querySelector(".chart-scroll").scrollLeft);
    if (now === stable) break;
    stable = now;
  }

  // vertical swipe on empty chart area scrolls the page, not the timeline
  await page.evaluate(() => {
    window.scrollTo(0, 0);
    document.querySelector(".chart-scroll").scrollLeft = 500;
  });
  await page.waitForTimeout(100);
  const top0 = await page.evaluate(() => ({ s: document.querySelector(".chart-scroll").scrollLeft, y: window.scrollY }));
  const sx = metrics.left + 180;
  const sy = metrics.top + 24;
  await touch(cdp, "touchStart", [[sx, sy, 1]]);
  for (const dy of [-15, -40, -80, -120]) {
    await touch(cdp, "touchMove", [[sx + 4, sy + dy, 1]]);
    await page.waitForTimeout(16);
  }
  await touch(cdp, "touchEnd", []);
  await page.waitForTimeout(350);
  const top1 = await page.evaluate(() => ({ s: document.querySelector(".chart-scroll").scrollLeft, y: window.scrollY }));
  check("vertical swipe on the chart scrolls the page, not the timeline", top1.y > top0.y + 20 && Math.abs(top1.s - top0.s) < 2, JSON.stringify({ top0, top1 }));

  // vertical swipe starting on a bar must not reschedule it
  await page.evaluate(() => {
    window.scrollTo(0, 0);
    window.__applied = [];
  });
  const r = await bringIntoView(page, "t8");
  const scrollBefore = await page.evaluate(() => ({ s: document.querySelector(".chart-scroll").scrollLeft, y: window.scrollY }));
  const bx = r.left + r.width / 2;
  const by = r.top + r.height / 2;
  await touch(cdp, "touchStart", [[bx, by, 1]]);
  for (const dy of [12, 30, 60, 90]) {
    await touch(cdp, "touchMove", [[bx + 3, by + dy, 1]]);
    await page.waitForTimeout(16);
  }
  await touch(cdp, "touchEnd", []);
  await page.waitForTimeout(320);
  const applied = await appliedOf(page);
  const scrollAfter = await page.evaluate(() => window.scrollY);
  check("a vertical swipe starting on a bar never reschedules it", applied.length === 0, JSON.stringify(applied));
  check("a vertical swipe starting on a bar still scrolls the page", scrollAfter < scrollBefore.y - 10, `${scrollBefore.y} → ${scrollAfter}`);
  await page.close();
}

// 6) Phone row presets: compact bars are exactly 28 px tall and names stay readable.
{
  const { page } = await openPage();
  await page.locator(".params-btn").click();
  await page.waitForTimeout(260);
  await page.locator('.params-pop .chip[data-row="compact"]').click();
  await page.waitForTimeout(320);
  const compact = await page.evaluate(() => {
    const heights = [...document.querySelectorAll(".bar .bar-shape")].map((shape) => shape.getBoundingClientRect().height);
    return { min: Math.min(...heights), max: Math.max(...heights) };
  });
  check("compact phone rows draw 28 px bars", Math.abs(compact.min - 28) < 0.6 && Math.abs(compact.max - 28) < 0.6, JSON.stringify(compact));
  await page.locator('.params-pop .chip[data-row="roomy"]').click();
  await page.waitForTimeout(320);
  const roomy = await page.evaluate(() => Math.min(...[...document.querySelectorAll(".bar .bar-shape")].map((shape) => shape.getBoundingClientRect().height)));
  check("roomy phone rows draw 42 px bars", Math.abs(roomy - 42) < 0.6, String(roomy));
  await page.close();
}

check("no page errors", errors.length === 0, errors.join(" | "));
if (failed) process.exitCode = 1;
await browser.close();
