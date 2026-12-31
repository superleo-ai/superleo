import { isToday } from "../canvas/data";
import { clip, clisOf, short, toolName, type WorldData } from "./clusterData";
import { cliName, isCore, isStandby } from "./hosts";

export type FleetAgentMetric = {
  id: string;
  cli: string;
  machine?: string;
  plan?: string;
  limited?: boolean;
  limitKind?: string;
  resetsAt?: number;
  tokensToday?: number;
  runsToday?: number;
  activeRuns?: number;
  termWorking?: number;
  termWaiting?: number;
  termIdle?: number;
  termTools?: number;
  doing?: string;
};

export type FleetSessionMetric = {
  agentId: string;
  cli: string;
  machine?: string;
  convId?: string;
  sessionId?: string;
  project?: string;
  title?: string;
  tail?: string[];
  state: "working" | "waiting" | "limited" | "idle" | "failed" | "done" | string;
  wait?: "permission" | "input" | string;
  tool?: string;
  source: "superleo" | "terminal" | "process" | string;
  since?: string;
  tools?: number;
  limited?: boolean;
  limitKind?: string;
  resetsAt?: number;
};

export type FleetOverview = {
  tokensToday: number;
  runsToday: number;
  failedToday: number;
  termTools: number;
  agents: FleetAgentMetric[];
  sessions?: FleetSessionMetric[];
};

export type FleetFeedItem = {
  key: string;
  agent: string;
  label: string;
  state: "working" | "waiting" | "limited" | "idle" | "done" | "failed";
  detail: string;
  focusKind: string;
  focusId: string;
};

export type FleetAgentRow = {
  key: string;
  name: string;
  sub: string;
  live: boolean;
  limited?: boolean;
  tokens: number;
  focusKind: string;
  focusId: string;
};

/** One concrete item requiring the user's executive decision right now. */
export type DecisionItem = {
  id: string;
  kind: "approval" | "terminal" | "limit" | "bee" | "failed" | "run" | "lost" | "report";
  severity: "urgent" | "warn" | "info";
  who: string;
  context: string;
  summary: string;
  at?: string;
  ref: string;
  action: "approve" | "handoff" | "reply" | "inspect";
  focusKind: string;
  focusId: string;
  machine?: string;
  convId?: string;
  agentId?: string;
};

/** One agent's live work row for the CEO "Who's doing what" board. */
export type LiveWorkItem = {
  key: string;
  who: string;
  machine?: string;
  project?: string;
  task: string;
  tool?: string;
  state: "working" | "waiting" | "limited" | "failed" | "done" | "idle";
  since?: string;
  resetsAt?: number;
  limitKind?: string;
  source?: string;
  focusKind: string;
  focusId: string;
  convId?: string;
  agentId?: string;
  taskId?: string;
  runId?: string;
};

export type FleetSummary = {
  totalTokens: number;
  totalToolCalls: number;
  codingRunsToday: number;
  activeTasks: number;
  codingSessions: number;
  agentsBusy: number;
  agentsTotal: number;
  failedToday: number;
  machinesOnline: number;
  anyWorking: boolean;
  /** Prioritized list of things waiting on a human decision right now. */
  decisions: DecisionItem[];
  /** Active, blocked, waiting, and recent work across every agent in the fleet. */
  liveWork: LiveWorkItem[];
  /** Ready/idle agents available for delegation. */
  readyAgents: LiveWorkItem[];
  /** Compact feed lines for the 3D holographic console screens. */
  feed: FleetFeedItem[];
  /** Unified clickable token leaderboard for the top-left HUD. */
  agentRows: FleetAgentRow[];
};

function fmtClock(unixSec?: number): string {
  if (!unixSec) return "";
  const d = new Date(unixSec * 1000);
  return isNaN(d.getTime()) ? "" : d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
}

function parseTermRef(ref?: string): { machine: string; cli: string; sessionId: string; agentId: string } | null {
  if (!ref || !ref.startsWith("term:")) return null;
  const parts = ref.slice(5).split("|");
  if (parts.length < 3) return null;
  const [machine, cli, sessionId] = parts;
  return { machine, cli, sessionId, agentId: machine ? `${cli}.${machine}` : cli };
}

