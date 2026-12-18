import { chromium } from "playwright";
import { mkdirSync } from "node:fs";

mkdirSync("dev/shots", { recursive: true });
const browser = await chromium.launch({ channel: "msedge" });
const cases = [
  ["01-week-zh-light", ""],
  ["02-week-en-dark", "?lang=en&dark=1"],
  ["03-day-zh", "?scale=day"],
  ["04-month-zh", "?scale=month"],
  ["05-narrow-zh", "?narrow=1"],
  ["06-empty-zh", "?empty=1"],
];
const errors = [];
for (const [name, query] of cases) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
  page.on("pageerror", (e) => errors.push(`${name}: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error") errors.push(`console ${name}: ${m.text()}`); });
  await page.goto(`http://127.0.0.1:8899/dev/test.html${query}`, { waitUntil: "networkidle" });
  await page.waitForTimeout(300);
  if (query.includes("scale=day")) {
    await page.evaluate(() => { const s = document.querySelector("nt-segmented"); s.value = "day"; s.dispatchEvent(new Event("change")); });
    await page.waitForTimeout(200);
  }
  if (query.includes("scale=month")) {
    await page.evaluate(() => { const s = document.querySelector("nt-segmented"); s.value = "month"; s.dispatchEvent(new Event("change")); });
    await page.waitForTimeout(200);
  }
  await page.screenshot({ path: `dev/shots/${name}.png`, fullPage: true });
  const info = await page.evaluate(() => ({ bars: document.querySelectorAll(".bar").length, arrows: document.querySelectorAll("path.arrow").length, labels: document.querySelectorAll(".label-row").length, lines: document.querySelectorAll(".today-line").length }));
  console.log(name, JSON.stringify(info));
  await page.close();
}
if (errors.length) { console.error("PAGE ERRORS:", errors.join("\n")); process.exitCode = 1; }
await browser.close();
