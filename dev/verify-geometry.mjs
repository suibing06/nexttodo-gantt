// Geometry: bars align with their dates, names sit inside bars, folder bands and the top axis line up.
import { chromium } from "playwright";
const BASE = `http://127.0.0.1:${process.env.GANTT_PORT || "8899"}`;

const browser = await chromium.launch({ channel: "msedge" });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
await page.goto(`${BASE}/dev/test.html`, { waitUntil: "networkidle" });
await page.waitForTimeout(300);

const res = await page.evaluate(() => {
  const DAY = 86400000;
  const dayOf = (iso) => {
    const [y, m, d] = iso.split("-").map(Number);
    return Math.floor(Date.UTC(y, m - 1, d) / DAY);
  };
  const data = window.__data;
  const bars = [...document.querySelectorAll(".bar")];
  const first = bars[0];
  const t0 = data.tasks.find((t) => t.id === first.dataset.task);
  const due0 = dayOf(t0.due.date);
  const start0 = t0.start ? Math.min(dayOf(t0.start), due0) : due0;
  const px = parseFloat(first.style.width) / (due0 - start0 + 1);
  const from = start0 - parseFloat(first.style.left) / px;
  // t3 (拍摄排期) is 7 days and wide enough to need no label widening, so it gives the exact px.
  const t3bar = document.querySelector('.bar[data-task="t3"]');
  const pxT3 = parseFloat(t3bar.style.width) / 7;

  const rows = bars.map((bar) => {
    const t = data.tasks.find((x) => x.id === bar.dataset.task);
    const due = dayOf(t.due.date);
    const start = t.start ? Math.min(dayOf(t.start), due) : due;
    const left = parseFloat(bar.style.left);
    const width = parseFloat(bar.style.width);
    const top = parseFloat(bar.style.top);
    const height = parseFloat(bar.style.height);
    const label = bar.querySelector(".bar-label");
    const labelW = label ? label.getBoundingClientRect().width : 0;
    const want = Math.max((due - start + 1) * px, Math.ceil(labelW + 16));
    return {
      id: t.id,
      title: t.title,
      label: label?.textContent ?? "",
      tone: ((bar.getAttribute("class") || "").match(/tone-(\w+)/) || [])[1],
      leftOK: Math.abs(left - (start - from) * px) < 0.7,
      widthOK: Math.abs(width - want) <= 2.5,
      widened: width > (due - start + 1) * px + 1,
      height,
    };
  });
  const today = dayOf(window.__today);
  const todayX = parseFloat(document.querySelector(".today-line").style.left) + 0.75;
  const axisX = document.querySelector(".axis-x").getBoundingClientRect();
  const plot = document.querySelector(".plot").getBoundingClientRect();
  const chip = document.querySelector(".today-chip").getBoundingClientRect();
  const firstTick = document.querySelector(".axis-tick").getBoundingClientRect();
  const wrap = document.querySelector(".chart-scroll");
  return {
    px: pxT3,
    rows,
    todayOK: Math.abs(todayX - ((today - from) * px + px / 2)) < 0.8,
    axisOnTop:
      axisX.bottom <= plot.top + 1 &&
      axisX.top < plot.top &&
      document.querySelector(".timeline").firstElementChild.classList.contains("axis-x"),
    chipInUpperLane:
      chip.top >= axisX.top - 0.5 &&
      chip.bottom <= firstTick.top + 3 &&
      chip.bottom <= axisX.bottom &&
      document.querySelector(".today-chip").textContent.trim() === "今天",
    hasVerticalAxis: document.querySelectorAll(".axis-y").length > 0,
    bands: [...document.querySelectorAll(".band-name")].map((n) => ({
      title: n.querySelector(".band-title")?.textContent ?? "",
      count: n.querySelector(".band-count")?.textContent ?? "",
    })),
    ticks: [...document.querySelectorAll(".axis-tick")].map((n) => ({
      main: n.querySelector(".tick-main")?.textContent ?? "",
      sub: n.querySelector(".tick-sub")?.textContent ?? "",
    })),
    rulerTicks: document.querySelectorAll(".ruler-tick").length,
    gridLines: document.querySelectorAll(".grid-line").length,
    barCount: bars.length,
    labelCount: document.querySelectorAll(".bar-label").length,
    undated: [...document.querySelectorAll(".no-due nt-task")].map((n) => n.getAttribute("task")),
    overflow: wrap.scrollWidth > wrap.clientWidth + 1,
    xbarHidden: document.querySelector(".xbar")?.hidden,
  };
});

let failed = false;
function check(name, ok, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failed = true;
}

check("no vertical task axis anymore", !res.hasVerticalAxis);
check("top time axis sits above the plot", res.axisOnTop);
check("today chip lives in the ruler's upper lane above the labels", res.chipInUpperLane);
check(
  "folder bands carry title and count",
  JSON.stringify(res.bands) ===
    JSON.stringify([
      { title: "内容计划", count: "8 项" },
      { title: "发布执行", count: "3 项" },
    ]),
  JSON.stringify(res.bands),
);
check("every bar carries its task name inside", res.labelCount === res.barCount && res.rows.every((r) => r.label === r.title));
check("every bar left edge matches its start", res.rows.every((r) => r.leftOK));
check("every bar width matches its day span or its label", res.rows.every((r) => r.widthOK));
check(
  "a two-day bar widens so its five-character name fits",
  res.rows.find((r) => r.id === "t6")?.widened === true && res.rows.find((r) => r.id === "t4")?.widened === false,
  JSON.stringify(res.rows.filter((r) => r.widened).map((r) => r.id)),
);
check("bar height for normal row is 22px", res.rows.every((r) => r.height === 22), String(res.rows[0]?.height));
check("today line sits at today", res.todayOK);
const tones = Object.fromEntries(res.rows.map((r) => [r.id, r.tone]));
check("status → tone", tones.t3 === "doing" && tones.t4 === "todo" && tones.t13 === "overdue" && tones.t1 === "done", JSON.stringify(tones));
check(
  "weekly ruler has two-line MM-DD + 第N周 labels",
  res.ticks.length >= 6 && res.ticks.every((t) => /^\d\d-\d\d$/.test(t.main) && /^第\d+周$/.test(t.sub)),
  JSON.stringify(res.ticks),
);
check("grid lines and ruler ticks match", res.gridLines === res.rulerTicks && res.rulerTicks >= 6, `${res.gridLines}/${res.rulerTicks}`);
check("undated tasks listed below", res.undated.length === 1 && res.undated[0] === "t16", JSON.stringify(res.undated));
check("desktop week view overflows so it can scroll", res.overflow && res.xbarHidden === false, `overflow=${res.overflow} xbarHidden=${res.xbarHidden}`);
check("no page errors", errors.length === 0, errors.join(" | "));

console.log(`\n${res.barCount} bars, px/day=${res.px.toFixed(2)}, ticks=${res.ticks.map((t) => t.main).join(" ")}`);
if (failed) process.exitCode = 1;
await browser.close();
