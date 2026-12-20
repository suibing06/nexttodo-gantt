// Options card: every tick scale (auto/day/week/month/year/custom), row height, show-completed toggle.
import { chromium } from "playwright";
const BASE = `http://127.0.0.1:${process.env.GANTT_PORT || "8899"}`;

const browser = await chromium.launch({ channel: "msedge" });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
await page.goto(`${BASE}/dev/test.html`, { waitUntil: "networkidle" });
await page.waitForTimeout(300);

let failed = false;
function check(name, ok, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failed = true;
}
const count = (sel) => page.locator(sel).count();
const stored = () => page.evaluate(() => window.nt.storage._v["gantt-params"] ?? null);
const labels = () =>
  page.evaluate(() =>
    [...document.querySelectorAll(".axis-tick")].map((n) => ({
      main: n.querySelector(".tick-main")?.textContent ?? "",
      sub: n.querySelector(".tick-sub")?.textContent ?? "",
    })),
  );
const settle = () => page.waitForTimeout(260);
const xbarState = () =>
  page.evaluate(() => {
    const bar = document.querySelector(".xbar");
    return bar ? bar.hidden : null;
  });

check("starts with all 11 dated bars", (await count(".bar")) === 11, String(await count(".bar")));
check("three done bars before toggling", (await count(".bar.tone-done")) === 3, String(await count(".bar.tone-done")));
check("desktop week view overflows so its scrollbar is visible from the start", (await xbarState()) === false);

// open options card
await page.locator(".params-btn").click();
await settle();
check("options card opens", (await count(".params-pop")) === 1);
const cardBox = await page.locator(".params-pop").boundingBox();
check(
  "desktop card stays inside the viewport",
  cardBox && cardBox.x >= 0 && cardBox.x + cardBox.width <= 1280 && cardBox.y >= 0 && cardBox.y + cardBox.height <= 900,
  JSON.stringify(cardBox),
);
check(
  "seven tick chips (auto, hourly, day, week, month, year, custom) + three row chips",
  (await page.locator(".chips .chip[data-tick]").count()) === 7 && (await page.locator(".chips .chip[data-row]").count()) === 3,
);
const swBox = await page.evaluate(() => {
  const sw = document.querySelector(".params-pop .switch");
  const track = sw.querySelector(".switch-track").getBoundingClientRect();
  const knob = sw.querySelector(".switch-knob").getBoundingClientRect();
  const s = sw.getBoundingClientRect();
  return {
    hitH: s.height,
    trackW: track.width,
    trackH: track.height,
    trackRadius: getComputedStyle(sw.querySelector(".switch-track")).borderRadius,
    knobW: knob.width,
    knobH: knob.height,
    knobRadius: getComputedStyle(sw.querySelector(".switch-knob")).borderRadius,
  };
});
check(
  "switch is a round pill + circle knob with a 44px hit area",
  swBox.hitH >= 44 &&
    swBox.trackW === 44 &&
    swBox.trackH === 26 &&
    swBox.knobW === 20 &&
    swBox.knobH === 20 &&
    swBox.trackRadius === "999px" &&
    swBox.knobRadius === "999px",
  JSON.stringify(swBox),
);

// monthly
await page.locator('.params-pop .chip[data-tick="month"]').click();
await settle();
check(
  "monthly ticks read 11月 / 12月 / 1月 with years",
  JSON.stringify(await labels()) ===
    JSON.stringify([
      { main: "11月", sub: "2026" },
      { main: "12月", sub: "2026" },
      { main: "1月", sub: "2027" },
    ]),
  JSON.stringify(await labels()),
);
check("tick choice persisted", (await stored())?.tick === "month", JSON.stringify(await stored()));
check("card survives the redraw", (await count(".params-pop")) === 1);
check("month scale fits on desktop so the scrollbar hides", (await xbarState()) === true);

// yearly
await page.locator('.params-pop .chip[data-tick="year"]').click();
await settle();
check(
  "yearly ticks read 2026年 / 2027年",
  JSON.stringify(await labels()) ===
    JSON.stringify([
      { main: "2026年", sub: "" },
      { main: "2027年", sub: "" },
    ]),
  JSON.stringify(await labels()),
);
check("year choice persisted", (await stored())?.tick === "year");

