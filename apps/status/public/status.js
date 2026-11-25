import { historyRangeLabel, historyTone, renderHistoryBars } from "./history.js";
import { renderDetail } from "./detail.js";

const freshnessMs = 15 * 60_000;
const refreshIntervalMs = 60_000;
const sourceHost = "stats.uptimerobot.com";
const compactHistory = matchMedia("(max-width: 768px)");
const serviceStates = new Set(["up", "down", "paused", "pending", "unknown"]);

const messages = {
  en: {
    title: "Kipivo Status",
    description: "Current service availability and uptime history for Kipivo.",
    pageTitle: "Service status",
    servicesTitle: "Services",
    back: "Back to overview",
    available: "Available",
    interrupted: "Disruption",
    uptime: "uptime",
    healthy: "Services operational",
    lastHealthy: "Operational at last check",
    openMonitor: (name) => `View details for ${name}`,
    missingTitle: "Monitor unavailable",
    missingDetail: "This service is no longer on the published list.",
    historicalTitle: "Last known status",
    website: "Website",
    api: "API",
    docs: "Documentation",
    updatedLabel: "Last updated",
    updatedEmpty: "Unavailable",
    refresh: "Refresh status",
    refreshing: "Refreshing…",
    source: "Monitor data from",
    fullscreen: "Fullscreen",
    soundOff: "Alert sound off",
    soundOn: "Alert sound on",
    servicesEmpty: "No monitor data available.",
    nextUpdate: (seconds) => `Refresh in ${seconds}s`,
    historyFor: (name, days) => `${name} · Past ${days} days. Use the arrow keys to explore.`,
    noData: "No data",
    operationalLead: "All systems ",
    operationalAccent: "Operational",
    up: "Operational",
    down: "Unavailable",
    paused: "Monitoring paused",
    pending: "Check pending",
    unknown: "Unknown",
    loadingTitle: "Checking service status",
    loadingDetail: "Fetching the latest monitor results.",
    errorTitle: "Status unavailable",
    errorDetail: "The latest status could not be loaded. Try refreshing.",
    emptyTitle: "Awaiting the first check",
    emptyDetail: "Service status will appear after the first monitoring update.",
    noneTitle: "No monitored services",
    noneDetail: "The latest update includes no services.",
    staleTitle: "Status update overdue",
    staleDetail: "Showing the last successful check. Current availability is unconfirmed.",
    outageTitle: "Service disruption",
    outageDetail: "One or more services are unavailable.",
    incompleteTitle: "Some statuses unconfirmed",
    incompleteDetail: "Check each service for its latest monitoring state.",
  },
  "zh-CN": {
    title: "Kipivo 服务状态",
    description: "查看 Kipivo 服务的当前状态与历史可用率。",
    pageTitle: "服务状态",
    servicesTitle: "服务",
    back: "返回总览",
    available: "正常",
    interrupted: "有中断",
    uptime: "可用率",
    healthy: "正常服务数",
    lastHealthy: "上次正常服务数",
    openMonitor: (name) => `查看${name}的监控详情`,
    missingTitle: "找不到此监控",
    missingDetail: "当前服务列表中没有这项监控。",
    historicalTitle: "上次已知状态",
    website: "网站",
    api: "API",
    docs: "文档",
    updatedLabel: "最近更新",
    updatedEmpty: "暂无",
    refresh: "刷新状态",
    refreshing: "正在刷新…",
    source: "监控数据来源",
    fullscreen: "全屏",
    soundOff: "告警声音已关闭",
    soundOn: "告警声音已开启",
    servicesEmpty: "暂无监控数据。",
    nextUpdate: (seconds) => `${seconds} 秒后刷新`,
    historyFor: (name, days) => `${name} · 过去 ${days} 天。使用方向键查看每日状态。`,
    noData: "无数据",
    operationalLead: "所有系统",
    operationalAccent: "运行正常",
    up: "运行正常",
    down: "不可用",
    paused: "监控已暂停",
    pending: "等待检查",
    unknown: "未知",
    loadingTitle: "正在获取服务状态",
    loadingDetail: "正在获取最新的监控结果。",
    errorTitle: "暂时无法获取状态",
    errorDetail: "未能加载最新状态，请刷新后重试。",
    emptyTitle: "等待首次检查",
    emptyDetail: "首次监控更新后将显示服务状态。",
    noneTitle: "暂无受监控的服务",
    noneDetail: "最新更新未包含任何服务。",
    staleTitle: "状态更新超时",
    staleDetail: "以下是上次检查结果，当前服务状态尚待确认。",
    outageTitle: "服务出现中断",
    outageDetail: "一个或多个服务不可用。",
    incompleteTitle: "部分服务状态待确认",
    incompleteDetail: "请查看各项服务的最新监控状态。",
  },
};

