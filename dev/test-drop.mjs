// Dragging an undated task onto the chart: desktop press-drag, phone long-press,
// day/15-minute snapping, folder re-assignment from the drop row, and cancel.
import { chromium } from "playwright";
const BASE = `http://127.0.0.1:${process.env.GANTT_PORT || "8899"}`;

const browser = await chromium.launch({ channel: "msedge" });
const errors = [];
let failed = false;
function check(name, ok, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failed = true;
}

async function openPage(query = "?root=1") {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.on("pageerror", (e) => errors.push(`${query}: ${e.message}`));
  await page.goto(`${BASE}/dev/test.html${query}`, { waitUntil: "networkidle" });
  await page.waitForTimeout(320);
  return page;
}

/** Geometry for a drop: row centre, plot bounds, timeline left, and a tick to aim at. */
async function geometry(page) {
  return page.evaluate(() => {
    const row = document.querySelector('.no-due-task[data-task="t16"]');
    const rr = row.getBoundingClientRect();
    const plot = document.querySelector(".plot").getBoundingClientRect();
    const timeline = document.querySelector(".timeline").getBoundingClientRect();
    const ticks = [...document.querySelectorAll(".axis-tick")].map((n) => ({
      main: n.querySelector(".tick-main")?.textContent ?? "",
      x: parseFloat(n.style.left) + 6,
    }));
    return {
      row: { x: rr.x + 60, y: rr.y + rr.height / 2 },
      plot: { x: plot.x, y: plot.y, right: plot.right, bottom: plot.bottom },
      timelineLeft: timeline.x,
      ticks,
    };
  });
}

// 1) Desktop: drop onto a specific day tick inside the first folder band.
{
  const page = await openPage();
  const geo = await geometry(page);
  const tick = geo.ticks.find((t) => t.x > 120 && /^\d\d-\d\d$/.test(t.main));
  check("a day tick is available to aim at", Boolean(tick), JSON.stringify(geo.ticks.slice(0, 4)));
  const targetX = geo.timelineLeft + tick.x + 2;
  const targetY = geo.plot.y + 60; // first band
  await page.evaluate(() => { window.__applied = []; });
  await page.mouse.move(geo.row.x, geo.row.y);
  await page.mouse.down();
  await page.mouse.move((geo.row.x + targetX) / 2, (geo.row.y + targetY) / 2, { steps: 4 });
  await page.mouse.move(targetX, targetY, { steps: 5 });
  const ghost = await page.locator(".drop-ghost").count();
  await page.mouse.up();
  await page.waitForTimeout(380);
  const applied = await page.evaluate(() => window.__applied || []);
  check("a ghost previews the drop target", ghost === 1, String(ghost));
  check("drop writes one task.update with due and folder", applied.length === 1 && applied[0].op === "task.update" && applied[0].id === "t16" && Boolean(applied[0].due?.date) && applied[0].folder_id === "folder-a", JSON.stringify(applied));
  check("dropped task leaves the no-date list", (await page.locator('.no-due-task[data-task="t16"]').count()) === 0);
  check("drop shows a toast", ((await page.locator("#toast").textContent()) || "").includes("已安排到"));
  check("dropped task now has a bar", (await page.locator('.bar[data-task="t16"]').count()) === 1);
  await page.close();
}