// daily
await page.locator('.params-pop .chip[data-tick="day"]').click();
await settle();
const dayLabels = await labels();
check(
  "daily ticks read MM-DD + weekday",
  dayLabels.length >= 20 && dayLabels.every((t) => /^\d\d-\d\d$/.test(t.main) && /^周[日一二三四五六]$/.test(t.sub)),
  JSON.stringify(dayLabels.slice(0, 3)),
);
const overflow = await page.evaluate(() => {
  const w = document.querySelector(".chart-scroll");
  return { sw: w.scrollWidth, cw: w.clientWidth };
});
check("daily scale overflows sideways so the scrollbar has work to do", overflow.sw > overflow.cw + 100, JSON.stringify(overflow));
const sb = await page.evaluate(() => {
  const bar = document.querySelector(".xbar");
  const track = bar.querySelector(".xbar-track").getBoundingClientRect();
  const thumb = bar.querySelector(".xbar-thumb").getBoundingClientRect();
  const wrap = document.querySelector(".chart-scroll");
  return {
    hidden: bar.hidden,
    role: bar.getAttribute("role"),
    trackW: track.width,
    thumbW: thumb.width,
    thumbH: thumb.height,
    left: wrap.scrollLeft,
  };
});
check(
  "desktop scrollbar appears with a proportional thumb when the chart overflows",
  sb.hidden === false && sb.role === "scrollbar" && sb.thumbW >= 36 && sb.thumbW < sb.trackW && sb.thumbH === 8,
  JSON.stringify(sb),
);
const th = await page.locator(".xbar-thumb").boundingBox();
await page.mouse.move(th.x + th.width / 2, th.y + th.height / 2);
await page.mouse.down();
await page.mouse.move(th.x + th.width / 2 - 70, th.y + th.height / 2, { steps: 5 });
await page.mouse.up();
await page.waitForTimeout(150);
const afterThumb = await page.evaluate(() => document.querySelector(".chart-scroll").scrollLeft);
check("dragging the scrollbar thumb scrolls the timeline", afterThumb < sb.left - 40, `${sb.left} → ${afterThumb}`);
const beforeWheel = afterThumb;
const wb = await page.locator(".chart-scroll").boundingBox();
await page.mouse.move(wb.x + wb.width / 2, wb.y + 90);
await page.mouse.wheel(0, -160);
await page.waitForTimeout(180);
const afterWheel = await page.evaluate(() => document.querySelector(".chart-scroll").scrollLeft);
check("desktop mouse wheel scrolls the timeline sideways", afterWheel < beforeWheel - 40, `${beforeWheel} → ${afterWheel}`);
check("day choice persisted", (await stored())?.tick === "day");

// custom interval
await page.locator('.params-pop .chip[data-tick="custom"]').click();
await settle();
check("custom row appears with current interval", (await count(".params-pop .custom-row")) === 1 && (await page.locator(".params-pop .step-input").inputValue()) === "7");
await page.locator('.params-pop .step-btn[aria-label="增加"]').click();
await settle();
check("plus button steps to 8 and persists", (await stored())?.custom === 8 && (await page.locator(".params-pop .step-input").inputValue()) === "8", JSON.stringify(await stored()));
await page.locator(".params-pop .step-input").fill("10");
await page.locator(".params-pop .step-input").press("Enter");
await settle();
check("typing 10 persists custom interval", (await stored())?.custom === 10, JSON.stringify(await stored()));
const gaps = await page.evaluate(() => {
  const xs = [...document.querySelectorAll(".ruler-tick")].map((n) => parseFloat(n.style.left));
  return xs.slice(1).map((x, i) => +(x - xs[i]).toFixed(2));
});
const pxNow = await page.evaluate(() => parseFloat(document.querySelector('.bar[data-task="t3"]').style.width) / 7);
check("custom ticks land every 10 days", gaps.length > 2 && gaps.every((g) => Math.abs(g - 10 * pxNow) < 0.8), `${JSON.stringify(gaps)} px=${pxNow}`);
await page.locator('.params-pop .step-btn[aria-label="减少"]').click();
await settle();
check("minus button steps back to 9", (await stored())?.custom === 9);

// compact rows
await page.locator('.params-pop .chip[data-row="compact"]').click();
await settle();
const barH = await page.evaluate(() => parseFloat(document.querySelector(".bar").style.height));
check("compact row height is 16px", barH === 16, String(barH));
check("row height persisted", (await stored())?.row === "compact");

