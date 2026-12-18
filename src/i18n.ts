/** All interface strings, in NextTodo's two languages. Task titles are never translated. */
export function text(lang: "zh" | "en") {
  const zh = lang === "zh";
  return {
    scaleDay: zh ? "日" : "Day",
    scaleWeek: zh ? "周" : "Week",
    scaleMonth: zh ? "月" : "Month",
    scaleLabel: zh ? "时间刻度" : "Time scale",
    taskColumn: zh ? "事项" : "Task",
    duration: (n: number) => (zh ? `${n} 天` : `${n}d`),
    today: zh ? "今天" : "Today",
    noDue: zh ? "无截止" : "No due date",
    noDueHint: zh ? "这些事项没有截止日期，不排在时间轴上" : "These tasks have no due date and are not on the timeline",
    emptyTitle: zh ? "这里还没有排上日期的事项" : "Nothing scheduled here yet",
    emptySub: zh ? "给事项设一个开始或截止时间，就会出现在时间轴上" : "Give a task a start or due date and it will appear on the timeline",
    statusReady: zh ? "可做" : "Ready",
    statusWaiting: zh ? "等待中" : "Waiting",
    statusDone: zh ? "已完成" : "Done",
    statusOverdue: zh ? "逾期" : "Overdue",
    awayHint: zh ? "子文件夹" : "Subfolder",
    rescheduled: (from: string, to: string) => (zh ? `已改到 ${from}–${to}，可撤销` : `Moved to ${from}–${to}; undo available`),
    errStartAfterDue: zh ? "开始不能晚于截止，已弹回" : "Start cannot be after due; reverted",
    errBeforePred: (title: string, day: string) =>
      zh ? `不能早于前置「${title}」的结束日 ${day}，已弹回` : `Cannot start before predecessor "${title}" ends on ${day}; reverted`,
    errWrite: (reason: string) => (zh ? `保存失败：${reason}，已弹回` : `Could not save: ${reason}; reverted`),
    dragHint: zh ? "拖动横条改期 · 拖两端改起止" : "Drag a bar to reschedule · drag its ends to change start/due",
    linkHint: zh ? "拖圆点连依赖" : "Drag the dot to link",
    linkCreated: (a: string, b: string) => (zh ? `已连接：${a} → ${b}，可撤销` : `Linked: ${a} → ${b}; undo available`),
    linkRemoved: (a: string, b: string) => (zh ? `已删除依赖：${a} → ${b}，可撤销` : `Removed link: ${a} → ${b}; undo available`),
    confirmRemoveLink: (a: string, b: string) =>
      zh ? `删除依赖「${a} → ${b}」？` : `Delete the dependency "${a} → ${b}"?`,
    errSelfLink: zh ? "不能连到自己" : "Cannot link a task to itself",
    errCycle: zh ? "这会形成循环依赖，已拒绝" : "That would make a cycle; not added",
    errDuplicate: zh ? "这条依赖已经存在" : "This dependency already exists",
    errDuplicateLink: zh ? "这条依赖已经存在" : "This link already exists",
    errCrossFolder: zh ? "该事项在其他文件夹，写不进去" : "That task is in another folder and cannot be written to",
    showMore: (n: number) => (zh ? `再显示 ${n} 项` : `Show ${n} more`),
    showing: (shown: number, total: number) => (zh ? `显示 ${shown} / ${total} 项` : `Showing ${shown} of ${total}`),
    guideTitle: zh ? "欢迎使用甘特图" : "Welcome to Gantt Chart",
    guide1: zh ? "拖动横条改期" : "Drag a bar to reschedule",
    guide2: zh ? "拖两端改起止" : "Drag its ends to change start and due",
    guide3: zh ? "拖圆点连依赖" : "Drag the dot to link dependencies",
    guide4: zh ? "右上角切换日 / 周 / 月刻度" : "Switch day / week / month at the top right",
    guide5: zh ? "手机上为只读视图" : "On a phone this view is read-only",
    guideClose: zh ? "知道了" : "Got it",
    guideSeenKey: "guide-seen",
    desktopOnly: zh ? "在电脑上可拖动横条改期、连线改依赖" : "On a computer you can drag bars to reschedule and draw links",
    weekday: ["日", "一", "二", "三", "四", "五", "六"],
    weekdayEn: ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"],
    monthYear: (y: number, m: number) => (zh ? `${y}年${m}月` : `${new Date(y, m - 1, 1).toLocaleString("en", { month: "long" })} ${y}`),
  };
}

export type Text = ReturnType<typeof text>;
