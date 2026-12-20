// Calendar day tints: weekend / holiday / make-up work from nt.dates.day, theme colours, no-API fallback.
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
  await page.waitForTimeout(500);
  return page;
}

const isoOf = (today, off) => {
  const [y, m, d] = today.split("-").map(Number);
  const x = new Date(y, m - 1, d + off);
  const pad = (n) => String(n).padStart(2, "0");
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
};
/** Same rule as the mock: first Sat/Sun strictly after today+1. */
const weekdayAfter = (today, w) => {
  const [y, m, d] = today.split("-").map(Number);
  const x = new Date(y, m - 1, d + 1);
  x.setDate(x.getDate() + ((w - x.getDay() + 7) % 7));
  const pad = (n) => String(n).padStart(2, "0");
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
};

const infoOf = (page) =>
  page.evaluate(() => ({
    shades: [...document.querySelectorAll(".day-shade")].map((n) => ({
      day: n.dataset.day ?? "",
      kind: n.dataset.kind ?? "",
      cls: n.className,
      bg: getComputedStyle(n).backgroundColor,
      image: getComputedStyle(n).backgroundImage,
      left: parseFloat(n.style.left),
      width: parseFloat(n.style.width),
    })),
    marks: [...document.querySelectorAll(".day-mark")].map((n) => ({
      day: n.dataset.day ?? "",
      kind: n.dataset.kind ?? "",
      text: n.textContent ?? "",
      title: n.title,
    })),
    calls: window.__dayCalls || [],
    today: window.__today,
    chip: document.querySelector(".today-chip")?.textContent ?? "",
    step: document.querySelector(".timeline")?.dataset.step ?? null,
    toasts: [...document.querySelectorAll("#toast")].map((n) => n.textContent ?? ""),
  }));

