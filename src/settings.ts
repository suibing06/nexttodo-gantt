/** Options card UI. Pure DOM: the caller owns params state and decides when to save/redraw. */
import type { ShowFilter, Tone, TickChoice } from "./model.js";
import { clampEvery } from "./model.js";
import type { Text } from "./i18n.js";
import type { Params, RowSize } from "./params.js";
import type { ToneTheme } from "./colors.js";

export interface SettingsCallbacks {
  onChange: (next: Params) => void;
  onClose: () => void;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, txt?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (txt !== undefined) node.textContent = txt;
  return node;
}

function chip(label: string, on: boolean, attrs: Record<string, string>, onPick: () => void): HTMLButtonElement {
  const button = el("button", `chip${on ? " on" : ""}`, label);
  button.type = "button";
  button.setAttribute("aria-pressed", String(on));
  for (const [key, value] of Object.entries(attrs)) button.dataset[key] = value;
  button.addEventListener("click", onPick);
  return button;
}

function customRow(params: Params, t: Text, onChange: (next: Params) => void): HTMLElement {
  const row = el("div", "custom-row");
  const stepper = el("div", "stepper");
  const minus = el("button", "step-btn", "−");
  minus.type = "button";
  minus.setAttribute("aria-label", t.less);
  minus.disabled = params.custom <= 1;
  const plus = el("button", "step-btn", "+");
  plus.type = "button";
  plus.setAttribute("aria-label", t.more);
  plus.disabled = params.custom >= 365;
  const input = el("input", "step-input");
  input.type = "text";
  input.inputMode = "numeric";
  input.maxLength = 3;
  input.value = String(params.custom);
  input.setAttribute("aria-label", t.customAria);

  const apply = (value: number) => {
    const next = clampEvery(value);
    if (next === params.custom) {
      input.value = String(next);
      return;
    }
    onChange({ ...params, custom: next });
  };
  minus.addEventListener("click", () => apply(params.custom - 1));
  plus.addEventListener("click", () => apply(params.custom + 1));
  input.addEventListener("change", () => {
    const value = Number.parseInt(input.value, 10);
    apply(Number.isFinite(value) ? value : params.custom);
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.isComposing) input.blur();
  });
  stepper.append(minus, input, plus);
  row.append(el("span", "custom-label", t.customPrefix), stepper, el("span", "custom-label", t.customSuffix));
  return row;
}