// show filter: five independent switches (done / doing / todo / overdue / repeating) plus the no-date switch
check(
  "six show switches: four statuses, repeating and no-date, all on by default",
  (await page.locator(".params-pop .tone-row .switch").count()) === 6 &&
    (await page.locator('.params-pop .tone-row .switch[aria-checked="true"]').count()) === 6,
);
check(
  "no-date switch has its own row and is on by default",
  (await page.locator('.params-pop .tone-row[data-tone="no-due"] .switch[aria-checked="true"]').count()) === 1 &&
    (await page.locator(".no-due").count()) === 1,
);
check(
  "each status row has its tone dot and repeating has its own dot",
  (await page.locator(".params-pop .tone-row .legend-dot.tone-done").count()) === 1 &&
    (await page.locator(".params-pop .tone-row .legend-dot.tone-overdue").count()) === 1 &&
    (await page.locator(".params-pop .tone-row .legend-dot.kind-repeat").count()) === 1,
);
const showStored = async () => (await stored())?.show ?? null;

await page.locator('.params-pop .switch[data-tone="done"]').click();
await settle();
check("turning done off hides the 3 completed bars", (await count(".bar.tone-done")) === 0 && (await count(".bar")) === 8, `${await count(".bar.tone-done")}/${await count(".bar")}`);
const firstCount = await page.locator(".band-name .band-count").first().textContent();
check("band count updated to 6 items", firstCount === "6 项", String(firstCount));
check(
  "done switch reports off, its row looks muted and the filter persists",
  (await page.locator('.params-pop .switch[data-tone="done"]').getAttribute("aria-checked")) === "false" &&
    ((await page.locator('.params-pop .tone-row[data-tone="done"]').getAttribute("class")) ?? "").includes("off") &&
    JSON.stringify(await showStored()) === JSON.stringify({ done: false, doing: true, todo: true, overdue: true, repeat: true }),
  JSON.stringify(await showStored()),
);

await page.locator('.params-pop .switch[data-tone="overdue"]').click();
await settle();
check("turning overdue off hides the overdue bar", (await count(".bar.tone-overdue")) === 0 && (await count(".bar")) === 7, String(await count(".bar")));

await page.locator('.params-pop .switch[data-tone="doing"]').click();
await settle();
check("turning doing off hides the 3 in-progress bars", (await count(".bar.tone-doing")) === 0 && (await count(".bar")) === 4, String(await count(".bar")));

await page.locator('.params-pop .switch[data-tone="todo"]').click();
await settle();
check("turning every status off leaves no chart board", (await count(".bar")) === 0 && (await count(".board")) === 0);
const filtered = await page.evaluate(() => ({
  title: document.querySelector(".empty-box nt-empty")?.firstChild?.textContent ?? "",
  sub: document.querySelector(".empty-box .empty-sub")?.textContent ?? "",
  icon: document.querySelector(".empty-box nt-empty")?.getAttribute("icon") ?? "",
}));
check("a filter-specific empty message replaces the normal one", filtered.title === "当前筛选下没有事项" && filtered.sub === "在「参数」里打开要显示的内容" && filtered.icon === "filter-variant", JSON.stringify(filtered));
check("options card stays open while everything is filtered out", (await count(".params-pop")) === 1);

await page.locator('.params-pop .switch[data-tone="done"]').click();
await settle();
check("turning done back on restores its 3 bars", (await count(".bar")) === 3 && (await count(".bar.tone-done")) === 3 && (await count(".board")) === 1, String(await count(".bar")));

// no-date switch: hides the undated section without touching the bars, and persists
await page.locator('.params-pop .switch[data-tone="no-due"]').click();
await settle();
check(
  "turning no-date off hides the section and persists",
  (await count(".no-due")) === 0 && (await count(".bar")) === 3 && (await stored())?.showNoDue === false,
  JSON.stringify({ section: await count(".no-due"), stored: (await stored())?.showNoDue }),
);
// The undated sample tasks are "doing"/"todo", so bring those statuses back first.
await page.locator('.params-pop .switch[data-tone="doing"]').click();
await page.locator('.params-pop .switch[data-tone="todo"]').click();
await settle();
await page.locator('.params-pop .switch[data-tone="no-due"]').click();
await settle();
check("turning no-date back on restores the section", (await count(".no-due")) === 1 && (await stored())?.showNoDue === true);

