// 模型高峰时段提醒 — host 静态插件。
// 高峰时段内新任务默认先询问是否继续（阻断式），可切换为仅弹出提醒；
// 进入高峰时段时提醒一次；提供「本时段不再询问/提醒」免打扰。
// 配置读取自 $DSH_HOME/peak-reminder.json，每 60 秒重载。
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const HOME_DIR = process.env.DSH_HOME && process.env.DSH_HOME.length
  ? process.env.DSH_HOME
  : join(homedir(), ".dsh");
const CONFIG_PATH = join(HOME_DIR, "peak-reminder.json");

const DEFAULT_CONFIG = {
  enabled: true,
  mode: "block",
  windows: [
    { start: 9 * 60, end: 12 * 60 },
    { start: 14 * 60, end: 18 * 60 },
  ],
  timeoutSeconds: 300,
};

function cloneConfig(value) {
  return JSON.parse(JSON.stringify(value));
}

function normalizeConfig(data) {
  if (!data || typeof data !== "object") return cloneConfig(DEFAULT_CONFIG);
  const out = cloneConfig(DEFAULT_CONFIG);
  if (typeof data.enabled === "boolean") out.enabled = data.enabled;
  if (data.mode === "block" || data.mode === "notify") out.mode = data.mode;
  if (Array.isArray(data.windows)) {
    const windows = [];
    for (const w of data.windows) {
      if (w && Number.isInteger(w.start) && Number.isInteger(w.end) && w.start >= 0 && w.end <= 1440 && w.start < w.end) {
        windows.push({ start: w.start, end: w.end });
      }
    }
    if (windows.length > 0 && windows.length <= 8) {
      windows.sort((a, b) => a.start - b.start);
      out.windows = windows;
    }
  }
  if (Number.isInteger(data.timeoutSeconds) && data.timeoutSeconds >= 30 && data.timeoutSeconds <= 3600) {
    out.timeoutSeconds = data.timeoutSeconds;
  }
  return out;
}

export const name = "peak-reminder";
export const inject = ["timer"];

