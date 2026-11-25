const dayMs = 86_400_000;

export function keyboardIndex(event, index, length) {
  const choices = {
    ArrowLeft: index - 1,
    ArrowDown: index - 1,
    ArrowRight: index + 1,
    ArrowUp: index + 1,
    Home: 0,
    End: length - 1,
  };
  if (!Object.hasOwn(choices, event.key)) return null;
  event.preventDefault();
  return Math.max(0, Math.min(length - 1, choices[event.key]));
}

export function historyTone(uptime) {
  if (uptime === null) return "unknown";
  if (uptime === 100) return "up";
  if (uptime >= 99) return "near-up";
  return uptime >= 95 ? "warning" : "down";
}

export function historyRangeLabel(language, days, recordedDays) {
  if (language === "zh-CN") {
    return recordedDays === days
      ? `过去 ${days} 天`
      : `过去 ${days} 天中，${recordedDays} 天有记录`;
  }
  return recordedDays === days
    ? `Past ${days} days`
    : `Daily data for ${recordedDays} of ${days} days`;
}

export function renderHistoryBars(
  group,
  caption,
  history,
  days,
  { language, percent, noData, preferences = {} },
) {
  const recorded = new Map(history);
  // These are calendar dates in the monitor's timezone.
  const latest = Date.parse([...recorded.keys()].sort().at(-1));
  const dateFmt = new Intl.DateTimeFormat(language, { dateStyle: "medium", timeZone: "UTC" });
  group.dataset.days = days;
  let recordedDays = 0;
  const buttons = Array.from({ length: days }, (_, index) => {
    const date = new Date(latest - (days - 1 - index) * dayMs);
    const key = date.toISOString().slice(0, 10);
    const uptime = recorded.get(key) ?? null;
    if (uptime !== null) recordedDays++;
    const label = `${dateFmt.format(date)} · ${uptime === null ? noData : percent(uptime)}`;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "history-day";
    button.dataset.date = key;
    button.dataset.tone = historyTone(uptime);
    button.setAttribute("aria-label", label);
    button.title = label;
    button.tabIndex = -1;
    return button;
  });
  let selected = buttons.findIndex((button) => button.dataset.date === preferences.historyDate);
  if (selected < 0) selected = days - 1;
  function select(index, commit = true) {
    buttons[selected].tabIndex = -1;
    buttons[selected].removeAttribute("aria-current");
    selected = index;
    const button = buttons[selected];
    button.tabIndex = 0;
    button.setAttribute("aria-current", "date");
    if (commit) preferences.historyDate = button.dataset.date;
    caption.textContent = button.title;
  }
  select(selected, false);
  for (const [index, button] of buttons.entries()) {
    button.addEventListener("focus", () => select(index));
    button.addEventListener("click", () => select(index));
    button.addEventListener("pointerenter", (event) => {
      if (event.pointerType === "mouse") caption.textContent = button.title;
    });
    button.addEventListener("keydown", (event) => {
      const next = keyboardIndex(event, index, buttons.length);
      if (next !== null) buttons[next].focus();
    });
  }
  group.onpointerleave = () => {
    caption.textContent = buttons[selected].title;
  };
  group.replaceChildren(...buttons);
  return recordedDays;
}