// close
await page.locator(".params-pop .pop-close").click();
await settle();
check("close button closes the card", (await count(".params-pop")) === 0);

// repeating tasks: their own switch, independent of the status switches
const page2 = await browser.newPage({ viewport: { width: 1280, height: 900 } });
page2.on("pageerror", (e) => errors.push(`repeat: ${e.message}`));
await page2.goto(`${BASE}/dev/test.html?root=1&repeat=1`, { waitUntil: "networkidle" });
await page2.waitForTimeout(320);
check(
  "repeating tasks are drawn by default and marked",
  (await page2.locator(".bar[data-repeat]").count()) === 2 && (await page2.locator(".bar").count()) === 16,
  `${await page2.locator(".bar[data-repeat]").count()}/${await page2.locator(".bar").count()}`,
);
const repeatTip = (await page2.locator('.bar[data-task="r1"]').getAttribute("title")) ?? "";
check("repeating bar tooltip notes that it repeats", repeatTip.includes("重复事项"), repeatTip);
await page2.locator(".params-btn").click();
await page2.waitForTimeout(260);
await page2.locator('.params-pop .switch[data-tone="repeat"]').click();
await page2.waitForTimeout(280);
check(
  "turning repeating off hides both repeating bars",
  (await page2.locator(".bar[data-repeat]").count()) === 0 && (await page2.locator(".bar").count()) === 14,
  String(await page2.locator(".bar").count()),
);
check("repeat switch persisted off", (await page2.evaluate(() => window.nt.storage._v["gantt-params"]?.show?.repeat)) === false);
await page2.locator('.params-pop .switch[data-tone="repeat"]').click();
await page2.waitForTimeout(280);
await page2.locator('.params-pop .switch[data-tone="done"]').click();
await page2.waitForTimeout(280);
check(
  "status switches still apply to repeating tasks",
  (await page2.locator('.bar[data-task="r2"]').count()) === 0 && (await page2.locator('.bar[data-task="r1"]').count()) === 1,
  `r1=${await page2.locator('.bar[data-task="r1"]').count()} r2=${await page2.locator('.bar[data-task="r2"]').count()}`,
);
await page2.close();

// a save from the old single showDone switch still loads
const page3 = await browser.newPage({ viewport: { width: 1280, height: 900 } });
page3.on("pageerror", (e) => errors.push(`legacy: ${e.message}`));
await page3.goto(`${BASE}/dev/test.html?root=1&legacy=1`, { waitUntil: "networkidle" });
await page3.waitForTimeout(320);
check(
  "old showDone:false save hides only completed tasks",
  (await page3.locator(".bar").count()) === 11 && (await page3.locator(".bar.tone-done").count()) === 0,
  String(await page3.locator(".bar").count()),
);
await page3.locator(".params-btn").click();
await page3.waitForTimeout(260);
check(
  "old save leaves the other four switches on and no-date on",
  (await page3.locator('.params-pop .switch[data-tone="done"]').getAttribute("aria-checked")) === "false" &&
    (await page3.locator('.params-pop .switch[aria-checked="true"]').count()) === 5 &&
    (await page3.locator(".no-due").count()) === 1,
  String(await page3.locator('.params-pop .switch[aria-checked="true"]').count()),
);
await page3.close();

// a saved showNoDue:false keeps the section hidden on the next open
const page4 = await browser.newPage({ viewport: { width: 1280, height: 900 } });
page4.on("pageerror", (e) => errors.push(`nodue: ${e.message}`));
await page4.goto(`${BASE}/dev/test.html?root=1&nodue=0`, { waitUntil: "networkidle" });
await page4.waitForTimeout(320);
check("saved showNoDue:false hides the section on load", (await page4.locator(".no-due").count()) === 0);
await page4.locator(".params-btn").click();
await page4.waitForTimeout(260);
check(
  "saved showNoDue:false shows an off switch",
  (await page4.locator('.params-pop .switch[data-tone="no-due"]').getAttribute("aria-checked")) === "false",
);
await page4.close();

check("no page errors", errors.length === 0, errors.join(" | "));

if (failed) process.exitCode = 1;
await browser.close();