const summary = document.querySelector("#summary");
const summaryTitle = document.querySelector("#summary-title");
const summaryDetail = document.querySelector("#summary-detail");
const description = document.querySelector('meta[name="description"]');
const refreshButton = document.querySelector("#refresh");
const refreshLabel = document.querySelector("#refresh-label");
const updatedTime = document.querySelector("#updated-time");
const updatedEmpty = document.querySelector("#updated-empty");
const announcement = document.querySelector("#announcement");
const services = document.querySelector("#services");
const servicesTitle = document.querySelector("#services-title");
const serviceList = document.querySelector("#service-list");
const servicesEmpty = document.querySelector("#services-empty");
const serviceTemplate = document.querySelector("#service-template");
const detailPanel = document.querySelector("#monitor-detail");
const unavailablePanel = document.querySelector("#monitor-unavailable");
const overviewPath = document.documentElement.dataset.overviewPath ?? "/";
const overviewHref = overviewPath + location.search;
const sourceLink = document.querySelector(".source");
const countdown = document.querySelector("#countdown");
const fullscreenButton = document.querySelector("#fullscreen");
const soundButton = document.querySelector("#sound");
const soundLabel = document.querySelector("#sound-label");
const staticCopy = document.querySelectorAll("[data-copy]");
const languageKey = "kipivo-status-language";

let language = preferredLanguage();
let updateControlLocale;
let snapshot = null;
let refreshFailed = false;
let refreshing = false;
let refreshTimer;
let expiryTimer;
let nextRefreshAt = 0;
let lastListKey = "";
let audioContext;
let activeMonitor = monitorFromUrl();

function preferredLanguage(fallback) {
  try {
    const saved = localStorage.getItem(languageKey);
    if (saved === "en" || saved === "zh-CN") return saved;
  } catch {
    if (fallback) return fallback;
  }
  for (const locale of navigator.languages?.length ? navigator.languages : [navigator.language]) {
    if (/^zh(?:-|$)/i.test(locale)) return "zh-CN";
    if (/^en(?:-|$)/i.test(locale)) return "en";
  }
  return "en";
}

function trustedSource(value) {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    if (url.origin === `https://${sourceHost}` && !url.username && !url.password) return url.href;
  } catch {
    return null;
  }
  return null;
}

function uptimeValue(value) {
  return Number.isFinite(value) && value >= 0 && value <= 100 ? value : null;
}

function monitorFromUrl() {
  const prefix = overviewPath + "monitors/";
  if (location.pathname.startsWith(prefix)) {
    const id = location.pathname.slice(prefix.length).replace(/\/$/, "");
    try {
      return decodeURIComponent(id);
    } catch {
      return id;
    }
  }
  // Keep links shared before the standalone detail routes were introduced.
  return new URLSearchParams(location.hash.slice(1)).get("monitor");
}

function monitorHref(id, base = overviewPath) {
  return base + "monitors/" + encodeURIComponent(id) + location.search;
}

function navigate() {
  const next = monitorFromUrl();
  if (next === activeMonitor) return;
  const previous = activeMonitor;
  activeMonitor = next;
  render();
  if (next !== null) {
    const panel = detailPanel.hidden ? unavailablePanel : detailPanel;
    panel.querySelector("h2")?.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: "instant" });
  } else {
    const card = [...serviceList.children].find((entry) => entry.dataset.monitorId === previous);
    (card?.querySelector("a") ?? servicesTitle).focus({ preventScroll: true });
    (card ?? servicesTitle).scrollIntoView({ block: "nearest", behavior: "instant" });
  }
}

