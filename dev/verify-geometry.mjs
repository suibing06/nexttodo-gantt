import { chromium } from "playwright";

const browser = await chromium.launch({ channel: "msedge" });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
await page.goto("http://127.0.0.1:8899/dev/test.html", { waitUntil: "networkidle" });
await page.waitForTimeout(300);

const result = await page.evaluate(() => {
  const PX = 22;
  const DAY = 86400000;
  const dayOf = (iso) => { const [y, m, d] = iso.split("-").map(Number); return Math.floor(Date.UTC(y, m - 1, d) / DAY); };
  const data = window.__data;
  const today = dayOf(window.__today);
  // Solve for viewport.from from the today line: x = (today - from) * PX + PX/2
  const todayX = parseFloat(document.querySelector(".today-line").style.left);
  const from = today - (todayX - PX / 2) / PX;
  const bars = [...document.querySelectorAll(".bar")];
  return bars.map((bar) => {
    const task = data.tasks.find((t) => t.id === bar.dataset.task);
    const left = parseFloat(bar.style.left);
    const right = left + parseFloat(bar.style.width);
    const due = dayOf(task.due.date);
    const start = task.start ? dayOf(task.start) : due;
    return {
      id: task.id,
      title: task.title,
      leftOK: Math.abs(left - ((start - from) * PX + 2)) < 0.6,
      rightOK: Math.abs(right - ((due - from + 1) * PX - 2)) < 0.6,
      due,
    };
  });
});

console.log("Geometry check (week scale, PX=22):");
for (const c of result) console.log(`${c.leftOK && c.rightOK ? "OK  " : "FAIL"} ${c.id} ${c.title}`);
const bad = result.filter((c) => !c.leftOK || !c.rightOK);
console.log(`\n${result.length - bad.length}/${result.length} bars align exactly with their start/due dates.`);
if (bad.length) process.exitCode = 1;
await browser.close();