/** Popover on desktop, bottom sheet on a phone; never cut off by the screen edge. */
export function createOptionsCard(params: Params, t: Text, narrow: boolean, callbacks: SettingsCallbacks): HTMLElement {
  const pop = el("div", "params-pop");
  pop.setAttribute("role", "dialog");
  pop.setAttribute("aria-label", t.paramsTitle);
  pop.addEventListener("click", (e) => e.stopPropagation());
  if (narrow) pop.append(el("div", "pop-grab"));

  const head = el("div", "pop-head");
  const close = el("button", "pop-close", "×");
  close.type = "button";
  close.setAttribute("aria-label", t.close);
  close.addEventListener("click", callbacks.onClose);
  head.append(el("span", "pop-title", t.paramsTitle), close);
  pop.append(head);

  const tickGroup = el("div", "pop-group");
  tickGroup.append(el("div", "pop-label", t.tickLabel));
  const tickChips = el("div", "chips");
  const tickOptions: [TickChoice, string][] = [
    ["auto", t.tickAuto], ["hour", t.tickHour], ["day", t.tickDay], ["week", t.tickWeek],
    ["month", t.tickMonth], ["year", t.tickYear], ["custom", t.tickCustom],
  ];
  for (const [value, label] of tickOptions) {
    tickChips.append(chip(label, params.tick === value, { tick: value }, () => {
      if (params.tick !== value) callbacks.onChange({ ...params, tick: value });
    }));
  }
  tickGroup.append(tickChips);
  if (params.tick === "custom") tickGroup.append(customRow(params, t, callbacks.onChange));
  pop.append(tickGroup);

  const rowGroup = el("div", "pop-group");
  rowGroup.append(el("div", "pop-label", t.rowLabel));
  const rowChips = el("div", "chips");
  const rowOptions: [RowSize, string][] = [
    ["compact", t.rowCompact], ["normal", t.rowNormal], ["roomy", t.rowRoomy],
  ];
  for (const [value, label] of rowOptions) {
    rowChips.append(chip(label, params.row === value, { row: value }, () => {
      if (params.row !== value) callbacks.onChange({ ...params, row: value });
    }));
  }
  rowGroup.append(rowChips);
  pop.append(rowGroup);

  const toneGroup = el("div", "pop-group");
  toneGroup.append(el("div", "pop-label", t.toneLabel));
  const toneChips = el("div", "chips");
  const toneOptions: [ToneTheme, string][] = [
    ["auto", t.toneAuto], ["follow", t.toneFollow], ["classic", t.toneClassic],
  ];
  for (const [value, label] of toneOptions) {
    toneChips.append(chip(label, params.toneTheme === value, { toneTheme: value }, () => {
      if (params.toneTheme !== value) callbacks.onChange({ ...params, toneTheme: value });
    }));
  }
  toneGroup.append(toneChips);
  if (params.toneTheme === "auto") toneGroup.append(el("div", "pop-note", t.toneAutoHint));
  pop.append(toneGroup);

  const showGroup = el("div", "pop-group");
  showGroup.append(el("div", "pop-label", t.showGroup));
  const list = el("div", "tone-list");
  const showOptions: [keyof ShowFilter, string, string][] = [
    ["done", t.legendDone, t.showDone], ["doing", t.legendDoing, t.showDoing],
    ["todo", t.legendTodo, t.showTodo], ["overdue", t.legendOverdue, t.showOverdue],
    ["repeat", t.legendRepeat, t.showRepeat],
  ];
  for (const [key, label, aria] of showOptions) {
    const on = params.show[key];
    const row = el("div", `tone-row${on ? "" : " off"}`);
    row.dataset.tone = key;
    row.append(el("i", key === "repeat" ? "legend-dot kind-repeat" : `legend-dot tone-${key as Tone}`));
    const toggle = el("button", `switch${on ? " on" : ""}`);
    toggle.type = "button";
    toggle.dataset.tone = key;
    toggle.setAttribute("role", "switch");
    toggle.setAttribute("aria-checked", String(on));
    toggle.setAttribute("aria-label", aria);
    const track = el("span", "switch-track");
    track.append(el("i", "switch-knob"));
    toggle.append(track);
    toggle.addEventListener("click", () => {
      callbacks.onChange({ ...params, show: { ...params.show, [key]: !params.show[key] } });
    });
    row.append(el("span", "tone-name", label), toggle);
    list.append(row);
  }
  showGroup.append(list);

  const noDueRow = el("div", `tone-row${params.showNoDue ? "" : " off"}`);
  noDueRow.dataset.tone = "no-due";
  const noDueToggle = el("button", `switch${params.showNoDue ? " on" : ""}`);
  noDueToggle.type = "button";
  noDueToggle.dataset.tone = "no-due";
  noDueToggle.setAttribute("role", "switch");
  noDueToggle.setAttribute("aria-checked", String(params.showNoDue));
  noDueToggle.setAttribute("aria-label", t.showNoDue);
  const noDueTrack = el("span", "switch-track");
  noDueTrack.append(el("i", "switch-knob"));
  noDueToggle.append(noDueTrack);
  noDueToggle.addEventListener("click", () => {
    callbacks.onChange({ ...params, showNoDue: !params.showNoDue });
  });
  noDueRow.append(el("span", "tone-name", t.showNoDue), noDueToggle);
  showGroup.append(noDueRow);

  pop.append(showGroup);
  return pop;
}