document.addEventListener("click", (event) => {
  if (
    event.defaultPrevented ||
    event.button ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  )
    return;
  const link = event.target.closest?.("a");
  if (!link) return;
  if (link.closest(".service-name")) {
    event.preventDefault();
    history.pushState({ fromOverview: true }, "", link.href);
    navigate();
  } else if (link.matches(".detail-back, .overview-return")) {
    event.preventDefault();
    if (history.state?.fromOverview) history.back();
    else {
      history.replaceState(null, "", overviewHref);
      navigate();
    }
  }
});
window.addEventListener("popstate", navigate);
window.addEventListener("hashchange", navigate);

function readSnapshot(data, serverDate) {
  if (!data || typeof data.stale !== "boolean" || !Array.isArray(data.services)) {
    throw new Error("Invalid status response");
  }
  const updatedAt = typeof data.updatedAt === "string" ? Date.parse(data.updatedAt) : NaN;
  if (data.updatedAt !== null && !Number.isFinite(updatedAt)) {
    throw new Error("Invalid update time");
  }

  const receivedAt = Date.now();
  const serverTime = Date.parse(serverDate);
  const referenceTime = Number.isFinite(serverTime) ? serverTime : receivedAt;
  const remainingMs = Math.min(freshnessMs, updatedAt + freshnessMs - referenceTime);
  const monitors = data.services
    .filter((service) => typeof service?.id === "string" && service.id.trim())
    .map((service) => ({
      id: service.id,
      name: typeof service.name === "string" ? service.name.trim() : "",
      state:
        Number.isFinite(updatedAt) && serviceStates.has(service.state) ? service.state : "unknown",
      href: trustedSource(service.detailUrl),
      uptime: uptimeValue(service.uptime),
      uptime30d: uptimeValue(service.uptime30d),
      uptime24h: uptimeValue(service.uptime24h),
      uptime7d: uptimeValue(service.uptime7d),
      responseTime: service.responseTime,
      reliability: service.reliability,
      detailsUpdatedAt: service.detailsUpdatedAt,
      checkIntervalSeconds: service.checkIntervalSeconds,
      events: service.events,
      history: Array.isArray(service.history)
        ? service.history
            .filter(
              (day) =>
                typeof day?.date === "string" &&
                /^\d{4}-\d{2}-\d{2}$/.test(day.date) &&
                Number.isFinite(Date.parse(day.date)),
            )
            .map((day) => [day.date, uptimeValue(day.uptime)])
        : [],
    }));

  return {
    updatedAt,
    monitors,
    expiresAt: receivedAt + remainingMs,
    stale: data.stale,
    sourceUrl: trustedSource(data.sourceUrl),
    mock: data.source === "mock",
  };
}

function statusView() {
  if (refreshFailed) return ["error", "unknown"];
  if (!snapshot) return ["loading", "unknown"];
  if (!Number.isFinite(snapshot.updatedAt)) return ["empty", "unknown"];
  if (snapshot.stale || Date.now() >= snapshot.expiresAt) return ["stale", "warning"];
  if (snapshot.monitors.length === 0) return ["none", "unknown"];
  if (snapshot.monitors.some((monitor) => monitor.state === "down")) return ["outage", "down"];
  if (snapshot.monitors.every((monitor) => monitor.state === "up")) {
    return ["operational", "up"];
  }
  return ["incomplete", "warning"];
}

function monitorName(monitor, copy) {
  if (monitor.name) return monitor.name;
  if (["website", "api", "docs"].includes(monitor.id)) return copy[monitor.id];
  return monitor.id;
}

function formatUptime(numeric) {
  return new Intl.NumberFormat(language, {
    style: "percent",
    minimumFractionDigits: 3,
    maximumFractionDigits: 3,
  }).format(numeric / 100);
}

