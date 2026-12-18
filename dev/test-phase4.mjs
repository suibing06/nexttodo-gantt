import { chromium } from "playwright";

const browser = await chromium.launch({ channel: "msedge" });
const results = [];
const check = (name, ok, detail) => { results.push({ name, ok }); console.log(`${ok ? "OK  " : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`); };

// 1. Guide appears on first run and can be dismissed
let page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
await page.goto("http://127.0.0.1:8899/dev/test.html?guide=1", { waitUntil: "networkidle" });
await page.waitForTimeout(300);
check("first-run guide shown", await page.locator(".guide").count() === 1);
check("guide text", (await page.locator(".guide-card").textContent()).includes("拖动横条改期"));
await page.locator(".guide-card nt-button").click();
await page.waitForTimeout(150);
check("guide dismissed", await page.locator(".guide").count() === 0);
check("guide stored as seen", await page.evaluate(() => window.nt.storage._v["guide-seen"] === true));
await page.close();

// 2. Pagination: generate 150 dated tasks
page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
await page.goto("http://127.0.0.1:8899/dev/test.html?many=150", { waitUntil: "networkidle" });
await page.waitForTimeout(300);
const initialBars = await page.locator(".bar").count();
check("only 100 rows rendered initially", initialBars === 100, `bars=${initialBars}`);
check("show-more button present", await page.locator(".more-button").count() === 1);
await page.locator(".more-button").click();
await page.waitForTimeout(250);
const afterBars = await page.locator(".bar").count();
check("show-more loads remaining rows", afterBars === 162, `bars=${afterBars} (12 original + 150 generated)`);
await page.close();

// 3. Themes: CSS uses only --nt-* variables (no hardcoded colours in source)
const fs = await import("node:fs");
const css = fs.readFileSync("src/style.css", "utf8");
const hex = css.match(/#[0-9a-fA-F]{3,8}\b/g) || [];
const rgb = css.match(/rgba?\([^)]*\)/g) || [];
check("no hardcoded colours in CSS", hex.length === 0 && rgb.length === 0, `hex=${hex.length} rgb=${rgb.length}`);

// 4. No forbidden syntax in built page
const built = fs.readFileSync("dist/plugin/index.html", "utf8");
const forbidden = ["eval(", "new Function(", "import(", "window.top", "window.parent", "window.opener", "window.location", "location.href", "nt.experimental"];
const found = forbidden.filter((s) => built.includes(s));
check("no forbidden syntax in built page", found.length === 0, found.join(","));

await browser.close();
const failed = results.filter(r => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} phase-4 checks passed.`);
if (failed.length) process.exitCode = 1;
