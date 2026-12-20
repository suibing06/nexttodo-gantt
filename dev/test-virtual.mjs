// Virtual rows and transform-based drag: bounded SVG DOM, refills on scroll, no write before release.
import { chromium } from "playwright";
const BASE = `http://127.0.0.1:${process.env.GANTT_PORT || "8899"}`;

const browser = await chromium.launch({ channel: "msedge" });
const errors = [];
let failed = false;
function check(name, ok, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failed = true;
}
async function open(query) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.on("pageerror", (error) => errors.push(`${query}: ${error.message}`));
  await page.goto(`${BASE}/dev/test.html${query}`, { waitUntil: "networkidle" });
  await page.waitForTimeout(380);
  return page;
}

// 1) Only the visible rows exist in the SVG, and scrolling refills them.
{
  const page = await open("?root=1&many=120");
  const state = () =>
    page.evaluate(() => {
      const bars = [...document.querySelectorAll(".bars-layer .bar")];
      return {
        count: bars.length,
        ids: bars.map((bar) => bar.dataset.task),
        svg: document.querySelectorAll("svg.plot-svg").length,
        ghosts: document.querySelectorAll(".drag-ghost").length,
        height: parseFloat(document.querySelector(".plot-svg")?.getAttribute("height") ?? "0"),
      };
    });
  const top = await state();
  check(
    "a 134-task chart renders only a bounded SVG window",
    top.count > 0 && top.count < 40 && top.svg === 1 && top.height > 1000,
    JSON.stringify({ count: top.count, height: top.height, svg: top.svg }),
  );
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(360);
  const bottom = await state();
  check(
    "scrolling to the end swaps in the bottom rows",
    bottom.count > 0 && bottom.count < 40 && bottom.ids.some((id) => !top.ids.includes(id)),
    JSON.stringify({ top: top.ids.slice(0, 3), bottom: bottom.ids.slice(-3) }),
  );
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(360);
  const back = await state();
  check(
    "scrolling back restores the top rows",
    back.ids.some((id) => top.ids.includes(id)) && back.count < 40,
    JSON.stringify({ count: back.count, ids: back.ids.slice(0, 3) }),
  );
  await page.close();
}

// 2) Dragging previews with transform only; nt.apply happens on release.
{
  const page = await open("?root=1&deps=1");
  await page.evaluate(() => {
    window.__applied = [];
  });
  const baseX = await page.evaluate(() => parseFloat(document.querySelector('.bars-layer .bar[data-task="t8"]').getAttribute("data-x")));
  const box = await page.locator('.bars-layer .bar[data-task="t8"]').boundingBox();
  const px = await page.evaluate(() => {
    const bar = document.querySelector('.bars-layer .bar[data-task="t8"]');
    return parseFloat(bar.getAttribute("data-w")) / 7;
  });
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + px, y, { steps: 6 });
  const during = await page.evaluate(() => {
    const bar = document.querySelector('.bars-layer .bar[data-task="t8"]');
    return {
      transform: bar?.getAttribute("transform") ?? "",
      dragging: document.querySelectorAll(".bar.dragging").length,
      ghosts: document.querySelectorAll(".drag-ghost").length,
      applied: (window.__applied || []).length,
    };
  });
  check(
    "the SVG bar moves by transform from its own position, not from zero, and writes nothing",
    during.dragging === 1 &&
      /translate\(/.test(during.transform) &&
      Math.abs(Number(/translate\(([-\d.]+)/.exec(during.transform)?.[1]) - (baseX + px)) < 3 &&
      during.ghosts === 0 &&
      during.applied === 0,
    JSON.stringify({ ...during, baseX, px }),
  );
  await page.mouse.up();
  await page.waitForTimeout(360);
  const after = await page.evaluate(() => window.__applied || []);
  check("release commits exactly one task.update", after.length === 1 && after[0].id === "t8", JSON.stringify(after));
  await page.close();
}

check("no page errors", errors.length === 0, errors.join(" | "));
if (failed) process.exitCode = 1;
await browser.close();