// 1b) Dropping onto a lower band re-assigns the folder (option 2B).
{
  const page = await openPage();
  const geo = await geometry(page);
  const band = await page.evaluate(() => {
    const bg = document.querySelectorAll(".band-bg")[1];
    return { top: parseFloat(bg.style.top) || 0 };
  });
  await page.evaluate(() => { window.__applied = []; });
  await page.mouse.move(geo.row.x, geo.row.y);
  await page.mouse.down();
  await page.mouse.move(geo.row.x + 40, geo.plot.y + band.top + 60, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(350);
  const applied = await page.evaluate(() => window.__applied || []);
  check("dropping on a lower band changes folder_id", applied.length === 1 && applied[0].folder_id === "folder-b", JSON.stringify(applied));
  await page.close();
}

// 2) Drop outside the plot cancels and writes nothing.
{
  const page = await openPage();
  const geo = await geometry(page);
  await page.evaluate(() => { window.__applied = []; });
  await page.mouse.move(geo.row.x, geo.row.y);
  await page.mouse.down();
  await page.mouse.move(geo.row.x + 40, geo.row.y - 40, { steps: 3 });
  await page.mouse.up();
  await page.waitForTimeout(200);
  const applied = await page.evaluate(() => window.__applied || []);
  check("drop outside the timeline writes nothing", applied.length === 0 && (await page.locator('.no-due-task[data-task="t16"]').count()) === 1, JSON.stringify(applied));
  await page.close();
}

// 3) Hourly scale: 15-minute snapping and due.time in the patch.
{
  const page = await openPage("?root=1&timed=1");
  await page.locator(".params-btn").click();
  await page.waitForTimeout(220);
  await page.locator('.params-pop .chip[data-tick="hour"]').click();
  await page.waitForTimeout(350);
  await page.locator(".params-pop .pop-close").click();
  await page.waitForTimeout(200);
  const geo = await geometry(page);
  await page.evaluate(() => { window.__applied = []; });
  await page.mouse.move(geo.row.x, geo.row.y);
  await page.mouse.down();
  await page.mouse.move(geo.timelineLeft + 900, geo.plot.y + 60, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(350);
  const applied = await page.evaluate(() => window.__applied || []);
  check("hourly drop writes a 15-minute-snapped due time", applied.length === 1 && typeof applied[0]?.due?.time === "string" && /^(00|15|30|45)$/.test(applied[0].due.time.slice(3, 5)), JSON.stringify(applied));
  await page.close();
}

// 4) Phone: a short swipe scrolls / does nothing; a long press arms the drag and writes.
{
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(`phone: ${e.message}`));
  await page.goto(`${BASE}/dev/test.html?root=1&narrow=1`, { waitUntil: "networkidle" });
  await page.waitForTimeout(320);
  const cdp = await context.newCDPSession(page);
  const pts = (points) => points.map(([x, y, id], i) => ({ x, y, id: id ?? i + 1, radiusX: 2, radiusY: 2, force: 1 }));
  const touch = (type, points = []) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: pts(points) });
  // The no-date list sits below the chart; bring the row into view before touching it.
  await page.locator('.no-due-task[data-task="t16"]').scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);
  const geo = await geometry(page);

  // Quick swipe from the row: no long press, so no write.
  await page.evaluate(() => { window.__applied = []; });
  await touch("touchStart", [[geo.row.x, geo.row.y, 1]]);
  await touch("touchMove", [[geo.row.x + 50, geo.row.y + 40, 1]]);
  await touch("touchEnd", []);
  await page.waitForTimeout(180);
  check("phone quick swipe does not schedule the task", ((await page.evaluate(() => window.__applied || [])).length) === 0);

  // Long press, then drag into the plot.
  await page.evaluate(() => { window.__applied = []; });
  await touch("touchStart", [[geo.row.x, geo.row.y, 1]]);
  await page.waitForTimeout(380);
  const armed = await page.locator('.no-due-task[data-task="t16"].armed').count();
  await touch("touchMove", [[geo.timelineLeft + 300, geo.plot.y + 60, 1]]);
  await page.waitForTimeout(50);
  await touch("touchEnd", []);
  await page.waitForTimeout(380);
  const applied = await page.evaluate(() => window.__applied || []);
  check("phone long press arms the row", armed === 1, String(armed));
  check("phone long-press drag writes due + folder", applied.length === 1 && Boolean(applied[0]?.due?.date) && applied[0].folder_id === "folder-a", JSON.stringify(applied));
  await context.close();
}

