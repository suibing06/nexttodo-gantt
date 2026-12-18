import { chromium } from "playwright";

const browser = await chromium.launch({ channel: "msedge" });
const results = [];
const check = (name, ok, detail) => { results.push({ name, ok }); console.log(`${ok ? "OK  " : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`); };

async function fresh() {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await page.goto("http://127.0.0.1:8899/dev/test.html", { waitUntil: "networkidle" });
  await page.waitForTimeout(250);
  return page;
}

async function connect(page, from, to) {
  const dot = page.locator(`.connect-dot[data-task="${from}"]`);
  const bar = page.locator(`.bar[data-task="${from}"]`);
  await bar.scrollIntoViewIfNeeded();
  // make dot visible by hovering the bar
  await bar.hover();
  const d = await dot.boundingBox();
  const target = page.locator(`.bar[data-task="${to}"]`);
  await target.scrollIntoViewIfNeeded();
  const t = await target.boundingBox();
  await page.mouse.move(d.x + d.width/2, d.y + d.height/2);
  await page.mouse.down();
  await page.mouse.move(t.x + t.width/2, t.y + t.height/2, { steps: 10 });
  const preview = await page.locator(".link-preview").count();
  const highlighted = await page.locator(".bar.link-target, .bar.link-bad").count();
  await page.mouse.up();
  await page.waitForTimeout(200);
  return { preview, highlighted };
}

// 1. New valid link (t11 -> t12; neither currently linked)
let page = await fresh();
await page.evaluate(() => { window.__applied = []; });
let before = await page.evaluate(() => window.__data.dependencies.length);
let vis = await connect(page, "t11", "t12");
let after = await page.evaluate(() => ({ count: window.__data.dependencies.length, ops: window.__applied }));
check("new dependency added via dep.add", after.count === before + 1 && after.ops[0]?.op === "dep.add", JSON.stringify(after.ops));
check("direction is before -> after", after.ops[0]?.before === "t11" && after.ops[0]?.after === "t12");
check("preview line and highlight shown", vis.preview === 1 && vis.highlighted >= 1);
await page.close();

// 2. Self link rejected
page = await fresh();
await page.evaluate(() => { window.__applied = []; });
await connect(page, "t3", "t3");
after = await page.evaluate(() => ({ count: window.__data.dependencies.length, ops: window.__applied }));
check("self link rejected", after.ops.length === 0, `ops=${after.ops.length}`);
await page.close();

// 3. Duplicate link rejected (t3 -> t4 exists)
page = await fresh();
await page.evaluate(() => { window.__applied = []; });
await connect(page, "t3", "t4");
after = await page.evaluate(() => ({ count: window.__data.dependencies.length, ops: window.__applied }));
check("duplicate link rejected", after.ops.length === 0, `ops=${after.ops.length}`);
await page.close();

// 4. Cycle rejected (t6 -> t3 would cycle: t3->t4->t5->t6)
page = await fresh();
await page.evaluate(() => { window.__applied = []; });
await connect(page, "t6", "t3");
after = await page.evaluate(() => ({ count: window.__data.dependencies.length, ops: window.__applied }));
check("cycle rejected", after.ops.length === 0, `ops=${after.ops.length}`);
await page.close();

// 5. Delete link by clicking arrow + confirm
page = await fresh();
await page.evaluate(() => { window.__applied = []; });
const beforeDel = await page.evaluate(() => window.__data.dependencies.length);
const pt = await page.evaluate(() => {
  const path = document.querySelector(".arrow-hit");
  const p = path.getPointAtLength(4);
  const m = path.getScreenCTM();
  return { x: m.a * p.x + m.c * p.y + m.e, y: m.b * p.x + m.d * p.y + m.f };
});
await page.mouse.click(pt.x, pt.y);
await page.waitForTimeout(250);
after = await page.evaluate(() => ({ count: window.__data.dependencies.length, ops: window.__applied }));
check("click arrow deletes dep.remove", after.count === beforeDel - 1 && after.ops[0]?.op === "dep.remove", JSON.stringify(after.ops));
await page.close();

// 6. Narrow layout has no connect dots
const narrow = await browser.newPage({ viewport: { width: 420, height: 800 } });
await narrow.goto("http://127.0.0.1:8899/dev/test.html?narrow=1", { waitUntil: "networkidle" });
await narrow.waitForTimeout(200);
const dots = await narrow.locator(".connect-dot").count();
const hit = await narrow.locator(".arrow-hit").count();
check("narrow layout has no link controls", dots === 0 && hit === 0, `dots-in-dom=${dots} arrow-hits=${hit}`);
await narrow.close();

await browser.close();
const failed = results.filter(r => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} link checks passed.`);
if (failed.length) process.exitCode = 1;