const channels = (css) => {
  const rgb = /rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/.exec(css || "");
  if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
  // Edge computes color-mix() to `color(srgb r g b / a)` with 0–1 channels.
  const srgb = /color\(\s*srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/.exec(css || "");
  if (srgb) return srgb.slice(1).map((v) => Math.round(Number(v) * 255));
  return null;
};

// 1) Known marks: a named holiday, a make-up workday and work that falls on a Saturday.
{
  const page = await open("?root=1&short=1&calendar=1");
  const info = await infoOf(page);
  const offIso = isoOf(info.today, -2);
  const workIso = isoOf(info.today, -1);
  const namedIso = isoOf(info.today, 0);
  const sat = weekdayAfter(info.today, 6);
  const sun = weekdayAfter(info.today, 0);
  const at = (day) => info.shades.find((s) => s.day === day);
  const markAt = (day) => info.marks.find((m) => m.day === day);

  check(
    "calendar API is called for the days around the viewport",
    info.calls.includes(offIso) && info.calls.includes(workIso) && info.calls.includes(namedIso) && info.calls.length < 90,
    `calls=${info.calls.length}, has ${offIso}/${workIso}/${namedIso}`,
  );
  check(
    "a statutory holiday gets the holiday tint and its festival name",
    at(offIso)?.kind === "holiday" && at(offIso)?.cls.includes("kind-holiday") && markAt(offIso)?.text === "测试假期",
    JSON.stringify({ shade: at(offIso), mark: markAt(offIso) }),
  );
  check(
    "a make-up workday is grey-hatched with a 班 marker, not treated as a holiday",
    at(workIso)?.kind === "work" &&
      /repeating-linear-gradient/.test(at(workIso)?.image ?? "") &&
      markAt(workIso)?.text === "班" &&
      at(sat)?.kind === "work",
    JSON.stringify({ work: at(workIso), sat: at(sat)?.kind, mark: markAt(workIso)?.text }),
  );
  check(
    "holidayName (outside mainland) is shown on today's flag without a second chip",
    at(namedIso)?.kind === "holiday" && markAt(namedIso) === undefined && info.chip.includes("示例假日"),
    JSON.stringify({ shade: at(namedIso), mark: markAt(namedIso), chip: info.chip }),
  );
  check(
    "an ordinary weekend is tinted, with no text marker",
    at(sun)?.kind === "weekend" && !at(sun)?.cls.includes("kind-work") && markAt(sun) === undefined,
    JSON.stringify({ shade: at(sun), mark: markAt(sun) }),
  );
  check("day marks carry the day in their tooltip", (markAt(offIso)?.title ?? "").includes(offIso), markAt(offIso)?.title ?? "");

  const holidayRgb = channels(at(offIso)?.bg ?? "");
  const weekendRgb = channels(at(sun)?.bg ?? "");
  check(
    "holiday tint is red-based and weekend tint is neutral, both computed from theme variables",
    !!holidayRgb && !!weekendRgb && holidayRgb[0] > holidayRgb[1] + 12 && Math.abs(weekendRgb[0] - weekendRgb[1]) <= 10,
    `holiday=${at(offIso)?.bg} weekend=${at(sun)?.bg}`,
  );
  check("day tints are one column wide", info.shades.every((s) => s.width > 0 && s.width < 120), JSON.stringify(info.shades.slice(0, 2)));
  await page.close();
}

// 2) English + dark: labels and colours follow language and scheme.
{
  const page = await open("?root=1&short=1&calendar=1&lang=en&dark=1");
  const info = await infoOf(page);
  const workIso = isoOf(info.today, -1);
  const offIso = isoOf(info.today, -2);
  const mark = info.marks.find((m) => m.day === workIso);
  const shade = info.shades.find((s) => s.day === offIso);
  const rgb = channels(shade?.bg ?? "");
  check("English workday marker reads Work", mark?.text === "Work", JSON.stringify(mark));
  check("dark scheme keeps the holiday tint red-based", shade?.kind === "holiday" && !!rgb && rgb[0] > rgb[1] + 12, JSON.stringify(shade));
  await page.close();
}

// 3) Clients without the calendar API: no crash, weekends still tinted, one honest notice.
{
  const page = await open("?root=1&short=1&nodates=1");
  const info = await infoOf(page);
  check(
    "no API call is made when nt.dates is absent",
    info.calls.length === 0 && info.shades.every((s) => s.kind !== "holiday" && s.kind !== "work"),
    JSON.stringify({ calls: info.calls.length, kinds: [...new Set(info.shades.map((s) => s.kind))] }),
  );
  check(
    "weekend tint still works and the plugin explains the missing API",
    info.shades.some((s) => s.kind === "weekend") && info.toasts.some((t) => t.includes("仅显示周末底纹")),
    JSON.stringify(info.toasts),
  );
  await page.close();
}

// 4) Year-scale days are too thin to tint, and no calendar calls are wasted on them.
{
  const page = await open("?root=1&multi=1&calendar=1");
  const info = await infoOf(page);
  check(
    "multi-year scale skips day tints and calendar calls",
    info.step === "year" && info.shades.length === 0 && info.marks.length === 0 && info.calls.length === 0,
    JSON.stringify({ step: info.step, shades: info.shades.length, calls: info.calls.length }),
  );
  await page.close();
}

// 5) Scrolling to a new date range fetches and draws those days too.
{
  const page = await open("?root=1&many=60&calendar=1");
  const before = await infoOf(page);
  const scrolled = await page.evaluate(async () => {
    const w = document.querySelector(".chart-scroll");
    w.scrollLeft = w.scrollWidth;
    await new Promise((r) => setTimeout(r, 400));
    return { left: w.scrollLeft, sw: w.scrollWidth, cw: w.clientWidth };
  });
  const after = await infoOf(page);
  check(
    "the chart actually scrolls and fetches newly visible days",
    scrolled.left > 0 && scrolled.sw > scrolled.cw + 50 && after.calls.length > before.calls.length,
    JSON.stringify({ before: before.calls.length, after: after.calls.length, scrolled }),
  );
  check(
    "the day tint layer stays bounded after scrolling",
    after.shades.length < 90 && after.shades.every((s) => s.day && s.kind),
    `shades=${after.shades.length}`,
  );
  await page.close();
}

check("no page errors", errors.length === 0, errors.join(" | "));
if (failed) process.exitCode = 1;
await browser.close();
