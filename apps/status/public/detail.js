import { historyRangeLabel, keyboardIndex, renderHistoryBars } from "./history.js";

const copies = {
  en: {
    back: "All services",
    provider: "View on UptimeRobot",
    historical: "Last known status",
    stale: "The latest check is overdue. Current availability is unconfirmed.",
    error: "The latest check could not be loaded. Current availability is unconfirmed.",
    up: "Operational",
    down: "Unavailable",
    pending: "Check pending",
    paused: "Monitoring paused",
    unknown: "Unknown",
    interval: (duration) => `Checked every ${duration}`,
    metricsUpdated: "Detail data updated",
    response: "Response time",
    responsePeriod: (hours) => `Past ${hours} ${hours === 1 ? "hour" : "hours"}`,
    responseDays: (days) => `Past ${days} ${days === 1 ? "day" : "days"}`,
    responseSinceStart: "Since monitoring began",
    responseRegion: "Response time region",
    allRegions: "All regions",
    average: "Average",
    minimum: "Fastest",
    maximum: "Slowest",
    responseEmpty: "No response-time measurements reported.",
    responseInstructions: "Use the arrow keys to explore response-time measurements.",
    uptime: "Uptime",
    overall: "Overall uptime",
    uptime24: "Past 24 hours",
    uptime7: "Past 7 days",
    uptime30: "Past 30 days",
    uptime90: "Past 90 days",
    downtime: "30-day downtime",
    incidents: "30-day incidents",
    mtbf: "Mean time between failures",
    historyEmpty: "No daily uptime has been reported.",
    historyPeriod: "Daily uptime period",
    historyInstructions: "Use the arrow keys to explore daily uptime.",
    events: "Recent events",
    eventsEmpty: "No recent monitoring events reported.",
    moreEvents: (count) => `Show ${count} earlier events`,
    event: {
      started: "Monitoring started",
      up: "Service recovered",
      down: "Service unavailable",
      paused: "Monitoring paused",
    },
    pastDays: (days) => `Past ${days} days`,
    noData: "No data",
  },
  "zh-CN": {
    back: "所有服务",
    provider: "在 UptimeRobot 查看",
    historical: "上次已知状态",
    stale: "状态更新超时，当前服务可用性待确认。",
    error: "无法获取最新状态，当前服务可用性待确认。",
    up: "运行正常",
    down: "不可用",
    pending: "等待检查",
    paused: "监控已暂停",
    unknown: "未知",
    interval: (duration) => `每 ${duration} 检查一次`,
    metricsUpdated: "详情数据更新于",
    response: "响应时间",
    responsePeriod: (hours) => `过去 ${hours} 小时`,
    responseDays: (days) => `过去 ${days} 天`,
    responseSinceStart: "自监控开始",
    responseRegion: "响应时间地区",
    allRegions: "所有地区",
    average: "平均",
    minimum: "最快",
    maximum: "最慢",
    responseEmpty: "暂无响应时间记录。",
    responseInstructions: "使用方向键查看响应时间。",
    uptime: "可用性",
    overall: "整体可用率",
    uptime24: "过去 24 小时",
    uptime7: "过去 7 天",
    uptime30: "过去 30 天",
    uptime90: "过去 90 天",
    downtime: "30 天不可用时长",
    incidents: "30 天内的故障次数",
    mtbf: "平均故障间隔",
    historyEmpty: "暂无每日可用率记录。",
    historyPeriod: "每日可用率时段",
    historyInstructions: "使用方向键查看每日可用率。",
    events: "近期事件",
    eventsEmpty: "暂无近期监控事件。",
    moreEvents: (count) => `查看更早的 ${count} 条记录`,
    event: {
      started: "开始监控",
      up: "服务恢复",
      down: "服务不可用",
      paused: "监控暂停",
    },
    pastDays: (days) => `过去 ${days} 天`,
    noData: "无数据",
  },
};