function buildCard(monitor, copy, days) {
  const card = serviceTemplate.content.firstElementChild.cloneNode(true);
  card.dataset.monitorId = monitor.id;
  const name = monitorName(monitor, copy);
  const heading = card.querySelector(".service-name");
  const link = document.createElement("a");
  link.href = monitorHref(monitor.id);
  link.textContent = name;
  link.setAttribute("aria-label", copy.openMonitor(name));
  heading.append(link);

  const percentage = card.querySelector(".percentage");
  const uptime = days === 30 ? monitor.uptime30d : monitor.uptime;
  percentage.dataset.tone = historyTone(uptime);
  percentage.textContent = uptime === null ? copy.noData : formatUptime(uptime);
  card.querySelector(".uptime-label").textContent = copy.uptime;
  card.querySelector(".service-uptime").hidden = uptime === null;
  const label = card.querySelector(".service-state");
  label.textContent = copy[monitor.state];
  label.dataset.tone = monitor.state;

  const history = card.querySelector(".history");
  if (!monitor.history.length) {
    history.hidden = true;
    return card;
  }
  history.setAttribute("aria-label", copy.historyFor(name, days));
  const recordedDays = renderHistoryBars(
    history.querySelector(".history-bars"),
    history.querySelector(".history-selection"),
    monitor.history,
    days,
    { language, percent: formatUptime, noData: copy.noData },
  );
  history.querySelector(".history-range").textContent = historyRangeLabel(
    language,
    days,
    recordedDays,
  );
  return card;
}

function renderMonitors(copy) {
  const monitors = snapshot?.monitors ?? [];
  const days = compactHistory.matches ? 30 : 90;
  const key = JSON.stringify([
    language,
    days,
    monitors.map(({ id, name, state, uptime, uptime30d, history }) => [
      id,
      name,
      state,
      uptime,
      uptime30d,
      history,
    ]),
  ]);
  if (key === lastListKey) return;
  lastListKey = key;
  const focused = document.activeElement;
  const monitorId = focused.closest(".service-card")?.dataset.monitorId;
  const cards = monitors.map((monitor) => buildCard(monitor, copy, days));
  serviceList.replaceChildren(...cards);
  const activeCard = cards.find((card) => card.dataset.monitorId === monitorId);
  if (activeCard && focused.dataset.date) {
    const day = [...activeCard.querySelectorAll(".history-day")].find(
      (button) => button.dataset.date === focused.dataset.date,
    );
    (day ?? activeCard.querySelector('[tabindex="0"]'))?.focus();
  } else if (activeCard && focused.matches("a")) {
    activeCard.querySelector(".service-name a")?.focus();
  }
  serviceList.hidden = monitors.length === 0;
  servicesEmpty.hidden = monitors.length > 0;
  servicesEmpty.textContent = copy.servicesEmpty;
  services.querySelector(".history-legend").hidden = !monitors.some(
    (monitor) => monitor.history.length,
  );
}

function renderControls(copy) {
  const soundOn = audioContext?.state === "running";
  soundButton.setAttribute("aria-pressed", String(soundOn));
  soundLabel.textContent = soundOn ? copy.soundOn : copy.soundOff;
  fullscreenButton.setAttribute("aria-pressed", String(Boolean(document.fullscreenElement)));
  const seconds = Math.ceil((nextRefreshAt - Date.now()) / 1000);
  countdown.hidden = seconds <= 0 || refreshing;
  if (!countdown.hidden) countdown.textContent = copy.nextUpdate(seconds);
}

