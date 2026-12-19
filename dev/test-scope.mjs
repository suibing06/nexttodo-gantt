// Scope & layouts: folder view vs all-folders, desktop scrolling/panning, phone read-only, bottom-sheet options, landscape rotation.
import { chromium } from "playwright";
const BASE = `http://127.0.0.1:${process.env.GANTT_PORT || "8899"}`;

const browser = await chromium.launch({ channel: "msedge" });
const errors = [];
const settle = (page, ms = 280) => page.waitForTimeout(ms);
async function open(query, viewport = { width: 1280, height: 900 }) {
  const page = await browser.newPage({ viewport });
  page.on("pageerror", (e) => errors.push(`${query}@${viewport.width}: ${e.message}`));
  await page.goto(`${BASE}/dev/test.html${query}`, { waitUntil: "networkidle" });
  await page.waitForTimeout(320);
  return page;
}
let failed = false;
function check(name, ok, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failed = true;
}
const titles = (page) => page.locator(".band-name .band-title").allTextContents();
const rectOf = (page, sel) =>
  page.evaluate((s) => {
    const el = document.querySelector(s);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
  }, sel);

// folder view
{
  const page = await open("");
  check("folder view has 2 bands", JSON.stringify(await titles(page)) === JSON.stringify(["内容计划", "发布执行"]), JSON.stringify(await titles(page)));
  check("folder view has 11 bars", (await page.locator(".bar").count()) === 11, String(await page.locator(".bar").count()));
  check("tasks from another folder stay out", (await page.locator('.bar[data-task="t10"]').count()) === 0);
  check("no vertical task column exists", (await page.locator(".axis-y").count()) === 0);
  check("every bar holds a name label", (await page.locator(".bar .bar-label").count()) === (await page.locator(".bar").count()));
  check("desktop scrollbar visible because the week view overflows", await page.evaluate(() => document.querySelector(".xbar")?.hidden === false));
  await page.close();
}

// short plan: everything fits, so the scrollbar stays hidden
{
  const page = await open("?short=1&root=1");
  const fit = await page.evaluate(() => {
    const w = document.querySelector(".chart-scroll");
    return { sw: w.scrollWidth, cw: w.clientWidth, hidden: document.querySelector(".xbar")?.hidden };
  });
  check("short plan fits on desktop and hides the scrollbar", (await page.locator(".bar").count()) === 2 && fit.sw <= fit.cw + 1 && fit.hidden === true, JSON.stringify(fit));
  check("short bars still show names inside", ((await page.locator(".bar-label").allTextContents()) ?? []).includes("短计划一"));
  await page.close();
}

// all folders page
{
  const page = await open("?root=1");
  check("all-folders page has 3 bands", JSON.stringify(await titles(page)) === JSON.stringify(["内容计划", "发布执行", "运营活动"]), JSON.stringify(await titles(page)));
  check("all-folders page has 14 bars", (await page.locator(".bar").count()) === 14);
  check("both undated tasks listed", (await page.locator(".no-due nt-task").count()) === 2);
  check(
    "all three folder tints alternate",
    (await page.locator(".band-bg.even").count()) === 2 && (await page.locator(".band-bg.odd").count()) === 1,
  );
  await page.close();
}

// desktop panning: dragging empty chart space slides the timeline and the folder name stays pinned
{
  const page = await open("?root=1");
  const before = await page.evaluate(() => document.querySelector(".chart-scroll").scrollLeft);
  const wb = await page.locator(".chart-scroll").boundingBox();
  const x = wb.x + wb.width * 0.62;
  const y = wb.y + 48 + 10; // first band's header row, where no bar sits
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 90, y, { steps: 6 });
  const panning = await page.evaluate(() => document.querySelector(".chart-scroll").classList.contains("panning"));
  await page.mouse.up();
  await page.waitForTimeout(180);
  const after = await page.evaluate(() => document.querySelector(".chart-scroll").scrollLeft);
  check("dragging empty chart space pans the desktop timeline", after > before + 70 && panning, `${before} → ${after}`);
  const sticky = await page.evaluate(() => {
    const wrap = document.querySelector(".chart-scroll");
    const name = document.querySelector(".band-name");
    return { left: +(name.getBoundingClientRect().left - wrap.getBoundingClientRect().left).toFixed(1), scroll: wrap.scrollLeft };
  });
  check("folder name stays pinned at the left while scrolled", sticky.scroll > 70 && Math.abs(sticky.left - 12) <= 1.5, JSON.stringify(sticky));
  await page.close();
}