const previousRenders = new WeakMap();
const svgNamespace = "http://www.w3.org/2000/svg";
const backIcon =
  '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12H5m7-7-7 7 7 7"/></svg>';
const externalIcon =
  '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M13 5h6v6m0-6-9 9m6-2v7H5V8h7"/></svg>';
const stateIconPaths = {
  up: "m5 12 4 4L19 6",
  down: "M6 12h12",
  pending: "M12 6v6l4 2",
  paused: "M9 6v12m6-12v12",
  unknown: "M7 12h.01M12 12h.01M17 12h.01",
};
const responseRegionNames = {
  "zh-CN": { na: "北美", eu: "欧洲", as: "亚洲", oc: "大洋洲" },
};

function setText(root, selector, value) {
  root.querySelector(selector).textContent = value;
}

function addMetrics(list, metrics) {
  for (const [label, value] of metrics) {
    const item = document.createElement("div");
    const term = document.createElement("dt");
    const definition = document.createElement("dd");
    term.textContent = label;
    definition.textContent = value;
    item.append(term, definition);
    list.append(item);
  }
}

function formatDuration(seconds, locale) {
  const units = [
    ["day", 86400],
    ["hour", 3600],
    ["minute", 60],
    ["second", 1],
  ];
  let remainder = Math.round(seconds);
  const parts = [];
  for (const [unit, size] of units) {
    const amount = Math.floor(remainder / size);
    if (!amount && (unit !== "second" || parts.length)) continue;
    parts.push(
      new Intl.NumberFormat(locale, {
        style: "unit",
        unit,
        unitDisplay: "short",
      }).format(amount),
    );
    remainder %= size;
    if (parts.length === 2) break;
  }
  return parts.join(" ");
}

