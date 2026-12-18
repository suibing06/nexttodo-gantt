import { chromium } from "playwright";

const browser = await chromium.launch({ channel: "msedge" });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
await page.goto("http://127.0.0.1:8899/dev/test.html", { waitUntil: "networkidle" });
await page.waitForTimeout(300);

const result = await page.evaluate(() => {
  const deps = window.__data.dependencies;
  const paths = [...document.querySelectorAll("path.arrow")];
  const bars = [...document.querySelectorAll(".bar")];
  const rowOf = (id) => bars.findIndex((b) => b.dataset.task === id);
  const yOf = (i) => i * 38 + 19;
  return deps.map((dep, i) => {
    const d = paths[i]?.getAttribute("d") || "";
    const nums = d.match(/-?\d+(\.\d+)?/g)?.map(Number) || [];
    const startY = nums[1];
    const endY = nums[nums.length - 2];
    return {
      pair: `${dep.before}->${dep.after}`,
      startsAtPredecessorRow: Math.abs(startY - yOf(rowOf(dep.before))) < 0.6,
      endsAtSuccessorRow: Math.abs(endY - yOf(rowOf(dep.after))) < 0.6,
      dashed: paths[i]?.getAttribute("class")?.includes("away") || false,
      marker: Boolean(paths[i]?.getAttribute("marker-end")),
    };
  });
});

console.log("Arrow direction check:");
for (const c of result) {
  console.log(`${c.startsAtPredecessorRow && c.endsAtSuccessorRow ? "OK  " : "FAIL"} ${c.pair}  dashed=${c.dashed} arrowhead=${c.marker}`);
}
if (result.some((c) => !c.startsAtPredecessorRow || !c.endsAtSuccessorRow)) process.exitCode = 1;
await browser.close();
