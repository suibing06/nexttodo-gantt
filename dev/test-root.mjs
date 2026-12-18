import { chromium } from "playwright";
const browser = await chromium.launch({ channel: "msedge" });
const results = [];
const check = (name, ok, detail) => { results.push({ name, ok }); console.log(`${ok ? "OK  " : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`); };

// Folder view: only folder-a + its child folder-b
let page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
await page.goto("http://127.0.0.1:8899/dev/test.html", { waitUntil: "networkidle" });
await page.waitForTimeout(250);
const inFolder = await page.evaluate(() => [...document.querySelectorAll(".bar")].map(b => b.dataset.task));
check("folder view excludes other folder's tasks", inFolder.includes("t11") && !inFolder.includes("t14"), `bars=${inFolder.length}`);
await page.close();

// Root page (no folder): all tasks including folder-c
page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
await page.goto("http://127.0.0.1:8899/dev/test.html?root=1", { waitUntil: "networkidle" });
await page.waitForTimeout(250);
const inRoot = await page.evaluate(() => [...document.querySelectorAll(".bar")].map(b => b.dataset.task));
check("root page shows all folders' tasks", inRoot.includes("t14") && inRoot.length > inFolder.length, `bars=${inRoot.length} vs ${inFolder.length}`);
check("scope label shown at root", (await page.locator(".scope").count()) === 1, await page.locator(".scope").textContent().catch(() => ""));
check("scope label says 全部文件夹", (await page.locator(".scope").textContent()).includes("全部文件夹"));
check("root page has today line", (await page.locator(".today-line").count()) === 1);
check("root page renders arrows", (await page.locator("path.arrow").count()) >= 6);
await page.screenshot({ path: "dev/shots/09-root-all.png", fullPage: false });
await page.close();

await browser.close();
const failed = results.filter(r => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} root checks passed.`);
if (failed.length) process.exitCode = 1;
