// Screenshots of every state for visual review.
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
const BASE = `http://127.0.0.1:${process.env.GANTT_PORT || "8899"}`;

mkdirSync("dev/shots", { recursive: true });
const browser = await chromium.launch({ channel: "msedge" });
const errors = [];

async function shot(name, query, prepare, viewport = { width: 1280, height: 800 }) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
  page.on("pageerror", (e) => errors.push(`${name}: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`console ${name}: ${m.text()}`);
  });
  await page.goto(`${BASE}/dev/test.html${query}`, { waitUntil: "networkidle" });
  await page.waitForTimeout(380);
  if (prepare) await prepare(page);
  await page.screenshot({ path: `dev/shots/${name}.png`, fullPage: true });
  await page.close();
  console.log("shot", name);
}

// Shipped 5 (copied to screenshots/ after review).
await shot("01-overview-zh-light", "?root=1");
await shot("02-overview-en-dark", "?root=1&lang=en&dark=1");
await shot("03-options-zh", "?root=1", async (page) => {
  await page.locator(".params-btn").click();
  await page.waitForTimeout(280);
});
await shot("04-dragging-zh", "?root=1", async (page) => {
  const el = page.locator('.bar[data-task="t8"]');
  const box = await el.boundingBox();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 70, y, { steps: 6 });
  await page.waitForTimeout(160);
});
await shot("06-narrow-zh", "?root=1&narrow=1", null, { width: 390, height: 844 });

// Extra review states (dev only).
await shot("08-options-custom-zh", "?root=1", async (page) => {
  await page.locator(".params-btn").click();
  await page.waitForTimeout(220);
  await page.locator('.params-pop .chip[data-tick="custom"]').click();
  await page.waitForTimeout(260);
});
await shot("09-day-scrollbar-zh", "?root=1", async (page) => {
  await page.locator(".params-btn").click();
  await page.waitForTimeout(220);
  await page.locator('.params-pop .chip[data-tick="day"]').click();
  await page.waitForTimeout(260);
  await page.locator(".params-pop .pop-close").click();
  await page.waitForTimeout(260);
});
await shot("10-narrow-sheet-zh", "?root=1&narrow=1", async (page) => {
  await page.locator(".params-btn").click();
  await page.waitForTimeout(260);
}, { width: 390, height: 844 });
await shot("11-narrow-landscape-zh", "?root=1&narrow=1", null, { width: 844, height: 390 });
await shot("12-month-long-zh", "?root=1&long=1");
await shot("13-empty-zh", "?empty=1");

if (errors.length) {
  console.error("PAGE ERRORS:", errors.join("\n"));
  process.exitCode = 1;
}
await browser.close();