// English + dark
{
  const page = await open("?root=1&lang=en&dark=1");
  const legend = (await page.locator(".legend").textContent()) ?? "";
  check("english legend", legend.includes("In progress") && legend.includes("Overdue"), legend);
  check("dark scheme applied", (await page.locator("#app").getAttribute("data-scheme")) === "dark");
  check("english week labels", ((await page.locator(".tick-sub").first().textContent()) ?? "").startsWith("W"));
  await page.close();
}

// long span: auto tick becomes month and the month scale fits without scrolling
{
  const page = await open("?root=1&long=1");
  const mains = await page.locator(".axis-tick .tick-main").allTextContents();
  check("auto ticks switch to months on a 115-day span", JSON.stringify(mains) === JSON.stringify(["11月", "12月", "1月", "2月", "3月"]), JSON.stringify(mains));
  check("month scale fits on desktop without a scrollbar", await page.evaluate(() => document.querySelector(".xbar")?.hidden === true));
  await page.close();
}

// multi-year span: auto tick becomes year, and desktop scrolls again
{
  const page = await open("?root=1&multi=1");
  const mains = await page.locator(".axis-tick .tick-main").allTextContents();
  check("auto ticks switch to years on a multi-year span", JSON.stringify(mains) === JSON.stringify(["2026年", "2027年", "2028年", "2029年"]), JSON.stringify(mains));
  check("multi-year scale overflows and shows the desktop scrollbar", await page.evaluate(() => document.querySelector(".xbar")?.hidden === false));
  await page.close();
}

// phone portrait: read-only, touch-scrollable, names inside bars, options as a bottom sheet on screen
{
  const page = await open("?root=1&narrow=1", { width: 390, height: 844 });
  check("phone has no edge grips", (await page.locator(".edge").count()) === 0);
  check("phone uses touch panning instead of a scrollbar", (await page.locator(".xbar").count()) === 0);
  check("phone has no vertical task column", (await page.locator(".axis-y").count()) === 0);
  const touchAction = await page.evaluate(() => getComputedStyle(document.querySelector(".bar")).touchAction);
  check("phone bars allow finger panning", touchAction !== "none" && touchAction.includes("pan"), touchAction);
  check("phone hides the desktop hint", (await page.evaluate(() => getComputedStyle(document.querySelector(".hint")).display)) === "none");
  check("phone bars carry their names", (await page.locator(".bar-label").count()) === 14 && (await page.locator(".bar-label").first().textContent()) !== "");
  const ax = await page.evaluate(() => {
    const axis = document.querySelector(".axis-x").getBoundingClientRect();
    const plot = document.querySelector(".plot").getBoundingClientRect();
    return axis.bottom <= plot.top + 1;
  });
  check("phone keeps time axis on top", ax);
  const sc = await page.evaluate(() => {
    const w = document.querySelector(".chart-scroll");
    const before = w.scrollLeft;
    w.scrollLeft = 140;
    return { sw: w.scrollWidth, cw: w.clientWidth, before, after: w.scrollLeft };
  });
  check("phone chart scrolls sideways", sc.sw > sc.cw + 40 && sc.after > 50, JSON.stringify(sc));
  await settle(page, 150);
  // dragging a visible bar does nothing (read-only)
  await page.evaluate(() => {
    window.__applied = [];
  });
  const pt = await page.evaluate(() => {
    for (const bar of document.querySelectorAll(".bar")) {
      const r = bar.getBoundingClientRect();
      const x = r.left + r.width / 2;
      const y = r.top + r.height / 2;
      if (x > 20 && x < innerWidth - 20 && y > 90 && y < innerHeight - 80) return { x, y };
    }
    return null;
  });
  if (pt) {
    await page.mouse.move(pt.x, pt.y);
    await page.mouse.down();
    await page.mouse.move(pt.x + 50, pt.y, { steps: 4 });
    await page.waitForTimeout(80);
    await page.mouse.up();
    await page.waitForTimeout(150);
  }
  check("phone drag writes nothing", ((await page.evaluate(() => window.__applied || [])).length) === 0, JSON.stringify(pt));

  await page.locator(".params-btn").click();
  await settle(page);
  const sheet = await rectOf(page, ".params-pop");
  check(
    "phone options open as a bottom sheet fully on screen",
    !!sheet && sheet.left >= 0 && sheet.right <= 390.5 && sheet.top >= 0 && sheet.bottom <= 844,
    JSON.stringify(sheet),
  );
  check(
    "sheet has backdrop, grabber and fixed position",
    (await page.locator(".sheet-backdrop").count()) === 1 &&
      (await page.locator(".params-pop .pop-grab").count()) === 1 &&
      (await page.evaluate(() => getComputedStyle(document.querySelector(".params-pop")).position)) === "fixed",
  );
  await page.locator('.params-pop .chip[data-tick="custom"]').click();
  await settle(page);
  const sheet2 = await rectOf(page, ".params-pop");
  const custom = await rectOf(page, ".params-pop .custom-row");
  check(
    "custom interval row is reachable inside the sheet",
    !!sheet2 && !!custom && custom.bottom <= 844 && custom.top >= sheet2.top,
    JSON.stringify({ sheet2, custom }),
  );
  const sw = await rectOf(page, ".params-pop .switch");
  check("switch stays a 48×44 target on a phone", !!sw && sw.width === 48 && sw.height === 44, JSON.stringify(sw));
  await page.mouse.click(8, 8); // backdrop above the sheet
  await settle(page);
  check("tapping outside closes the sheet", (await page.locator(".params-pop").count()) === 0);
  await page.close();
}