function render(announce = false) {
  const copy = messages[language];
  const [view, tone] = statusView();
  const hasUpdate = Number.isFinite(snapshot?.updatedAt);
  const historical = hasUpdate && (view === "stale" || view === "error");
  const monitors = snapshot?.monitors ?? [];
  const monitor = monitors.find((entry) => entry.id === activeMonitor);
  const inDetail = activeMonitor !== null;
  for (const scenario of document.querySelectorAll(".demo a")) {
    scenario.href = inDetail
      ? monitorHref(activeMonitor, scenario.dataset.scenario)
      : scenario.dataset.scenario;
  }
  document.body.dataset.screen = inDetail ? "detail" : "overview";
  summary.hidden = services.hidden = inDetail;
  detailPanel.hidden = !inDetail || !monitor;
  unavailablePanel.hidden = !inDetail || Boolean(monitor);
  document.title = inDetail
    ? `${monitor ? monitorName(monitor, copy) : copy.pageTitle} · ${copy.title}`
    : copy.title;
  if (inDetail && monitor) {
    renderDetail(detailPanel, {
      monitor,
      name: monitorName(monitor, copy),
      language,
      updatedAt: snapshot.updatedAt,
      historical,
      view,
      backHref: overviewHref,
    });
  } else if (inDetail) {
    const reason =
      view === "loading" || view === "empty" || view === "error" || view === "stale"
        ? view
        : "missing";
    unavailablePanel.querySelector("a").href = overviewHref;
    unavailablePanel.querySelector("h2").textContent = copy[`${reason}Title`];
    unavailablePanel.querySelector("p").textContent = copy[`${reason}Detail`];
  }
  services.toggleAttribute("data-historical", historical);
  servicesTitle.textContent = historical ? copy.historicalTitle : copy.servicesTitle;
  summary.dataset.tone = tone;
  if (view === "operational") {
    const accent = document.createElement("strong");
    accent.textContent = copy.operationalAccent;
    summaryTitle.replaceChildren(copy.operationalLead, accent);
  } else {
    summaryTitle.textContent = copy[`${view}Title`];
  }
  summaryDetail.hidden = view === "operational";
  summaryDetail.textContent = copy[`${view}Detail`] ?? "";
  summary.querySelector(".summary-count").hidden = monitors.length === 0 || !hasUpdate;
  document.querySelector("#summary-count-value").textContent =
    `${monitors.filter((item) => item.state === "up").length} / ${monitors.length}`;
  document.querySelector("#summary-count-label").textContent = historical
    ? copy.lastHealthy
    : copy.healthy;
  renderMonitors(copy);
  sourceLink.href = snapshot?.sourceUrl ?? "https://uptimerobot.com/";
  sourceLink.hidden = Boolean(snapshot?.mock);

  updatedEmpty.hidden = hasUpdate;
  updatedTime.hidden = !hasUpdate;
  if (hasUpdate) {
    const date = new Date(snapshot.updatedAt);
    updatedTime.dateTime = date.toISOString();
    updatedTime.textContent = new Intl.DateTimeFormat(language, {
      hour: "numeric",
      minute: "2-digit",
      second: "2-digit",
    }).format(date);
    updatedTime.title = new Intl.DateTimeFormat(language, {
      dateStyle: "long",
      timeStyle: "long",
    }).format(date);
  }

  refreshButton.setAttribute("aria-disabled", String(refreshing));
  refreshButton.setAttribute("aria-busy", String(refreshing));
  refreshLabel.textContent = refreshing ? copy.refreshing : copy.refresh;
  renderControls(copy);
  if (announce) {
    const statesToAnnounce = (snapshot?.monitors ?? []).map(
      (monitor) => `${monitorName(monitor, copy)} — ${copy[monitor.state]}`,
    );
    const nextAnnouncement = inDetail
      ? monitor
        ? [monitorName(monitor, copy), historical ? copy.historicalTitle : "", copy[monitor.state]]
            .filter(Boolean)
            .join(". ")
        : unavailablePanel.querySelector("h2").textContent
      : [summaryTitle.textContent, servicesTitle.textContent, ...statesToAnnounce].join(". ");
    if (announcement.textContent !== nextAnnouncement) announcement.textContent = nextAnnouncement;
  }
}

function playAlert() {
  if (audioContext?.state !== "running") return;
  const start = audioContext.currentTime;
  const tone = audioContext.createOscillator();
  const volume = audioContext.createGain();
  tone.frequency.setValueAtTime(440, start);
  tone.frequency.setValueAtTime(330, start + 0.16);
  volume.gain.setValueAtTime(0.125, start);
  volume.gain.exponentialRampToValueAtTime(0.001, start + 0.45);
  tone.connect(volume).connect(audioContext.destination);
  tone.start(start);
  tone.stop(start + 0.45);
}