export function apply(ctx) {
  function loadConfig() {
    try {
      return normalizeConfig(JSON.parse(readFileSync(CONFIG_PATH, "utf8")));
    } catch {
      return cloneConfig(DEFAULT_CONFIG);
    }
  }

  let cfg = loadConfig();
  let suppressKey = "";

  let wasInPeak = false;
  let entryNoticeKey = "";
  let lastAgent = null;
  let boundaryDispose = null;

  function bjDate(date) {
    const utcMs = date.getTime() + date.getTimezoneOffset() * 60000;
    return new Date(utcMs + 8 * 3600000);
  }
  function bjMinutes(date) {
    const b = bjDate(date);
    return b.getHours() * 60 + b.getMinutes();
  }
  function pad2(n) { return (n < 10 ? "0" : "") + n; }
  function windowOf(minutes, windows) {
    for (const w of windows) {
      if (minutes >= w.start && minutes < w.end) return w;
    }
    return null;
  }
  function labelOf(w) {
    return pad2(Math.floor(w.start / 60)) + ":" + pad2(w.start % 60) + "–" + pad2(Math.floor(w.end / 60)) + ":" + pad2(w.end % 60);
  }
  function nowState() {
    const now = new Date();
    const m = bjMinutes(now);
    return { m, w: windowOf(m, cfg.windows), bj: bjDate(now) };
  }
  function dayKey(bj) {
    return bj.getFullYear() + "-" + (bj.getMonth() + 1) + "-" + bj.getDate();
  }
  function windowKey(w) {
    if (!w) return "";
    return dayKey(bjDate(new Date())) + ":" + w.start;
  }
  function nextBoundary(m, windows) {
    let best = Infinity;
    for (const w of windows) {
      for (const b of [w.start, w.end]) {
        const d = b > m ? b : b + 1440;
        if (d < best) best = d;
      }
    }
    return best;
  }

  function checkTransition() {
    const s = nowState();
    if (cfg.enabled && s.w && !wasInPeak) {
      const key = windowKey(s.w);
      if (key !== entryNoticeKey) {
        entryNoticeKey = key;
        showEntryNotice(s.w);
      }
    }
    wasInPeak = !!s.w;
  }

  function scheduleBoundary() {
    if (!cfg.windows.length) { boundaryDispose = null; return; }
    const s = nowState();
    const boundary = nextBoundary(s.m, cfg.windows);
    const now = new Date();
    const ms = Math.max(1000, (boundary - s.m) * 60000 - (now.getSeconds() * 1000 + now.getMilliseconds()));
    boundaryDispose = ctx.timeout(() => {
      checkTransition();
      scheduleBoundary();
    }, ms);
  }

  function askViaUI(agent, item, opts) {
    const uq = ctx.get("userQuestions");
    if (!uq) return Promise.resolve("continue");
    const controller = new AbortController();
    const turnSignal = opts && opts.signal;
    const onAbort = () => controller.abort();
    if (turnSignal && typeof turnSignal.addEventListener === "function") {
      turnSignal.addEventListener("abort", onAbort, { once: true });
    }
    const autoMs = (opts && opts.autoMs) || cfg.timeoutSeconds * 1000;
    const timeout = ctx.timeout(() => controller.abort(), autoMs);
    return uq.ask({
      agent,
      questions: [item],
      signal: controller.signal,
    }).then((res) => {
      const ans = res && res.answers && res.answers.find((a) => a.id === item.id);
      const choice = ans && ans.selected && ans.selected[0];
      if (choice === "取消本次任务" || choice === "暂停任务") return "cancel";
      if (choice === "本时段不再询问" || choice === "本时段不再提醒") return "suppress";
      return "continue";
    }).catch(() => "continue").finally(() => {
      timeout();
      if (turnSignal && typeof turnSignal.removeEventListener === "function") {
        turnSignal.removeEventListener("abort", onAbort);
      }
    });
  }

  function rootAgentFor(agent) {
    const agents = ctx.get("agents");
    if (!agents) return undefined;
    try {
      const roots = agents.roots();
      if (roots.includes(agent)) return agent;
      return roots.find((r) => {
        try { return agents.isOwnedBy(agent.id, r); } catch { return false; }
      });
    } catch {
      return undefined;
    }
  }

  function pauseActiveGoal() {
    const goals = ctx.get("goals");
    if (!goals || !lastAgent) return false;
    try {
      const view = goals.get(lastAgent);
      if (view && view.phase === "active") {
        goals.pause(lastAgent, view);
        return true;
      }
    } catch (err) {
      console.error("[peak-reminder] pause goal failed", err);
    }
    return false;
  }

  ctx.on("agent/pre-step", async (payload, next) => {
    try {
      if (payload && payload.agent) lastAgent = payload.agent;
      const fresh = Array.isArray(payload && payload.messages) && payload.messages.length > 0;
      const s = nowState();
      if (!cfg.enabled || !fresh || !s.w) return next();
      if (suppressKey === windowKey(s.w)) return next();
      const root = rootAgentFor(payload.agent);
      if (!root) return next();

      if (cfg.mode === "notify") {
        askViaUI(root, {
          id: "peak-continue",
          header: "模型高峰时段提醒",
          question: "当前处于模型高峰时段（北京时间 " + labelOf(s.w) + "），API 调用价格为闲时的 2 倍。",
          options: [{ label: "知道了" }, { label: "暂停任务" }, { label: "本时段不再提醒" }],
        }, { signal: payload.signal, autoMs: 60000 }).then((choice) => {
          if (choice === "cancel") pauseActiveGoal();
          else if (choice === "suppress") suppressKey = windowKey(s.w);
        });
        return next();
      }

      const answer = await askViaUI(root, {
        id: "peak-continue",
        header: "模型高峰时段提醒",
        question: "当前处于模型高峰时段（北京时间 " + labelOf(s.w) + "），API 调用价格为闲时的 2 倍。是否继续提交的任务？",
        options: [{ label: "继续任务" }, { label: "取消本次任务" }, { label: "本时段不再询问" }],
      }, { signal: payload.signal });
      if (answer === "cancel") return { kind: "reject" };
      if (answer === "suppress") suppressKey = windowKey(s.w);
      return next();
    } catch (err) {
      console.error("[peak-reminder] gate error", err);
      return next();
    }
  });

  function showEntryNotice(w) {
    const agents = ctx.get("agents");
    const roots = agents ? agents.roots() : [];
    const root = roots[0];
    if (!root) return;
    askViaUI(root, {
      id: "peak-entry",
      header: "已进入模型高峰时段",
      question: "已进入模型高峰时段（北京时间 " + labelOf(w) + "），API 调用价格为闲时的 2 倍。",
      options: [{ label: "知道了" }, { label: "暂停任务" }, { label: "本时段不再提醒" }],
    }, { autoMs: 120000 }).then((choice) => {
      if (choice === "cancel") pauseActiveGoal();
      else if (choice === "suppress") suppressKey = windowKey(w);
    });
  }

  function configText() {
    const s = nowState();
    return [
      "模型高峰提醒",
      "启用：" + (cfg.enabled ? "是" : "否"),
      "提醒方式：" + (cfg.mode === "notify" ? "仅弹出提醒" : "阻断确认"),
      "高峰时段（北京时间）：" + (cfg.windows.length ? cfg.windows.map(labelOf).join("、") : "（无）"),
      "无应答自动继续：" + cfg.timeoutSeconds + " 秒",
      "本时段免打扰：" + (suppressKey === windowKey(s.w) ? "是" : "否"),
      "当前：" + (s.w ? "高峰中 " + labelOf(s.w) : "闲时"),
      "配置文件：" + CONFIG_PATH,
    ].join("\n");
  }

  ctx.inject(["commands"], (commandsCtx) => {
    commandsCtx.effect(() => commandsCtx.commands.register({
      name: "peak",
      description: "查看模型高峰提醒的配置与状态。",
      handler: () => {
        return { kind: "success", text: configText() };
      },
    }));
  });

  checkTransition();
  scheduleBoundary();
  ctx.interval(() => {
    cfg = loadConfig();
    checkTransition();
  }, 60000);
}