// 5) Desktop: drag a dated bar back into the "no date" zone to clear its date.
{
  const page = await openPage();
  const geo = await page.evaluate(() => {
    const bar = document.querySelector('.bar[data-task="t8"]');
    const br = bar.getBoundingClientRect();
    const zone = document.querySelector(".no-due").getBoundingClientRect();
    return {
      bar: { x: br.x + br.width / 2, y: br.y + br.height / 2 },
      zone: { x: zone.x + 80, y: zone.y + zone.height / 2 },
    };
  });
  await page.evaluate(() => { window.__applied = []; });
  await page.mouse.move(geo.bar.x, geo.bar.y);
  await page.mouse.down();
  await page.mouse.move(geo.zone.x, geo.zone.y, { steps: 8 });
  const highlighted = await page.locator(".no-due.drop-target").count();
  const tip = await page.locator(".drag-tip").textContent();
  await page.mouse.up();
  await page.waitForTimeout(380);
  const applied = await page.evaluate(() => window.__applied || []);
  check("no-date zone highlights while dragging back", highlighted === 1 && (tip || "").includes("未设日期"), `${highlighted} ${tip}`);
  check("drag-back clears due/start/start_time in one write", applied.length === 1 && applied[0].op === "task.update" && applied[0].id === "t8" && applied[0].due === null && applied[0].start === null && applied[0].start_time === null, JSON.stringify(applied));
  check("drag-back shows a toast", ((await page.locator("#toast").textContent()) || "").includes("移回未设日期"));
  check("drag-back removes the bar and adds an undated row", (await page.locator('.bar[data-task="t8"]').count()) === 0 && (await page.locator('.no-due-task[data-task="t8"]').count()) === 1);
  await page.close();
}

// 6) Phone: a short vertical swipe on a bar still scrolls; a long press then drag down clears the date.
{
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(`phone-back: ${e.message}`));
  await page.goto(`${BASE}/dev/test.html?root=1&narrow=1`, { waitUntil: "networkidle" });
  await page.waitForTimeout(320);
  const cdp = await context.newCDPSession(page);
  const pts = (points) => points.map(([x, y, id], i) => ({ x, y, id: id ?? i + 1, radiusX: 2, radiusY: 2, force: 1 }));
  const touch = (type, points = []) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: pts(points) });
  // Bring a dated bar into view.
  for (let i = 0; i < 20; i++) {
    const ok = await page.evaluate(() => {
      const bar = document.querySelector('.bar[data-task="t8"]');
      if (!bar) return false;
      const r = bar.getBoundingClientRect();
      return r.top > 100 && r.bottom < innerHeight - 60;
    });
    if (ok) break;
    await page.evaluate(() => window.scrollBy(0, 160));
    await page.waitForTimeout(60);
  }
  const geo = await page.evaluate(() => {
    const bar = document.querySelector('.bar[data-task="t8"]').getBoundingClientRect();
    const zone = document.querySelector(".no-due").getBoundingClientRect();
    return {
      bar: { x: bar.x + bar.width / 2, y: bar.y + bar.height / 2 },
      zone: { x: zone.x + 60, y: zone.y + zone.height / 2 },
    };
  });
  // Long press on the bar, then drag down toward the bottom edge (the no-date zone).
  // A short swipe keeping the page scrollable is covered by dev/test-touch.mjs.
  await page.evaluate(() => { window.__applied = []; });
  await touch("touchStart", [[geo.bar.x, geo.bar.y, 1]]);
  await page.waitForTimeout(360);
  // After a long press the bar is armed; move down into the zone with small steps.
  const startY = geo.bar.y;
  const zoneY = Math.min(geo.zone.y, 844 - 20); // bottom edge is the reachable drop target
  await touch("touchMove", [[geo.bar.x + 2, startY + 20, 1]]);
  await page.waitForTimeout(30);
  await touch("touchMove", [[geo.zone.x, zoneY, 1]]);
  await page.waitForTimeout(40);
  await touch("touchEnd", []);
  await page.waitForTimeout(380);
  const applied = await page.evaluate(() => window.__applied || []);
  check("phone long-press drag-back clears the date", applied.length === 1 && applied[0].due === null, JSON.stringify(applied));
  await context.close();
}

check("no page errors", errors.length === 0, errors.join(" | "));
if (failed) process.exitCode = 1;
await browser.close();