function translate(announce = false) {
  const copy = messages[language];
  document.documentElement.lang = language;
  description.content = copy.description;
  staticCopy.forEach((element) => {
    element.textContent = copy[element.dataset.copy];
  });
  updateControlLocale?.(language);
  render(announce);
}

function syncLanguage() {
  const next = preferredLanguage(language);
  if (next === language) return;
  language = next;
  translate(true);
}

async function refresh(manual = false) {
  if (refreshing) return;
  clearTimeout(refreshTimer);
  const [previousView] = statusView();
  refreshing = true;
  if (manual) announcement.textContent = "";
  render();
  try {
    const response = await fetch(overviewPath + "api/status", {
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error("Could not load status");
    snapshot = readSnapshot(await response.json(), response.headers.get("Date"));
    refreshFailed = false;
  } catch {
    refreshFailed = true;
  } finally {
    refreshing = false;
    if (statusView()[0] === "outage" && previousView !== "outage") playAlert();
    nextRefreshAt = document.hidden ? 0 : Date.now() + refreshIntervalMs;
    render(manual || !document.hidden);
    clearTimeout(expiryTimer);
    const remainingMs = snapshot?.expiresAt - Date.now();
    if (!snapshot?.stale && !refreshFailed && remainingMs > 0) {
      expiryTimer = setTimeout(() => render(!document.hidden), remainingMs);
    }
    if (!document.hidden) refreshTimer = setTimeout(refresh, refreshIntervalMs);
  }
}

function selectLanguage(next) {
  if (next === language || !Object.hasOwn(messages, next)) return;
  language = next;
  try {
    localStorage.setItem(languageKey, language);
  } catch {
    // The change still applies to the current page.
  }
  translate(true);
}

async function loadPreferences() {
  const styles = document.createElement("link");
  styles.rel = "stylesheet";
  styles.href = "/ui/preferences.css";
  const stylesReady = new Promise((resolve, reject) => {
    styles.onload = resolve;
    styles.onerror = () => reject(new Error("Could not load preferences stylesheet"));
  });
  document.head.append(styles);

  const [{ renderPreferences }] = await Promise.all([import("/ui/preferences.js"), stylesReady]);
  updateControlLocale = renderPreferences(
    document.querySelector("#preferences"),
    language,
    selectLanguage,
  );
}

window.addEventListener("storage", (event) => {
  if (
    (event.key === languageKey || event.key === null) &&
    event.storageArea === window.localStorage
  ) {
    syncLanguage();
  }
});
window.addEventListener("languagechange", syncLanguage);
refreshButton.addEventListener("click", () => refresh(true));
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    clearTimeout(refreshTimer);
    nextRefreshAt = 0;
  } else {
    render();
    refresh();
  }
});
window.addEventListener("pageshow", (event) => {
  if (event.persisted) {
    syncLanguage();
    render();
    refresh();
  }
});

fullscreenButton.addEventListener("click", async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch {
    renderControls(messages[language]);
  }
});
document.addEventListener("fullscreenchange", () => renderControls(messages[language]));
soundButton.addEventListener("click", async () => {
  try {
    const wasOn = audioContext?.state === "running";
    audioContext ??= new AudioContext();
    if (wasOn) await audioContext.suspend();
    else await audioContext.resume();
  } catch {
    // Sound remains off when audio playback is unavailable.
  }
  renderControls(messages[language]);
});
compactHistory.addEventListener("change", () => render());

fullscreenButton.hidden = !document.fullscreenEnabled;
soundButton.hidden = typeof AudioContext === "undefined";
setInterval(() => {
  if (!document.hidden) renderControls(messages[language]);
}, 1000);
refreshButton.hidden = false;
translate();
refresh();

loadPreferences().catch((error) => console.error("Could not load status preferences", error));
