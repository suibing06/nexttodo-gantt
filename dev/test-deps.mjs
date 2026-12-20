// Dependency wires: orthogonal faint lines, upstream/downstream highlighting, density guard, tap vs drag.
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
  await page.waitForTimeout(360);
  return page;
}

const infoOf = (page) =>
  page.evaluate(() => ({
    paths: [...document.querySelectorAll(".dep-layer .dep-line")].map((n) => ({
      dep: n.dataset.dep ?? "",
      cls: n.getAttribute("class") ?? "",
      d: n.getAttribute("d") ?? "",
      lit: n.dataset.lit ?? "",
      stroke: getComputedStyle(n).stroke,
    })),
    selected: [...document.querySelectorAll(".bar.selected")].map((n) => n.dataset.task ?? ""),
    chain: [...document.querySelectorAll(".bar.dep-chain")].map((n) => n.dataset.task ?? ""),
    hint: document.querySelector(".dep-hint")?.textContent ?? "",
  }));

const litSet = (info) => info.paths.filter((p) => p.lit === "1").map((p) => p.dep).sort();
const orthogonal = (d) => /^M[-\d.\s]+(?:[HV][-\d.\s]+)+$/.test(d);

// 1) Default: three faint orthogonal edges, no selection, no hint.
{
  const page = await open("?root=1&deps=1");
  let info = await infoOf(page);
  check(
    "all visible dependencies are drawn as faint orthogonal wires",
    info.paths.length === 3 &&
      info.paths.map((p) => p.dep).sort().join(",") === "t1->t2,t13->t3,t2->t3" &&
      info.paths.every((p) => p.cls.includes("faint") && !p.cls.includes("lit") && orthogonal(p.d)),
    JSON.stringify(info.paths),
  );
  check("no selection or density hint by default", info.selected.length === 0 && info.hint === "", JSON.stringify({ selected: info.selected, hint: info.hint }));

  // Selecting B highlights A→B→C only; the D→C wire stays faint.
  await page.locator('.bar[data-task="t2"]').click();
  await page.waitForTimeout(320);
  info = await infoOf(page);
  check(
    "clicking B highlights its upstream A and downstream C only",
    info.selected.join() === "t2" && litSet(info).join(",") === "t1->t2,t2->t3" && info.paths.some((p) => p.dep === "t13->t3" && p.lit === "0"),
    JSON.stringify({ selected: info.selected, lit: litSet(info), paths: info.paths.map((p) => `${p.dep}:${p.lit}`) }),
  );
  check(
    "chain members get a subtle mark but only the clicked bar is selected",
    ["t1", "t2", "t3"].every((id) => info.chain.includes(id)) && !info.chain.includes("t13"),
    JSON.stringify(info.chain),
  );
  check("lit wires use a different theme colour", new Set(info.paths.map((p) => p.stroke)).size >= 2, JSON.stringify([...new Set(info.paths.map((p) => p.stroke))]));

  // Selecting C highlights the whole chain, including D→C.
  await page.locator('.bar[data-task="t3"]').click();
  await page.waitForTimeout(320);
  info = await infoOf(page);
  check(
    "clicking C highlights all three upstream edges",
    info.selected.join() === "t3" && litSet(info).join(",") === "t1->t2,t13->t3,t2->t3",
    JSON.stringify({ selected: info.selected, lit: litSet(info) }),
  );

  // Clicking empty plot clears the highlight.
  // Click a genuinely empty spot inside the visible viewport (the plot extends far off-screen).
  const empty = await page.evaluate(() => {
    const r = document.querySelector(".chart-scroll").getBoundingClientRect();
    for (let y = r.top + 20; y < r.bottom - 20; y += 12) {
      for (let x = r.left + 20; x < r.right - 20; x += 20) {
        if (document.elementFromPoint(x, y)?.classList.contains("plot")) return { x, y };
      }
    }
    return null;
  });
  check("found an empty plot point", !!empty, JSON.stringify(empty));
  await page.mouse.click(empty.x, empty.y);
  await page.waitForTimeout(320);
  info = await infoOf(page);
  check("clicking blank plot clears the highlight", info.selected.length === 0 && info.paths.every((p) => p.lit === "0"), JSON.stringify({ selected: info.selected, lit: litSet(info) }));
  await page.close();
}

// 2) Dense graph: nothing drawn by default, hint shown; selecting still draws only that chain.
{
  const page = await open("?root=1&depsdense=1");
  let info = await infoOf(page);
  check("dense dependencies are hidden with a hint", info.paths.length === 0 && info.hint.includes("依赖线过多"), JSON.stringify({ paths: info.paths.length, hint: info.hint }));
  await page.locator('.bar[data-task="t2"]').click();
  await page.waitForTimeout(320);
  info = await infoOf(page);
  check(
    "clicking a task in a dense chart shows only its chain, capped at 60",
    info.paths.length > 0 && info.paths.length <= 60 && info.paths.every((p) => p.lit === "1") && info.hint === "",
    JSON.stringify({ paths: info.paths.length, hint: info.hint, sample: info.paths.slice(0, 3).map((p) => p.dep) }),
  );
  await page.close();

  const en = await open("?root=1&depsdense=1&lang=en");
  const enInfo = await infoOf(en);
  check("English density hint", enInfo.hint.includes("Too many links"), enInfo.hint);
  await en.close();
}

// 3) Dragging must reschedule, not select.
{
  const page = await open("?root=1&deps=1");
  const px = await page.evaluate(() => {
    const bar = document.querySelector('.bar[data-task="t8"]');
    return parseFloat(bar.style.width) / 7; // t8 spans -1..5
  });
  await page.evaluate(() => {
    window.__applied = [];
  });
  const box = await page.locator('.bar[data-task="t8"]').boundingBox();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + px, y, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(320);
  const applied = await page.evaluate(() => window.__applied || []);
  const info = await infoOf(page);
  check(
    "a real drag writes the task update and does not select a chain",
    applied.length === 1 && applied[0].id === "t8" && info.selected.length === 0,
    JSON.stringify({ applied, selected: info.selected }),
  );
  await page.close();
}

// 4) A phone tap selects without a drag; touch drags still reschedule (covered in test-touch).
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(`phone: ${e.message}`));
  await page.goto(`${BASE}/dev/test.html?root=1&narrow=1&deps=1`, { waitUntil: "networkidle" });
  await page.waitForTimeout(360);
  await page.locator('.bar[data-task="t2"]').scrollIntoViewIfNeeded();
  const box = await page.locator('.bar[data-task="t2"]').boundingBox();
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(340);
  const info = await infoOf(page);
  check(
    "phone tap selects a task and lights only its chain",
    info.selected.join() === "t2" && litSet(info).join(",") === "t1->t2,t2->t3",
    JSON.stringify({ selected: info.selected, lit: litSet(info) }),
  );
  await ctx.close();
}

check("no page errors", errors.length === 0, errors.join(" | "));
if (failed) process.exitCode = 1;
await browser.close();
