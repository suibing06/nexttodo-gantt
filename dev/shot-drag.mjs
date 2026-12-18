import { chromium } from "playwright";

const browser = await chromium.launch({ channel: "msedge" });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 });
await page.goto("http://127.0.0.1:8899/dev/test.html", { waitUntil: "networkidle" });
await page.waitForTimeout(300);
const bar = page.locator('.bar[data-task="t3"]');
const box = await bar.boundingBox();
await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
await page.mouse.down();
await page.mouse.move(box.x + box.width / 2 + 66, box.y + box.height / 2, { steps: 10 });
await page.waitForTimeout(150);
await page.screenshot({ path: "dev/shots/07-dragging.png", fullPage: false });
console.log("ghost:", await page.locator(".drag-ghost").count(), "tip:", await page.locator(".drag-tip").textContent());
await page.mouse.up();
await browser.close();