function svgElement(name, attributes) {
  const element = document.createElementNS(svgNamespace, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  return element;
}

function parseTimestamp(value) {
  return typeof value === "string" ? Date.parse(value) : Number.NaN;
}

function periodLabel(element, data, formatDate) {
  if (!data) return;
  const from = new Date(typeof data.from === "number" ? data.from : parseTimestamp(data.from));
  const to = new Date(typeof data.to === "number" ? data.to : parseTimestamp(data.to));
  if (Number.isFinite(from.getTime()) && Number.isFinite(to.getTime()) && from < to) {
    element.title = `${formatDate.format(from)} – ${formatDate.format(to)}`;
  }
}

function bindResponse(root, data, startedAt, copy, format, preferences) {
  const section = root.querySelector(".detail-response");
  const select = section.querySelector(".detail-region");
  const regions = Array.isArray(data?.regions) ? data.regions : [];
  const response = section.querySelector(".detail-response-body");
  const template = response.cloneNode(true);
  const reports = new Map();
  select.setAttribute("aria-label", copy.responseRegion);
  select.add(new Option(copy.allRegions, ""));
  for (const region of regions) {
    if (
      typeof region?.id !== "string" ||
      !region.id ||
      typeof region.name !== "string" ||
      reports.has(region.id)
    )
      continue;
    reports.set(region.id, region);
    const labels = responseRegionNames[format.language];
    const label = labels && Object.hasOwn(labels, region.id) ? labels[region.id] : region.name;
    select.add(new Option(label, region.id));
  }
  select.value = reports.has(preferences.region) ? preferences.region : "";
  select.hidden = !reports.size;
  const selectedReport = () => reports.get(select.value) ?? data;
  function draw() {
    section.querySelector(".detail-response-body").replaceWith(template.cloneNode(true));
    drawResponse(section, selectedReport(), startedAt, copy, format, preferences);
  }
  select.addEventListener("change", () => {
    preferences.region = select.value;
    draw();
  });
  drawResponse(section, selectedReport(), startedAt, copy, format, preferences);
}

function drawResponse(section, data, startedAt, copy, format, preferences) {
  const range = section.querySelector(".detail-response-period");
  range.textContent = "";
  range.removeAttribute("title");
  const dateTime = new Intl.DateTimeFormat(format.language, {
    dateStyle: "medium",
    timeStyle: "short",
  });
  const axisTime = new Intl.DateTimeFormat(format.language, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  const reportedStart = parseTimestamp(data?.from);
  const reportedEnd = parseTimestamp(data?.to);
  const hours = (reportedEnd - reportedStart) / 3_600_000;
  if (Number.isInteger(hours) && hours > 0) {
    range.textContent =
      hours % 24 === 0 ? copy.responseDays(hours / 24) : copy.responsePeriod(hours);
  }
  periodLabel(range, data, dateTime);
  const points = (Array.isArray(data?.points) ? data.points : [])
    .map((point) => ({ date: parseTimestamp(point?.timestamp), ms: point?.ms }))
    .filter(({ date, ms }) => Number.isFinite(date) && Number.isFinite(ms) && ms >= 0)
    .sort((a, b) => a.date - b.date);
  const measurements = [
    [copy.average, data?.averageMs],
    [copy.maximum, data?.maxMs],
    [copy.minimum, data?.minMs],
  ];
  const summary = section.querySelector(".detail-response-metrics");
  addMetrics(
    summary,
    measurements
      .filter(([, value]) => Number.isFinite(value) && value >= 0)
      .map(([label, value]) => [label, format.ms(value)]),
  );
  summary.hidden = !summary.childElementCount;
  if (!points.length) {
    section.querySelector(".detail-response-empty").hidden = false;
    return;
  }

  const chart = section.querySelector(".detail-chart");
  const control = chart.querySelector(".detail-chart-surface");
  const surface = chart.querySelector("svg");
  const readout = chart.querySelector(".detail-chart-value");
  const left = 0;
  const right = 1000;
  const top = 6;
  const bottom = 186;
  const windowStart = Number.isFinite(reportedStart)
    ? Math.min(reportedStart, points[0].date)
    : points[0].date;
  // The provider timestamps a sample at the start of its minute, while events retain seconds.
  const firstMinute = Math.floor(startedAt / 60_000) * 60_000;
  const croppedToStart =
    startedAt > windowStart && firstMinute <= points[0].date && startedAt < reportedEnd;
  const start = croppedToStart ? Math.min(startedAt, points[0].date) : windowStart;
  const finish = Number.isFinite(reportedEnd)
    ? Math.max(reportedEnd, points.at(-1).date)
    : points.at(-1).date;
  const peak = points.reduce((max, point) => Math.max(max, point.ms), 1);
  const ticks = 4;
  const magnitude = 10 ** Math.floor(Math.log10(peak / ticks));
  const step = [1, 2, 2.5, 5, 10]
    .map((factor) => factor * magnitude)
    .find((candidate) => candidate >= peak / ticks);
  const ceiling = step * ticks;
  const scaleX = (date) =>
    finish > start
      ? left + ((right - left) * (date - start)) / (finish - start)
      : (left + right) / 2;
  const scaleY = (ms) => bottom - ((bottom - top) * ms) / ceiling;

  const yAxis = chart.querySelector(".detail-chart-y-labels");
  for (let tick = ticks; tick >= 0; tick--) {
    const text = document.createElement("span");
    text.textContent = format.ms(step * tick);
    yAxis.append(text);
    surface.append(
      svgElement("line", {
        x1: left,
        x2: right,
        y1: scaleY(step * tick),
        y2: scaleY(step * tick),
        class: "detail-chart-grid",
      }),
    );
  }

  const coordinates = points.map(({ date, ms }) => `${scaleX(date)},${scaleY(ms)}`);
  if (points.length > 1) {
    surface.append(
      svgElement("path", {
        d: `M ${coordinates.join(" L ")} L ${scaleX(points.at(-1).date)},${bottom} L ${scaleX(points[0].date)},${bottom} Z`,
        class: "detail-chart-fill",
      }),
    );
    surface.append(
      svgElement("polyline", {
        points: coordinates.join(" "),
        class: "detail-chart-line",
      }),
    );
  }
  const guide = svgElement("line", { y1: top, y2: bottom, class: "detail-chart-guide" });
  surface.append(guide);
  const marker = chart.querySelector(".detail-chart-marker");
  const timeLabels = chart.querySelector(".detail-chart-x-labels");
  for (const time of start === finish ? [start] : [start, finish]) {
    const label = document.createElement("time");
    const date = new Date(time);
    label.dateTime = date.toISOString();
    label.textContent = axisTime.format(date);
    label.title =
      croppedToStart && time === start
        ? `${copy.responseSinceStart} · ${dateTime.format(date)}`
        : dateTime.format(date);
    timeLabels.append(label);
  }

  let selected = points.findIndex(({ date }) => date === preferences.responseDate);
  if (selected < 0) selected = points.length - 1;
  function show(index, commit = false) {
    const { date, ms } = points[index];
    const x = scaleX(date);
    const y = scaleY(ms);
    guide.setAttribute("x1", x);
    guide.setAttribute("x2", x);
    marker.style.insetInlineStart = `${(x / right) * 100}%`;
    marker.style.insetBlockStart = `${(y / 190) * 100}%`;
    const label = `${dateTime.format(new Date(date))} · ${format.ms(ms)}`;
    readout.textContent = label;
    if (commit) {
      selected = index;
      control.setAttribute("aria-valuenow", index + 1);
      control.setAttribute("aria-valuetext", label);
    }
  }
  control.setAttribute("aria-valuemax", points.length);
  control.setAttribute("aria-label", copy.response);
  show(selected, true);
  function pointAt(event) {
    const rect = control.getBoundingClientRect();
    const x = left + ((event.clientX - rect.left) / rect.width) * (right - left);
    let index = 0;
    for (let i = 1; i < points.length; i++) {
      if (Math.abs(scaleX(points[i].date) - x) < Math.abs(scaleX(points[index].date) - x))
        index = i;
    }
    return index;
  }
  function select(index) {
    preferences.responseDate = points[index].date;
    show(index, true);
  }
  control.addEventListener("pointermove", (event) => {
    if (event.pointerType === "mouse") show(pointAt(event));
  });
  control.addEventListener("pointerleave", () => show(selected));
  control.addEventListener("click", (event) => {
    if (event.detail) select(pointAt(event));
  });
  control.addEventListener("keydown", (event) => {
    const index = keyboardIndex(event, selected, points.length);
    if (index !== null) select(index);
  });
  chart.hidden = false;
}

function bindHistory(root, history, rates, copy, format, preferences) {
  if (!history.length) {
    root.querySelector(".detail-history-empty").hidden = false;
    return;
  }

  const group = root.querySelector(".detail-days");
  const period = root.querySelector(".detail-period");
  const caption = root.querySelector(".detail-history-value");
  const aggregate = root.querySelector(".detail-history-aggregate");
  const coverage = root.querySelector(".detail-history-coverage");
  period.setAttribute("aria-label", copy.historyPeriod);
  for (const option of period.options) option.textContent = copy.pastDays(option.value);
  period.value = preferences.days;
  period.hidden = false;
  group.setAttribute("aria-label", copy.historyInstructions);
  function draw() {
    const value = rates[period.value];
    aggregate.textContent = Number.isFinite(value) ? format.percent(value) : copy.noData;
    aggregate.dataset.tone = value === 100 && !root.hasAttribute("data-historical") ? "up" : "";
    const days = Number(period.value);
    const recordedDays = renderHistoryBars(group, caption, history, days, {
      language: format.language,
      percent: format.percent,
      noData: copy.noData,
      preferences,
    });
    coverage.hidden = recordedDays === days;
    coverage.textContent = coverage.hidden
      ? ""
      : historyRangeLabel(format.language, days, recordedDays);
  }
  period.addEventListener("change", () => {
    preferences.days = period.value;
    draw();
  });
  draw();
}

function renderEvents(root, events, copy, format, preferences) {
  setText(root, "#detail-events-title", copy.events);
  const empty = root.querySelector(".detail-events-empty");
  empty.textContent = copy.eventsEmpty;
  const dateTime = new Intl.DateTimeFormat(format.language, {
    dateStyle: "medium",
    timeStyle: "short",
  });
  const items = [];
  for (const event of events) {
    const { type, timestamp } = event ?? {};
    if (
      typeof type !== "string" ||
      !Object.hasOwn(copy.event, type) ||
      !Number.isFinite(parseTimestamp(timestamp))
    )
      continue;
    const item = document.createElement("li");
    const label = document.createElement("span");
    const time = document.createElement("time");
    label.className = "detail-event-name";
    label.dataset.tone = type;
    label.textContent = copy.event[type];
    time.dateTime = timestamp;
    time.textContent = dateTime.format(new Date(timestamp));
    item.append(label, time);
    items.push(item);
  }
  if (!items.length) {
    empty.hidden = false;
    return;
  }
  root.querySelector(".detail-events .detail-panel > ul").append(...items.slice(0, 4));
  if (items.length > 4) {
    const earlier = root.querySelector(".detail-events details");
    earlier.open = Boolean(preferences.eventsOpen);
    earlier.hidden = false;
    setText(earlier, "summary", copy.moreEvents(items.length - 4));
    earlier.querySelector("ul").append(...items.slice(4));
    earlier.addEventListener("toggle", () => {
      preferences.eventsOpen = earlier.open;
    });
  }
}

function restoreFocus(root, focused) {
  if (!focused) return;
  const target = focused.dataset.date
    ? ([...root.querySelectorAll(".detail-days button")].find(
        (button) => button.dataset.date === focused.dataset.date,
      ) ?? root.querySelector('.detail-days [tabindex="0"]'))
    : root.querySelector(`[data-detail-focus="${focused.dataset.detailFocus}"]`);
  (target && !target.closest("[hidden]") ? target : root.querySelector("#monitor-title"))?.focus({
    preventScroll: true,
  });
}

export function renderDetail(
  root,
  { monitor, name, language, updatedAt, historical, view, backHref },
) {
  const copy = copies[language] ?? copies.en;
  const detailTimestamp = parseTimestamp(monitor.detailsUpdatedAt);
  const showDetailTimestamp =
    Number.isFinite(detailTimestamp) && updatedAt - detailTimestamp >= 300_000;
  const key = JSON.stringify([
    monitor,
    language,
    historical,
    historical ? view : "",
    backHref,
    showDetailTimestamp,
  ]);
  const previous = previousRenders.get(root);
  if (previous?.key === key && root.querySelector("#monitor-title")) return;
  const sameMonitor = previous?.id === monitor.id;
  const preferences = sameMonitor ? previous.preferences : { days: "90" };
  const focused =
    sameMonitor && root.contains(document.activeElement) ? document.activeElement : null;
  previousRenders.set(root, { key, id: monitor.id, preferences });

  const percent = new Intl.NumberFormat(language, {
    style: "percent",
    minimumFractionDigits: 3,
    maximumFractionDigits: 3,
  });
  const milliseconds = new Intl.NumberFormat(language, {
    style: "unit",
    unit: "millisecond",
    unitDisplay: "short",
    maximumFractionDigits: 1,
  });
  const format = {
    language,
    percent: (value) => percent.format(value / 100),
    ms: (value) => milliseconds.format(value),
  };

  root.innerHTML = `
    <header class="detail-heading card">
      <div class="detail-nav">
        <a class="detail-nav-link detail-back" data-detail-focus="back">${backIcon}<span></span></a>
        <a class="detail-nav-link detail-provider" data-detail-focus="provider" rel="noopener noreferrer" target="_blank" hidden><span></span>${externalIcon}</a>
      </div>
      <div class="detail-heading-content">
        <div class="detail-status-mark" aria-hidden="true">
          <svg class="icon" viewBox="0 0 24 24"><path></path></svg>
        </div>
        <div class="detail-identity">
          <div class="detail-title-line">
            <h2 id="monitor-title" tabindex="-1" data-detail-focus="title"></h2>
            <div class="detail-state-line">
              <span class="detail-historical-label" hidden></span>
              <span class="service-state detail-state"></span>
            </div>
          </div>
          <p class="detail-check-interval" hidden></p>
          <p class="detail-historical-note" hidden></p>
          <p class="detail-metrics-updated" hidden><span></span> <time></time></p>
        </div>
      </div>
    </header>
    <section class="detail-section detail-uptime" aria-labelledby="detail-uptime-title">
      <header class="detail-section-header">
        <h3 id="detail-uptime-title"></h3>
        <select class="detail-period detail-select" data-detail-focus="period" hidden>
          <option value="30"></option>
          <option value="90"></option>
        </select>
      </header>
      <div class="detail-history detail-panel card">
        <div class="detail-history-summary">
          <p class="detail-history-aggregate"></p>
          <span class="detail-history-coverage" hidden></span>
        </div>
        <p class="detail-history-empty detail-empty" hidden></p>
        <div class="detail-days" role="group"></div>
        <p class="detail-history-value" aria-live="polite"></p>
      </div>
    </section>
    <section class="detail-section detail-overall" aria-labelledby="detail-overall-title">
      <header class="detail-section-header"><h3 id="detail-overall-title"></h3></header>
      <div class="detail-panel card">
        <dl class="detail-uptime-metrics detail-metrics"></dl>
        <dl class="detail-reliability-metrics detail-metrics" hidden></dl>
      </div>
    </section>
    <section class="detail-section detail-response" aria-labelledby="detail-response-title">
      <header class="detail-section-header">
        <div class="detail-section-title">
          <h3 id="detail-response-title"></h3>
          <p class="detail-response-period detail-meta"></p>
        </div>
        <select class="detail-region detail-select" data-detail-focus="region" hidden></select>
      </header>
      <div class="detail-response-body detail-panel card">
        <p class="detail-response-empty detail-empty" hidden></p>
        <div class="detail-chart" hidden>
          <div class="detail-chart-y-labels" aria-hidden="true"></div>
          <div class="detail-chart-surface" role="slider" tabindex="0" aria-valuemin="1"
            aria-describedby="detail-chart-instructions" data-detail-focus="chart">
            <svg viewBox="0 0 1000 190" preserveAspectRatio="none" aria-hidden="true"></svg>
            <span class="detail-chart-marker" aria-hidden="true"></span>
          </div>
          <div class="detail-chart-x-labels"></div>
          <p id="detail-chart-instructions" class="sr-only"></p>
          <p class="detail-chart-value"></p>
        </div>
        <dl class="detail-response-metrics detail-metrics"></dl>
      </div>
    </section>
    <section class="detail-section detail-events" aria-labelledby="detail-events-title">
      <header class="detail-section-header"><h3 id="detail-events-title"></h3></header>
      <div class="detail-panel card">
        <p class="detail-events-empty detail-empty" hidden></p>
        <ul></ul>
        <details hidden>
          <summary data-detail-focus="events"></summary>
          <ul></ul>
        </details>
      </div>
    </section>
  `;
  root.classList.add("status-detail");
  root.toggleAttribute("data-historical", historical);
  const back = root.querySelector(".detail-back");
  back.href = backHref;
  setText(back, "span", copy.back);
  const provider = root.querySelector(".detail-provider");
  if (monitor.href) {
    provider.href = monitor.href;
    provider.hidden = false;
    setText(provider, "span", copy.provider);
  }
  setText(root, "#monitor-title", name);
  const state = root.querySelector(".detail-state");
  state.textContent = copy[monitor.state] ?? copy.unknown;
  state.dataset.tone = monitor.state;
  const statusMark = root.querySelector(".detail-status-mark");
  statusMark.dataset.tone = historical ? "unknown" : monitor.state;
  statusMark
    .querySelector("path")
    .setAttribute("d", stateIconPaths[statusMark.dataset.tone] ?? stateIconPaths.unknown);
  if (historical) {
    const label = root.querySelector(".detail-historical-label");
    label.hidden = false;
    label.textContent = copy.historical;
    const note = root.querySelector(".detail-historical-note");
    note.hidden = false;
    note.textContent = view === "error" ? copy.error : copy.stale;
  }
  if (Number.isFinite(monitor.checkIntervalSeconds) && monitor.checkIntervalSeconds > 0) {
    const interval = root.querySelector(".detail-check-interval");
    interval.hidden = false;
    interval.textContent = copy.interval(formatDuration(monitor.checkIntervalSeconds, language));
  }
  if (showDetailTimestamp) {
    const updated = root.querySelector(".detail-metrics-updated");
    const timestamp = new Date(detailTimestamp);
    const time = updated.querySelector("time");
    updated.hidden = false;
    setText(updated, "span", copy.metricsUpdated);
    time.dateTime = timestamp.toISOString();
    time.textContent = new Intl.DateTimeFormat(language, {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(timestamp);
  }

  setText(root, "#detail-response-title", copy.response);
  setText(root, ".detail-response-empty", copy.responseEmpty);
  setText(root, "#detail-chart-instructions", copy.responseInstructions);
  const events = Array.isArray(monitor.events) ? monitor.events : [];
  const startedAt = parseTimestamp(events.find((event) => event?.type === "started")?.timestamp);
  bindResponse(root, monitor.responseTime, startedAt, copy, format, preferences);

  setText(root, "#detail-uptime-title", copy.uptime);
  setText(root, "#detail-overall-title", copy.overall);
  const reliability = monitor.reliability;
  const availablePercent = (value) => Number.isFinite(value) && value >= 0 && value <= 100;
  const uptime30 = availablePercent(reliability?.uptime) ? reliability.uptime : monitor.uptime30d;
  const rates = [
    [copy.uptime24, monitor.uptime24h],
    [copy.uptime7, monitor.uptime7d],
    [copy.uptime30, uptime30],
    [copy.uptime90, monitor.uptime],
  ];
  addMetrics(
    root.querySelector(".detail-uptime-metrics"),
    rates.map(([label, value]) => [
      label,
      availablePercent(value) ? format.percent(value) : copy.noData,
    ]),
  );
  const totals = [
    [copy.downtime, reliability?.downtimeSeconds, (value) => formatDuration(value, language)],
    [
      copy.incidents,
      reliability?.incidentCount,
      (value) => new Intl.NumberFormat(language).format(value),
    ],
    [
      copy.mtbf,
      reliability?.meanTimeBetweenFailuresSeconds,
      (value) => formatDuration(value, language),
    ],
  ];
  if (totals.some(([, value]) => Number.isFinite(value) && value >= 0)) {
    const metrics = root.querySelector(".detail-reliability-metrics");
    periodLabel(
      metrics,
      reliability,
      new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" }),
    );
    metrics.hidden = false;
    addMetrics(
      metrics,
      totals.map(([label, value, formatValue]) => [
        label,
        Number.isFinite(value) && value >= 0 ? formatValue(value) : copy.noData,
      ]),
    );
  }

  setText(root, ".detail-history-empty", copy.historyEmpty);
  bindHistory(
    root,
    monitor.history,
    {
      30: availablePercent(uptime30) ? uptime30 : null,
      90: availablePercent(monitor.uptime) ? monitor.uptime : null,
    },
    copy,
    format,
    preferences,
  );
  renderEvents(root, events, copy, format, preferences);
  restoreFocus(root, focused);
}
