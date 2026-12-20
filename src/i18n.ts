import { isoWeek, weekdayOf } from "./date.js";
import type { TickStep } from "./model.js";

const MONTHS_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS_ZH = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
const WEEKDAYS_EN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const pad2 = (n: number) => String(n).padStart(2, "0");

/** All interface strings, in NextTodo's two languages. Task titles are never translated. */
export function text(lang: "zh" | "en") {
  const zh = lang === "zh";
  return {
    legendDone: zh ? "已完成" : "Done",
    legendDoing: zh ? "进行中" : "In progress",
    legendTodo: zh ? "未开始" : "Not started",
    legendOverdue: zh ? "已逾期" : "Overdue",
    legendRepeat: zh ? "重复事项" : "Repeating",
    today: zh ? "今天" : "Today",
    workdayMark: zh ? "班" : "Work",
    depDenseHint: zh ? "依赖线过多，点选任务查看" : "Too many links — tap a task",
    depTruncatedHint: zh ? "依赖链过长，仅显示前 60 条" : "Long chain — showing first 60 links",
    calendarUnsupported: zh
      ? "当前客户端不支持日历节假日接口，仅显示周末底纹"
      : "This client lacks the calendar holiday API; showing weekends only",
    hint: zh
      ? "拖横条改期 · 拖两端改起止 · 拖空白平移"
      : "Drag a bar to reschedule · drag ends to resize · drag empty space to pan",
    hintTouch: zh
      ? "拖横条改期 · 拖两端改起止 · 双指缩放"
      : "Drag a bar to reschedule · drag ends to resize · pinch to zoom",
    params: zh ? "参数" : "Options",
    paramsTitle: zh ? "图表参数" : "Chart options",
    close: zh ? "关闭" : "Close",
    less: zh ? "减少" : "Decrease",
    more: zh ? "增加" : "Increase",
    tickLabel: zh ? "时间刻度" : "Time scale",
    tickAuto: zh ? "自动" : "Auto",
    tickHour: zh ? "按时段" : "Hourly",
    tickDay: zh ? "按天" : "Daily",
    tickWeek: zh ? "按周" : "Weekly",
    tickMonth: zh ? "按月" : "Monthly",
    tickYear: zh ? "按年" : "Yearly",
    tickCustom: zh ? "自定义" : "Custom",
    customPrefix: zh ? "每隔" : "Every",
    customSuffix: zh ? "天" : "days",
    customAria: zh ? "每隔多少天一个刻度" : "Days between ticks",
    rowLabel: zh ? "行高" : "Row height",
    toneLabel: zh ? "四态配色" : "Status colours",
    toneAuto: zh ? "自动" : "Auto",
    toneFollow: zh ? "跟随主题" : "Follow theme",
    toneClassic: zh ? "默认" : "Default",
    toneAutoHint: zh ? "自动：未设主题时保持现在的配色" : "Auto: keep classic colours until a theme is set",
    rowCompact: zh ? "紧凑" : "Compact",
    rowNormal: zh ? "标准" : "Normal",
    rowRoomy: zh ? "宽松" : "Roomy",
    showGroup: zh ? "显示内容" : "Show",
    showDone: zh ? "显示已完成" : "Show completed",
    showDoing: zh ? "显示进行中" : "Show in progress",
    showTodo: zh ? "显示未开始" : "Show not started",
    showOverdue: zh ? "显示已逾期" : "Show overdue",
    showRepeat: zh ? "显示重复事项" : "Show repeating tasks",
    showNoDue: zh ? "显示未设日期" : "Show tasks with no date",
    axisTasks: zh ? "事项" : "Tasks",
    axisTime: zh ? "时间轴" : "Timeline",
    scrollbar: zh ? "横向滚动条" : "Horizontal scrollbar",
    ungrouped: zh ? "未归类" : "Ungrouped",
    count: (n: number) => (zh ? `${n} 项` : `${n} items`),
    /** Two-line ruler label for one tick: the date, plus weekday / week / year as context. */
    tick: (step: Exclude<TickStep, "hour">, day: number): { main: string; sub: string } => {
      const d = new Date(day * 86_400_000);
      const y = d.getUTCFullYear();
      const m = d.getUTCMonth() + 1;
      const dd = d.getUTCDate();
      const mmdd = `${pad2(m)}-${pad2(dd)}`;
      if (step === "week") return { main: mmdd, sub: zh ? `第${isoWeek(day)}周` : `W${isoWeek(day)}` };
      if (step === "month") return { main: zh ? `${m}月` : MONTHS_EN[m - 1], sub: String(y) };
      if (step === "year") return { main: zh ? `${y}年` : String(y), sub: "" };
      return { main: mmdd, sub: zh ? WEEKDAYS_ZH[weekdayOf(day)] : WEEKDAYS_EN[weekdayOf(day)] };
    },
    /** Hourly slot label: `09:00-10:00`, `10:00-11:00`, …, `23:00-24:00`. */
    hourSlot: (hour: number): string => `${pad2(hour)}:00-${pad2(hour + 1)}:00`,
    /** Date + weekday shown under the first hourly slot of each day (e.g. `12-20 周日`). */
    daySub: (day: number): string => {
      const d = new Date(day * 86_400_000);
      const mmdd = `${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
      return `${mmdd} ${zh ? WEEKDAYS_ZH[weekdayOf(day)] : WEEKDAYS_EN[weekdayOf(day)]}`;
    },
    emptyTitle: zh ? "这里还没有排上日期的事项" : "Nothing scheduled here yet",
    emptySub: zh
      ? "给事项设一个开始或截止时间，就会出现在时间轴上"
      : "Give a task a start or due date and it will appear on the timeline",
    filteredTitle: zh ? "当前筛选下没有事项" : "Nothing matches the filter",
    filteredSub: zh ? "在「参数」里打开要显示的内容" : "Turn something back on in Options",
    repeatsHint: zh ? "重复事项（显示当前这一次）" : "Repeating task (this occurrence)",
    noDue: zh ? "未设日期" : "No date",
    noDueHint: zh ? "拖到图上安排日期；手机上长按后拖动" : "Drag onto the chart to set a date; long-press on phones",
    dropScheduled: (slot: string) =>
      zh ? `已安排到 ${slot}，可撤销` : `Scheduled for ${slot}; undo available`,
    dropToNoDue: zh ? "松手移到「未设日期」" : "Release to move to No date",
    movedToNoDue: (title: string) =>
      zh ? `「${title}」已移回未设日期，可撤销` : `"${title}" moved back to No date; undo available`,
    rescheduled: (range: string) =>
      zh ? `已改到 ${range}，可撤销` : `Moved to ${range}; undo available`,
    errStartAfterDue: zh ? "开始不能晚于截止，已弹回" : "Start cannot be after due; reverted",
    errWrite: (reason: string) => (zh ? `保存失败：${reason}，已弹回` : `Could not save: ${reason}; reverted`),
  };
}

export type Text = ReturnType<typeof text>;