function prettyAgent(id: string): { who: string; machine?: string } {
  const dot = id.indexOf(".");
  if (dot > 0) {
    return { who: `${id.slice(0, dot)}@${id.slice(dot + 1)}`, machine: id.slice(dot + 1) };
  }
  return { who: id };
}

/** Aggregates ALL live activity, tasks, tokens, tool calls, and human decision
 *  points across the entire SuperLeo fleet (Queen + Hive workers + Local/Remote
 *  Coding CLIs + Live Terminal Sessions + Bees + Named HA agents). */
export function summarizeFleet(data: WorldData): FleetSummary {
  const ov = data.fleet;
  const hiveRunning = data.hive.tasks.filter((t) => t.state === "running");
  const hiveFailedToday = data.hive.tasks.filter((t) => t.state === "failed" && isToday(t.started_at)).length;
  const runningRuns = data.runs.filter((r) => r.state === "running");
  const runsFailedToday = data.runs.filter((r) => r.state === "failed" && isToday(r.started)).length;
  const runningBees = data.bees.filter((b) => b.running);

  // Build maps for fast lookup.
  const ovAgents = ov?.agents ?? [];
  const ovSessions = ov?.sessions ?? [];
  const limitByAgent = new Map<string, FleetAgentMetric>();
  for (const a of ovAgents) limitByAgent.set(a.id, a);

  // Collect all terminal sessions across linked machines, relays, and FleetOverview.
  let termWorking = 0;
  let termWaiting = 0;
  let termTotal = 0;
  let termTools = 0;
  const termFeed: FleetFeedItem[] = [];
  const seenSess = new Set<string>();
  const ovSessionByKey = new Map<string, FleetSessionMetric>();
  for (const s of ovSessions) {
    if (s.sessionId) ovSessionByKey.set(`${s.machine || "core"}:${s.cli}:${s.sessionId}`, s);
  }

  const collectHostActivity = (machine: string, source: { activity?: any; cliActivity?: any }) => {
    const map = clisOf(source);
    for (const [cli, act] of Object.entries(map)) {
      if (!act?.sessions?.length) continue;
      for (const s of act.sessions) {
        const key = `${machine}:${cli}:${s.id}`;
        if (seenSess.has(key)) continue;
        seenSess.add(key);
        termTotal++;
        termTools += s.tools ?? 0;
        const isWork = s.state === "working";
        const isWait = s.state === "waiting";
        if (isWork) termWorking++;
        if (isWait) termWaiting++;
        const agentId = machine && machine !== "core" ? `${cli}.${machine}` : cli;
        const label = machine && machine !== "core" ? `${cli}@${machine}` : cli;
        const proj = s.project || cli;
        const enriched = ovSessionByKey.get(key);
        const what = isWork
          ? (s.tool ? `${proj} · ${toolName(s.tool)}` : enriched?.title ? `${proj} · ${clip(enriched.title, 26)}` : `${proj} · working`)
          : isWait
            ? (s.wait === "permission" ? `${proj} · OK? ${toolName(s.tool) || "tool"}` : `${proj} · waiting`)
            : `${proj} · idle`;
        termFeed.push({
          key: `term:${key}`,
          agent: agentId,
          label,
          state: isWork ? "working" : isWait ? "waiting" : "idle",
          detail: what,
          focusKind: "cli",
          focusId: agentId,
        });
      }
    }
  };

  for (const la of data.linked) collectHostActivity(la.name, la);
  for (const rel of data.hive.relays ?? []) collectHostActivity(rel.name, rel);

  // Include core terminal sessions from FleetOverview (not in data.linked).
  for (const s of ovSessions) {
    if (s.source === "superleo" || s.machine) continue;
    const key = `core:${s.cli}:${s.sessionId || s.convId || s.project}`;
    if (seenSess.has(key)) continue;
    seenSess.add(key);
    termTotal++;
    termTools += s.tools ?? 0;
    const isWork = s.state === "working";
    const isWait = s.state === "waiting";
    if (isWork) termWorking++;
    if (isWait) termWaiting++;
    const proj = s.project || s.cli;
    const what = isWork
      ? (s.tool ? `${proj} · ${toolName(s.tool)}` : s.title ? `${proj} · ${clip(s.title, 26)}` : `${proj} · working`)
      : isWait
        ? (s.wait === "permission" ? `${proj} · OK? ${toolName(s.tool) || "tool"}` : `${proj} · waiting`)
        : `${proj} · idle`;
    termFeed.push({
      key: `term:${key}`,
      agent: s.agentId,
      label: s.cli,
      state: isWork ? "working" : isWait ? "waiting" : s.limited ? "limited" : "idle",
      detail: what,
      focusKind: "cli",
      focusId: s.agentId,
    });
  }

  // Fallback for core agent counters if sessions array wasn't populated (older core).
  if (ovSessions.length === 0) {
    for (const a of ovAgents) {
      if (a.machine === "" && (a.termWorking || a.termWaiting || a.termIdle)) {
        const k = `core:${a.cli}`;
        if (![...seenSess].some((x) => x.startsWith(k))) {
          termWorking += a.termWorking ?? 0;
          termWaiting += a.termWaiting ?? 0;
          termTotal += (a.termWorking ?? 0) + (a.termWaiting ?? 0) + (a.termIdle ?? 0);
          if (a.doing) {
            termFeed.push({
              key: `core-term:${a.id}`,
              agent: a.id,
              label: a.cli,
              state: (a.termWorking ?? 0) > 0 ? "working" : (a.termWaiting ?? 0) > 0 ? "waiting" : "idle",
              detail: a.doing,
              focusKind: "cli",
              focusId: a.id,
            });
          }
        }
      }
    }
  }

  // Annotate terminal feed items with active rate-limit info.
  const nowSec = Date.now() / 1000;
  for (const item of termFeed) {
    const m = limitByAgent.get(item.agent);
    if (m?.limited && (!m.resetsAt || m.resetsAt > nowSec) && item.state === "idle") {
      item.state = "limited";
      const clk = fmtClock(m.resetsAt);
      item.detail = `${item.detail.replace(/ · idle$/, "")} · ${m.limitKind || "5h"} limit${clk ? ` ${clk}` : ""}`;
    }
  }

  // Named HA / remote agents & CLI agents from topology hosts.
  const hostAgents = (data.hosts ?? []).flatMap((h) => h.agents.map((a) => ({ host: h, agent: a })));
  const busyHostCLIs = new Set<string>();
  const busyNamedAgents: FleetFeedItem[] = [];
  let totalCliAndNamed = 0;
  for (const { host, agent } of hostAgents) {
    if (agent.kind === "cli") {
      totalCliAndNamed++;
      if (agent.state === "working" || agent.state === "waiting") {
        busyHostCLIs.add(`${host.name}:${agent.name}`);
      }
    } else if (agent.kind === "agent" && !isStandby(agent)) {
      totalCliAndNamed++;
      if (agent.state === "working" || agent.activity === "working") {
        const focusId = host.kind === "ha" ? agent.name : `${agent.name}.${agent.via || host.name}`;
        busyNamedAgents.push({
          key: `named:${focusId}`,
          agent: focusId,
          label: `${agent.name}@${host.name}`,
          state: "working",
          detail: agent.activity || agent.state,
          focusKind: "agent",
          focusId,
        });
      }
    }
  }

  // ── 1. Decisions Queue ("哪里需要我决策？") ──────────────────────────────
  const decisions: DecisionItem[] = [];
  const seenDec = new Set<string>();

  for (const it of data.attention) {
    if (it.level !== "needs") continue;
    const decKey = `${it.kind}:${it.ref ?? it.title}`;
    if (seenDec.has(decKey)) continue;
    seenDec.add(decKey);

    switch (it.kind) {
      case "approval": {
        const asker = it.title.split(" asks")[0].split(" · ")[0].trim() || "SuperLeo";
        const isQueen = asker === "SuperLeo" || asker === "queen";
        const p = prettyAgent(asker);
        decisions.push({
          id: decKey,
          kind: "approval",
          severity: "urgent",
          who: isQueen ? "queen" : p.who,
          context: "Approval",
          summary: clip(it.detail || it.title, 76),
          at: it.at,
          ref: it.ref ?? "",
          action: "approve",
          focusKind: isQueen ? "hall" : "cli",
          focusId: isQueen ? "queen" : asker,
          machine: p.machine,
        });
        break;
      }
      case "terminal": {
        const parsed = parseTermRef(it.ref);
        const who = parsed ? (parsed.machine ? `${parsed.cli}@${parsed.machine}` : parsed.cli) : it.title.replace(/ is waiting in terminal$/, "");
        decisions.push({
          id: decKey,
          kind: "terminal",
          severity: it.detail?.toLowerCase().includes("permission") ? "urgent" : "warn",
          who,
          context: "Terminal",
          summary: clip(it.detail || it.title, 76),
          at: it.at,
          ref: it.ref ?? "",
          action: "reply",
          focusKind: "cli",
          focusId: parsed?.agentId || who.replace("@", "."),
          machine: parsed?.machine,
          convId: parsed ? it.ref : undefined,
          agentId: parsed?.agentId,
        });
        break;
      }
      case "limit": {
        const agentId = it.ref || "";
        const p = prettyAgent(agentId || it.title.split(" ")[0]);
        decisions.push({
          id: decKey,
          kind: "limit",
          severity: "warn",
          who: p.who,
          context: "Quota limit",
          summary: clip(it.detail || it.title, 76),
          at: it.at,
          ref: agentId,
          action: "handoff",
          focusKind: "cli",
          focusId: agentId,
          machine: p.machine,
          agentId,
        });
        break;
      }
      case "bee": {
        const bee = data.bees.find((b) => b.id === it.ref);
        decisions.push({
          id: decKey,
          kind: "bee",
          severity: "warn",
          who: bee?.name || it.title.replace(/ is waiting for you$/, ""),
          context: "Agent question",
          summary: clip(it.detail || bee?.waitingFor || it.title, 76),
          at: it.at,
          ref: it.ref ?? "",
          action: "reply",
          focusKind: "bee",
          focusId: it.ref ?? "",
        });
        break;
      }
      case "failed": {
        const task = data.hive.tasks.find((x) => x.id === it.ref);
        const worker = task?.worker || it.title.split(" ")[0];
        decisions.push({
          id: decKey,
          kind: "failed",
          severity: "warn",
          who: short(worker),
          context: "Order failed",
          summary: clip(it.detail || task?.prompt || it.title, 76),
          at: it.at,
          ref: it.ref ?? "",
          action: "inspect",
          focusKind: "worker",
          focusId: worker,
        });
        break;
      }
      case "run": {
        const run = data.runs.find((r) => r.id === it.ref);
        const agentId = run ? (run.remote && !run.agent.includes(".") ? `${run.agent}.${run.remote}` : run.agent) : it.title.split(" ")[0];
        const p = prettyAgent(agentId);
        decisions.push({
          id: decKey,
          kind: "run",
          severity: "warn",
          who: p.who,
          context: "Run failed",
          summary: clip(it.detail || run?.prompt || it.title, 76),
          at: it.at,
          ref: it.ref ?? "",
          action: "inspect",
          focusKind: "cli",
          focusId: agentId,
          machine: p.machine,
          agentId,
        });
        break;
      }
      case "lost": {
        const workerId = it.ref || it.title.split(" ")[0];
        decisions.push({
          id: decKey,
          kind: "lost",
          severity: "warn",
          who: short(workerId),
          context: "Offline",
          summary: clip(it.detail || it.title, 76),
          at: it.at,
          ref: workerId,
          action: "inspect",
          focusKind: "worker",
          focusId: workerId,
        });
        break;
      }
      case "report": {
        decisions.push({
          id: decKey,
          kind: "report",
          severity: "info",
          who: it.title,
          context: "Report",
          summary: clip(it.detail || it.title, 76),
          at: it.at,
          ref: it.ref ?? "",
          action: "inspect",
          focusKind: "bee",
          focusId: it.ref ?? "",
        });
        break;
      }
    }
  }

  // Client-side safety net: if FleetOverview already shows an active rate limit
  // or waiting terminal session before Attention() finishes its next poll,
  // surface it immediately so there is zero lag.
  for (const s of ovSessions) {
    if (s.state === "waiting" && s.source !== "process") {
      const ref = s.convId || s.agentId;
      const decKey = `terminal:${ref}`;
      if (!seenDec.has(decKey)) {
        seenDec.add(decKey);
        const who = s.machine ? `${s.cli}@${s.machine}` : s.cli;
        const proj = s.project || s.cli;
        decisions.push({
          id: decKey,
          kind: "terminal",
          severity: s.wait === "permission" ? "urgent" : "warn",
          who,
          context: proj,
          summary: s.wait === "permission"
            ? `Permission required${s.tool ? ` · ${toolName(s.tool)}` : ""}`
            : (s.title ? clip(s.title, 68) : "Waiting for reply"),
          at: s.since,
          ref,
          action: "reply",
          focusKind: "cli",
          focusId: s.agentId,
          machine: s.machine,
          convId: s.convId,
          agentId: s.agentId,
        });
      }
    }
  }
  for (const m of ovAgents) {
    if (!m.limited || (m.resetsAt && m.resetsAt <= nowSec)) continue;
    if (!m.resetsAt && (m.activeRuns ?? 0) + (m.termWorking ?? 0) + (m.termWaiting ?? 0) + (m.termIdle ?? 0) + (m.runsToday ?? 0) === 0) continue;
    const decKey = `limit:${m.id}`;
    if (seenDec.has(decKey)) continue;
    seenDec.add(decKey);
    const sess = ovSessions.find((x) => x.agentId === m.id && x.project);
    const clk = fmtClock(m.resetsAt);
    decisions.push({
      id: decKey,
      kind: "limit",
      severity: "warn",
      who: m.machine ? `${m.cli}@${m.machine}` : m.cli,
      context: sess?.project || "Quota limit",
      summary: `${m.limitKind || "5h"} ${m.plan ? `${m.plan} ` : ""}limit${clk ? ` · resets ${clk}` : ""}`,
      ref: m.id,
      action: "handoff",
      focusKind: "cli",
      focusId: m.id,
      machine: m.machine,
      agentId: m.id,
    });
  }

  const decRank: Record<DecisionItem["kind"], number> = {
    approval: 0, terminal: 1, limit: 2, bee: 3, failed: 4, run: 5, lost: 6, report: 7,
  };
  decisions.sort((a, b) => (decRank[a.kind] ?? 9) - (decRank[b.kind] ?? 9));

  // ── 2. Live Work Board ("哪个 Agent 在干什么活儿？") ────────────────────
  const liveWork: LiveWorkItem[] = [];
  const busyAgentKeys = new Set<string>();
  const seenWork = new Set<string>();

  // 2a. Queen (when active).
  const queenDoing = data.meter.members.find((m) => m.name === "queen" && m.live)?.doing;
  if (data.busy || data.meter.total.live) {
    busyAgentKeys.add("queen");
    liveWork.push({
      key: "work:queen",
      who: "queen",
      task: clip(queenDoing || "Thinking…", 64),
      state: "working",
      focusKind: "hall",
      focusId: "queen",
    });
  }

  // 2b. Running hive worker orders.
  for (const t of hiveRunning) {
    busyAgentKeys.add(t.worker);
    liveWork.push({
      key: `work:hive:${t.id}`,
      who: short(t.worker),
      task: clip(t.prompt, 64),
      tool: t.tool ? toolName(t.tool) : undefined,
      state: "working",
      since: t.started_at,
      focusKind: "worker",
      focusId: t.worker,
      taskId: t.id,
    });
  }

  // 2c. Enriched sessions from FleetOverview (waiting, limited, working, active idle).
  for (const s of ovSessions) {
    const isImportant = s.state === "waiting" || s.state === "working" || s.limited || (s.source !== "process" && ((s.tools ?? 0) > 0 || Boolean(s.title)));
    if (!isImportant) continue;
    const wKey = s.convId || `${s.agentId}:${s.project || s.sessionId || s.source}`;
    if (seenWork.has(wKey)) continue;
    seenWork.add(wKey);
    busyAgentKeys.add(s.agentId);
    const who = s.machine ? `${s.cli}@${s.machine}` : s.cli;
    const clk = s.limited ? fmtClock(s.resetsAt) : "";
    const tool = s.tool ? toolName(s.tool) : undefined;
    let task = "";
    if (s.state === "waiting") {
      task = s.wait === "permission"
        ? `Permission required${tool ? ` · ${tool}` : ""}`
        : (s.title ? clip(s.title, 60) : "Waiting for reply");
    } else if (s.limited) {
      task = s.title ? clip(s.title, 60) : "Quota limit reached";
    } else if (s.title) {
      task = clip(s.title, 64);
    } else if (tool) {
      task = tool;
    } else {
      task = s.source === "process" ? "Active process" : s.state === "working" ? "Working…" : "Idle session";
    }
    liveWork.push({
      key: `work:sess:${wKey}`,
      who,
      machine: s.machine,
      project: s.project,
      task,
      tool,
      state: s.state === "waiting" ? "waiting" : s.limited ? "limited" : s.state === "working" ? "working" : "idle",
      since: s.since,
      resetsAt: s.resetsAt,
      limitKind: s.limitKind,
      source: s.source,
      focusKind: "cli",
      focusId: s.agentId,
      convId: s.convId,
      agentId: s.agentId,
    });
  }

  // 2d. Active SuperLeo coding runs not already covered by ovSessions.
  for (const r of runningRuns) {
    const focusId = r.remote && !r.agent.includes(".") ? `${r.agent}.${r.remote}` : r.agent;
    const thread = (r as { thread?: string }).thread;
    const convId = thread ? `cli:${thread}` : undefined;
    if (convId && seenWork.has(convId)) continue;
    seenWork.add(convId || `run:${r.id}`);
    busyAgentKeys.add(focusId);
    liveWork.push({
      key: `work:run:${r.id}`,
      who: r.remote ? `${r.agent.split(".")[0]}@${r.remote}` : r.agent,
      machine: r.remote,
      task: clip(r.prompt, 64),
      state: "working",
      since: r.started,
      focusKind: "cli",
      focusId,
      convId,
      agentId: focusId,
      runId: r.id,
    });
  }

  // 2e. Bees running or waiting.
  for (const b of data.bees) {
    if (!b.running && !b.waitingFor) continue;
    busyAgentKeys.add(`bee:${b.id}`);
    liveWork.push({
      key: `work:bee:${b.id}`,
      who: b.name,
      task: clip(b.waitingFor || b.goal || "Running…", 64),
      state: b.waitingFor ? "waiting" : "working",
      focusKind: "bee",
      focusId: b.id,
    });
  }

  // 2f. Named working HA/remote agents.
  for (const na of busyNamedAgents) {
    if (busyAgentKeys.has(na.agent)) continue;
    busyAgentKeys.add(na.agent);
    liveWork.push({
      key: `work:${na.key}`,
      who: na.label,
      task: clip(na.detail, 60),
      state: "working",
      focusKind: na.focusKind,
      focusId: na.focusId,
    });
  }

  // 2f-bis. Rate-limited coding agents not already represented by a session row
  // (e.g. terminal closed after hitting 5h limit, still blocked until resetsAt).
  for (const m of ovAgents) {
    if (!m.limited || (m.resetsAt && m.resetsAt <= nowSec)) continue;
    if (!m.resetsAt && (m.activeRuns ?? 0) + (m.termWorking ?? 0) + (m.termWaiting ?? 0) + (m.termIdle ?? 0) + (m.runsToday ?? 0) === 0) continue;
    if (busyAgentKeys.has(m.id)) continue;
    busyAgentKeys.add(m.id);
    const clk = fmtClock(m.resetsAt);
    liveWork.push({
      key: `work:limit:${m.id}`,
      who: m.machine ? `${m.cli}@${m.machine}` : m.cli,
      machine: m.machine,
      task: m.plan ? `${m.plan} · quota reached` : "Quota limit reached",
      state: "limited",
      resetsAt: m.resetsAt,
      limitKind: m.limitKind,
      focusKind: "cli",
      focusId: m.id,
      agentId: m.id,
    });
  }

  // 2g. Recent finished/failed coding runs today for agents with no active row yet.
  for (const r of data.runs.filter((x) => x.state !== "running" && isToday(x.started)).slice(0, 6)) {
    const focusId = r.remote && !r.agent.includes(".") ? `${r.agent}.${r.remote}` : r.agent;
    if (busyAgentKeys.has(focusId)) continue;
    busyAgentKeys.add(focusId);
    const thread = (r as { thread?: string }).thread;
    liveWork.push({
      key: `work:recent:${r.id}`,
      who: r.remote ? `${r.agent.split(".")[0]}@${r.remote}` : r.agent,
      machine: r.remote,
      task: clip(r.prompt, 60),
      state: r.state === "failed" ? "failed" : "done",
      since: r.started,
      focusKind: "cli",
      focusId,
      convId: thread ? `cli:${thread}` : undefined,
      agentId: focusId,
      runId: r.id,
    });
  }

  const workRank = (w: LiveWorkItem): number => {
    if (w.state === "waiting") return 0;
    if (w.state === "limited") return 1;
    if (w.state === "failed") return 2;
    if (w.state === "working" && w.source !== "process") return 3;
    if (w.state === "working") return 4;
    if (w.state === "done") return 5;
    return 6;
  };
  liveWork.sort((a, b) => workRank(a) - workRank(b));

  // ── 3. Ready / Idle Fleet Roster (so "All" tab shows every agent) ───────
  const readyAgents: LiveWorkItem[] = [];
  const seenReady = new Set<string>(busyAgentKeys);
  if (!seenReady.has("queen")) {
    seenReady.add("queen");
    readyAgents.push({
      key: "ready:queen",
      who: "queen",
      task: "",
      state: "idle",
      focusKind: "hall",
      focusId: "queen",
    });
  }
  for (const { host, agent } of hostAgents) {
    if (isCore(agent) || isStandby(agent) || host.state === "lost") continue;
    if (agent.kind === "superleo") {
      if (seenReady.has(agent.name)) continue;
      seenReady.add(agent.name);
      readyAgents.push({
        key: `ready:worker:${agent.name}`,
        who: short(agent.name),
        machine: host.name,
        task: agent.state === "lost" ? "Not answering" : "",
        state: agent.state === "lost" ? "failed" : "idle",
        focusKind: "worker",
        focusId: agent.name,
      });
    } else if (agent.kind === "cli") {
      const cli = cliName(agent);
      const via = agent.via && agent.via !== "core" ? agent.via : "";
      const id = via ? `${cli}.${via}` : cli;
      if (seenReady.has(id)) continue;
      seenReady.add(id);
      readyAgents.push({
        key: `ready:cli:${id}`,
        who: via ? `${cli}@${via}` : cli,
        machine: via || undefined,
        task: "",
        state: "idle",
        focusKind: "cli",
        focusId: id,
        agentId: id,
      });
    } else if (agent.kind === "agent") {
      const focusId = host.kind === "ha" ? agent.name : `${agent.name}.${agent.via || host.name}`;
      if (seenReady.has(focusId)) continue;
      seenReady.add(focusId);
      readyAgents.push({
        key: `ready:agent:${focusId}`,
        who: host.kind === "ha" ? `${agent.name} · HA` : `${agent.name}@${host.name}`,
        machine: host.on || host.name,
        task: "",
        state: "idle",
        focusKind: "agent",
        focusId,
      });
    }
  }

  // ── 4. Compact 3D Screen Feed ───────────────────────────────────────────
  const feed: FleetFeedItem[] = liveWork.slice(0, 8).map((w) => ({
    key: w.key,
    agent: w.agentId || w.focusId,
    label: w.who,
    state: w.state,
    detail: w.project && !w.task.startsWith(w.project) ? `${w.project} · ${w.task}` : w.task,
    focusKind: w.focusKind,
    focusId: w.focusId,
  }));
  // Backfill from termFeed if liveWork had fewer items (e.g. unit test without ov.sessions).
  for (const item of termFeed) {
    if (!feed.some((f) => f.agent === item.agent && f.detail === item.detail)) {
      feed.push(item);
    }
  }

  // ── 5. Unified Clickable Token Leaderboard (Top-Left HUD) ──────────────
  const agentRows: FleetAgentRow[] = [];
  const rowKeys = new Set<string>();
  for (const m of data.meter.members) {
    if (m.tokens === 0 && !m.live) continue;
    const key = `hive:${m.name}`;
    rowKeys.add(key);
    agentRows.push({
      key,
      name: short(m.name),
      sub: m.live ? clip(m.doing || "working", 24) : "",
      live: m.live,
      tokens: m.tokens,
      focusKind: m.name === "queen" ? "hall" : "worker",
      focusId: m.name,
    });
  }
  for (const a of ovAgents) {
    const active = (a.activeRuns ?? 0) + (a.termWorking ?? 0) + (a.termWaiting ?? 0) > 0;
    const hasSignal = active || (a.tokensToday ?? 0) > 0 || (a.runsToday ?? 0) > 0 || a.limited || Boolean(a.doing);
    if (!hasSignal) continue;
    const key = `cli:${a.id}`;
    if (rowKeys.has(key)) continue;
    rowKeys.add(key);
    const label = a.machine ? `${a.cli}@${a.machine}` : a.cli;
    const clk = a.limited ? fmtClock(a.resetsAt) : "";
    const sub = a.limited
      ? `${a.limitKind || "5h"} limit${clk ? ` ${clk}` : ""}`
      : a.doing
        ? clip(a.doing, 24)
        : a.runsToday
          ? `${a.runsToday} runs`
          : "";
    agentRows.push({
      key,
      name: label,
      sub,
      live: active,
      limited: a.limited,
      tokens: a.tokensToday ?? 0,
      focusKind: "cli",
      focusId: a.id,
    });
  }
  agentRows.sort((a, b) => {
    if (a.live !== b.live) return a.live ? -1 : 1;
    if (a.tokens !== b.tokens) return b.tokens - a.tokens;
    return a.name.localeCompare(b.name);
  });

  const hiveWorkersBusy = new Set(hiveRunning.map((t) => t.worker)).size;
  const codingRunsAgentsBusy = new Set(runningRuns.map((r) => `${r.remote || "core"}:${r.agent}`)).size;
  const termAgentsBusy = new Set(
    ovSessions.filter((s) => s.state === "working" || s.state === "waiting").map((s) => s.agentId),
  ).size;
  const agentsBusy =
    hiveWorkersBusy +
    Math.max(busyHostCLIs.size, codingRunsAgentsBusy + termAgentsBusy, termWorking > 0 ? 1 : 0) +
    busyNamedAgents.length;
  const activeTasks = hiveRunning.length + runningRuns.length + termWorking + termWaiting + runningBees.length;
  const codingSessions = runningRuns.length + termTotal;
  const totalTokens = (data.meter.total.tokens ?? 0) + (ov?.tokensToday ?? 0);
  const totalToolCalls = (data.meter.total.calls ?? 0) + Math.max(termTools, ov?.termTools ?? 0);
  const codingRunsToday = Math.max(
    ov?.runsToday ?? 0,
    data.runs.filter((r) => isToday(r.started)).length,
  );
  const failedToday = hiveFailedToday + Math.max(runsFailedToday, ov?.failedToday ?? 0);
  const machinesOnline = data.hosts
    ? data.hosts.filter((h) => h.state === "live").length
    : 1 + data.linked.length;

  return {
    totalTokens,
    totalToolCalls,
    codingRunsToday,
    activeTasks,
    codingSessions,
    agentsBusy,
    agentsTotal: data.hive.members.length + totalCliAndNamed,
    failedToday,
    machinesOnline,
    anyWorking: data.busy || data.meter.total.live || activeTasks > 0,
    decisions,
    liveWork,
    readyAgents,
    feed: feed.slice(0, 8),
    agentRows: agentRows.slice(0, 8),
  };
}
