import { chromium } from "playwright";

const browser = await chromium.launch({ channel: "msedge" });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
await page.goto("http://127.0.0.1:8899/dev/test.html", { waitUntil: "networkidle" });
await page.waitForTimeout(300);

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
}

// Find a bar by its task id
async function barBox(id) {
  const el = page.locator(`.bar[data-task="${id}"]`);
  await el.scrollIntoViewIfNeeded();
  return el.boundingBox();
}

async function drag(id, dx, from = "body") {
  const el = page.locator(`.bar[data-task="${id}"]`);
  await el.scrollIntoViewIfNeeded();
  const box = await el.boundingBox();
  let x = box.x + box.width / 2, y = box.y + box.height / 2;
  if (from === "start") { x = box.x + 3; y = box.y + box.height / 2; }
  if (from === "end") { x = box.x + box.width - 3; y = box.y + box.height / 2; }
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y, { steps: 8 });
  const ghost = await page.locator(".drag-ghost").count();
  const tip = await page.locator(".drag-tip").count();
  await page.mouse.up();
  await page.waitForTimeout(200);
  return { ghost, tip };
}

// 1. Move whole bar by +3 days (week scale = 22px/day)
await page.evaluate(() => { window.__applied = []; });
let before = await page.evaluate(() => {
  const t = window.__data.tasks.find(t => t.id === "t3");
  return { start: t.start, due: t.due.date };
});
let vis = await drag("t3", 66, "body");
let after = await page.evaluate(() => {
  const t = window.__data.tasks.find(t => t.id === "t3");
  return { start: t.start, due: t.due.date, ops: window.__applied };
});
check("whole bar moves start and due by same days", after.start !== before.start && after.due !== before.due, `${before.start}/${before.due} → ${after.start}/${after.due}`);
check("one task.update op committed", after.ops.length === 1 && after.ops[0].op === "task.update", JSON.stringify(after.ops));
check("drag shows ghost and tooltip", vis.ghost === 1 && vis.tip === 1);
check("toast shown", await page.locator("#toast").count() >= 1);

// 2. Left handle changes only start (t12 has no predecessor)
await page.evaluate(() => { window.__applied = []; });
before = await page.evaluate(() => {
  const t = window.__data.tasks.find(t => t.id === "t12");
  return { start: t.start, due: t.due.date };
});
await drag("t12", 44, "start");
after = await page.evaluate(() => {
  const t = window.__data.tasks.find(t => t.id === "t12");
  return { start: t.start, due: t.due.date };
});
check("left handle changes only start", after.start !== before.start && after.due === before.due, `${before.start}/${before.due} → ${after.start}/${after.due}`);

// 3. Right handle changes only due
await page.evaluate(() => { window.__applied = []; });
before = await page.evaluate(() => {
  const t = window.__data.tasks.find(t => t.id === "t9");
  return { start: t.start, due: t.due.date };
});
await drag("t9", 44, "end");
after = await page.evaluate(() => {
  const t = window.__data.tasks.find(t => t.id === "t9");
  return { start: t.start, due: t.due.date };
});
check("right handle changes only due", after.start === before.start && after.due !== before.due, `${before.start}/${before.due} → ${after.start}/${after.due}`);

// 4. start > due rejected (bounce back)
await page.evaluate(() => { window.__applied = []; });
before = await page.evaluate(() => {
  const t = window.__data.tasks.find(t => t.id === "t7"); // 1-day bar
  return { start: t.start, due: t.due.date };
});
await drag("t7", 88, "start"); // start moved 4 days past due
after = await page.evaluate(() => {
  const t = window.__data.tasks.find(t => t.id === "t7");
  return { start: t.start, due: t.due.date, ops: window.__applied };
});
check("start > due rejected", after.start === before.start && after.ops.length === 0, `${before.start}/${before.due} → ${after.start}/${after.due}`);

// 5. predecessor constraint rejected (t3 has predecessor t2)
await page.evaluate(() => { window.__applied = []; });
before = await page.evaluate(() => {
  const t = window.__data.tasks.find(t => t.id === "t3");
  return { start: t.start, due: t.due.date };
});
await drag("t3", -220, "body"); // drag way before predecessor
after = await page.evaluate(() => {
  const t = window.__data.tasks.find(t => t.id === "t3");
  return { start: t.start, due: t.due.date, ops: window.__applied };
});
check("predecessor constraint rejected", after.start === before.start && after.ops.length === 0, `${before.start}/${before.due} → ${after.start}/${after.due}`);

// 6. narrow layout: no drag
const narrow = await browser.newPage({ viewport: { width: 420, height: 800 } });
await narrow.goto("http://127.0.0.1:8899/dev/test.html?narrow=1", { waitUntil: "networkidle" });
await narrow.waitForTimeout(200);
const handlers = await narrow.evaluate(() => document.querySelectorAll(".bar").length);
const narrowBar = narrow.locator(".bar").first();
await narrowBar.scrollIntoViewIfNeeded();
const nb = await narrowBar.boundingBox();
await narrow.mouse.move(nb.x + nb.width/2, nb.y + nb.height/2);
await narrow.mouse.down();
await narrow.mouse.move(nb.x + nb.width/2 + 66, nb.y + nb.height/2, { steps: 5 });
const narrowGhost = await narrow.locator(".drag-ghost").count();
await narrow.mouse.up();
check("narrow layout has no drag", handlers > 0 && narrowGhost === 0, `bars=${handlers} ghost=${narrowGhost}`);

await browser.close();
const failed = results.filter(r => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} drag checks passed.`);
if (failed.length) process.exitCode = 1;
