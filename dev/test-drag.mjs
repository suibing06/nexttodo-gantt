// Drag: move a whole bar, resize one end, reject start > due, all through the real pointer events.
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

const px = await page.evaluate(() => {
  const bar = document.querySelector('.bar[data-task="t3"]');
  return parseFloat(bar.style.width) / 7; // 拍摄排期 is 7 days inclusive (-5..1)
});

async function dragBar(id, deltaDays, edge = "body") {
  const el = page.locator(`.bar[data-task="${id}"]`);
  await el.scrollIntoViewIfNeeded();
  const box = await el.boundingBox();
  let x = box.x + box.width / 2;
  let y = box.y + box.height / 2;
  if (edge === "start") x = box.x + 2;
  if (edge === "due") x = box.x + box.width - 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + deltaDays * px, y, { steps: 8 });
  const seen = await page.evaluate(() => ({
    dragging: document.querySelectorAll(".bar.dragging").length,
    invalid: document.querySelectorAll(".bar.dragging.invalid").length,
    transform: document.querySelector(".bar.dragging")?.getAttribute("transform") ?? "",
    tip: document.querySelector(".drag-tip")?.textContent ?? "",
  }));
  await page.mouse.up();
  await page.waitForTimeout(250);
  return seen;
}

const task = (id) =>
  page.evaluate(
    (tid) => {
      const t = window.__data.tasks.find((x) => x.id === tid);
      return { start: t.start, due: t.due?.date ?? null, ops: (window.__applied || []).slice() };
    },
    id,
  );

// 1. Move whole bar +3 days
await page.evaluate(() => {
  window.__applied = [];
  document.querySelectorAll("#toast").forEach((n) => n.remove());
});
const before3 = await task("t3");
const seen3 = await dragBar("t3", 3, "body");
const after3 = await task("t3");
const dayDiff = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
check(
  "whole bar moves start and due by 3 days",
  dayDiff(before3.start, after3.start) === 3 && dayDiff(before3.due, after3.due) === 3,
  `${before3.start}/${before3.due} → ${after3.start}/${after3.due}`,
);
check("one task.update op committed", after3.ops.length === 1 && after3.ops[0].op === "task.update", JSON.stringify(after3.ops));
check("the bar itself previews with a transform while dragging", seen3.dragging === 1 && /translate\(/.test(seen3.transform) && seen3.tip.length > 0, `${seen3.transform} ${seen3.tip}`);
check("toast after drop", (await page.locator("#toast").count()) === 1 && ((await page.locator("#toast").textContent()) || "").includes("可撤销"));

// 2. Drag right edge += 2 days: only due changes
await page.evaluate(() => {
  window.__applied = [];
});
const before4 = await task("t4");
await dragBar("t4", 2, "due");
const after4 = await task("t4");
check("right edge changes only due", after4.start === before4.start && after4.due !== before4.due, `${before4.start}/${before4.due} → ${after4.start}/${after4.due}`);

// 3. Drag left edge of t6 (13..14) +5 days: would pass due → rejected, nothing written
await page.evaluate(() => {
  window.__applied = [];
  document.querySelectorAll("#toast").forEach((n) => n.remove());
});
const before6 = await task("t6");
const seen6 = await dragBar("t6", 5, "start");
const after6 = await task("t6");
check("invalid drag marks the dragged bar and writes nothing", seen6.invalid === 1 && /不能晚于截止|after due/.test(seen6.tip), seen6.tip);
check("invalid drag writes nothing", after6.ops.length === 0 && after6.start === before6.start && after6.due === before6.due);
check("invalid drag explains via toast", ((await page.locator("#toast").textContent()) || "").includes("开始不能晚于截止"));

// 4. Hit areas of the edge grips exist on desktop, and bars take the pointer for dragging
check("bars carry edge grips on desktop", (await page.locator(".bar .edge-l").count()) === (await page.locator(".bar").count()));
const touchAction = await page.evaluate(() => getComputedStyle(document.querySelector(".bar")).touchAction);
check("desktop bars disable touch panning while dragging", touchAction === "none", touchAction);
check("no page errors", errors.length === 0, errors.join(" | "));

if (failed) process.exitCode = 1;
await browser.close();