// phone landscape: whole plan fits without scrolling, axis on top, sheet still fits
{
  const page = await open("?root=1&narrow=1", { width: 844, height: 390 });
  const fit = await page.evaluate(() => {
    const w = document.querySelector(".chart-scroll");
    const axis = document.querySelector(".axis-x").getBoundingClientRect();
    const plot = document.querySelector(".plot").getBoundingClientRect();
    return { sw: w.scrollWidth, cw: w.clientWidth, top: axis.bottom <= plot.top + 1, bars: document.querySelectorAll(".bar").length };
  });
  check("landscape shows the whole chart with the axis on top", fit.top && fit.bars === 14 && fit.sw <= fit.cw + 1, JSON.stringify(fit));
  await page.locator(".params-btn").click();
  await settle(page);
  const sheet = await rectOf(page, ".params-pop");
  check("landscape sheet fits inside the short viewport", !!sheet && sheet.left >= 0 && sheet.right <= 844.5 && sheet.top >= 0 && sheet.bottom <= 390, JSON.stringify(sheet));
  const scrollable = await page.evaluate(() => {
    const p = document.querySelector(".params-pop");
    p.scrollTop = 9999;
    const close = p.querySelector(".pop-close").getBoundingClientRect();
    return { scrolled: p.scrollTop > 0 || p.scrollHeight <= p.clientHeight, closeVisible: close.top >= 0 && close.bottom <= innerHeight };
  });
  check("landscape sheet can scroll and still reach its close button", scrollable.scrolled, JSON.stringify(scrollable));
  await page.locator(".params-pop .pop-close").click();
  await settle(page);
  check("close button works in landscape", (await page.locator(".params-pop").count()) === 0);
  await page.close();
}

// rotation on one page: portrait → landscape → portrait redraws and keeps working
{
  const page = await open("?root=1&narrow=1", { width: 390, height: 844 });
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForTimeout(450);
  const land = await page.evaluate(() => {
    const w = document.querySelector(".chart-scroll");
    return {
      bars: document.querySelectorAll(".bar").length,
      fits: w.scrollWidth <= w.clientWidth + 1,
      axisTop: document.querySelector(".axis-x").getBoundingClientRect().bottom <= document.querySelector(".plot").getBoundingClientRect().top + 1,
    };
  });
  check("rotating to landscape redraws and fits the plan", land.bars === 14 && land.fits && land.axisTop, JSON.stringify(land));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(450);
  const port = await page.evaluate(() => {
    const w = document.querySelector(".chart-scroll");
    return {
      bars: document.querySelectorAll(".bar").length,
      overflow: w.scrollWidth > w.clientWidth,
    };
  });
  check("rotating back to portrait redraws and scrolls again", port.bars === 14 && port.overflow, JSON.stringify(port));
  await page.close();
}

// empty
{
  const page = await open("?empty=1");
  check("empty state shown", (await page.locator(".empty-box nt-empty").count()) === 1 && (await page.locator(".bar").count()) === 0);
  await page.close();
}

check("no page errors", errors.length === 0, errors.join(" | "));
if (failed) process.exitCode = 1;
await browser.close();
