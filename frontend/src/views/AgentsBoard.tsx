import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { Activity, Brain, CheckIcon, ChevronRightIcon, HexagonIcon, LayoutGridIcon, PinOffIcon, PlusIcon, RotateCcwIcon, ServerIcon, ShieldCheckIcon, TerminalIcon, Wrench } from "lucide-react";
import { CodingSessions } from "../../wailsjs/go/app/App";
import { EventsOn } from "../../wailsjs/runtime";
import { useI18n } from "../lib/i18n";
import { PATHS } from "../lib/routes";
import type { AttentionItem } from "../canvas/attention";
import { useCodingRuns, useHive, useHosts, type HAService, type Host, type HostAgent } from "../canvas/data";
import type { CodingRun } from "../canvas/tiles";
import { fmtK, usePulse } from "../components/Reactor";
import { useEngineUsage } from "../components/HiveMeter";
import { cliName, isCore, isStandby } from "../world/hosts";
import { focusInWorld } from "../world/bus";
import { clientKind } from "../lib/hivelink";
import { queenTitle, useQueenName } from "../lib/queenName";
import { askToCompose } from "../lib/compose";
import { useDeskWorldOn } from "../lib/deskWorld";
import { useFeatures } from "../lib/features";
import { useDashboardCards, type DashboardCardId } from "../lib/dashboardCards";
import { DayColumn, NeedsYou, RecentConversations, RunningNow, TodayAutomations, TodayCards, isTodayEmpty, useTodayNoted } from "./TodayParts";
import "./agentsboard.css";

// ── Run figures ────────────────────────────────────────────────────────────────

/** A run as CLIRuns sends it: more than the tiles' CodingRun declares. */
type Run = CodingRun & { ended?: string; cwd?: string; queen?: boolean; costUsd?: number };
/** A conversation somebody started in a terminal (CodingSessions). */
type Term = { machine?: string; cli: string; session?: string; run?: string; source: string; project?: string; title?: string; state: string; at: string; replyable: boolean };

interface Figures {
  n30: number; done: number; failed: number; cancelled: number;
  /** done over finished, or null with nothing finished. */
  rate: number | null;
  /** The mean finished run, in seconds. */
  avg: number | null;
  /** Runs a day, the last fourteen days, today last. */
  days: number[];
  last: Run | null;
  running: Run[];
}

const DAY = 864e5;
const keyOf = (r: Run) => (r.agent.includes(".") || !r.remote ? r.agent : `${r.agent}.${r.remote}`);
const ms = (v?: string) => (v ? new Date(v).getTime() : NaN);
const startOfDay = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };

function figuresOf(runs: Run[], now: number): Figures {
  const since = now - 30 * DAY;
  const today = startOfDay(now);
  const f: Figures = { n30: 0, done: 0, failed: 0, cancelled: 0, rate: null, avg: null, days: new Array(14).fill(0), last: null, running: [] };
  let durs = 0, nd = 0;
  for (const r of runs) {
    const at = ms(r.started);
    if (!f.last || at > ms(f.last.started)) f.last = r;
    if (r.state === "running") f.running.push(r);
    if (!(at >= since)) continue;
    f.n30++;
    if (r.state === "done") f.done++;
    else if (r.state === "failed") f.failed++;
    else if (r.state === "cancelled") f.cancelled++;
    const end = ms(r.ended);
    if (r.state !== "running" && end > at) { durs += (end - at) / 1000; nd++; }
    const back = Math.floor((today - startOfDay(at)) / DAY);
    if (back >= 0 && back < 14) f.days[13 - back]++;
  }
  const fin = f.done + f.failed + f.cancelled;
  f.rate = fin ? f.done / fin : null;
  f.avg = nd ? durs / nd : null;
  return f;
}

/** 43s, 6m 28s, 80m, 3h 5m. */
function fmtDur(s: number | null): string {
  if (s === null) return "—";
  if (s < 60) return `${Math.round(s)}s`;
  if (s < 600) return `${Math.floor(s / 60)}m ${Math.round(s % 60)}s`;
  const m = Math.round(s / 60);
  return m < 100 ? `${m}m` : `${Math.floor(m / 60)}h ${m % 60}m`;
}
const fmtPct = (r: number | null) => (r === null ? "—" : `${(r * 100).toFixed(1)}%`);
/** 97.5M as a figure and its unit. */
function bigK(n: number): [string, string] {
  if (n >= 1e9) return [(n / 1e9).toFixed(1), "B"];
  if (n >= 1e6) return [(n / 1e6).toFixed(1), "M"];
  if (n >= 1e3) return [(n / 1e3).toFixed(1), "k"];
  return [String(Math.round(n)), ""];
}
const hm = (t: number) => new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
const md = (t: number) => { const d = new Date(t); return `${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const base = (p?: string) => (p ?? "").split("/").filter(Boolean).pop() ?? "";

// ── Who works ──────────────────────────────────────────────────────────────

type Kind = "queen" | "cli" | "agent" | "worker";
type Status = "working" | "idle" | "live" | "offline" | "low";
interface Card {
  key: string;
  kind: Kind;
  name: string;
  where: string;
  status: Status;
  fig: Figures | null;
  host?: Host;
  agent?: HostAgent;
  terms: number;
}

const AVATAR: Record<string, string> = { claude: "cl", codex: "cx", grok: "gk", hermes: "he", opencode: "oc", openclaw: "ow", pi: "π", gemini: "ge", copilot: "co", kimi: "ki", goose: "go", agy: "ag", qwen: "qw", cursor: "cu" };
const avatar = (name: string) => AVATAR[name.split(".")[0].toLowerCase()] ?? name.replace(/^superleo-/, "").slice(0, 2).toLowerCase();
const isBusy = (s?: string) => s === "working" || s === "waiting" || s === "running";
const isGone = (s?: string) => s === "lost" || s === "down" || s === "failed" || s === "standby-unready";

function useTerminals(): Term[] {
  const [terms, setTerms] = useState<Term[]>([]);
  useEffect(() => {
    let alive = true;
    let timer = 0;
    const load = () => CodingSessions()
      .then((l) => { if (alive) setTerms(((l ?? []) as unknown as Term[]).filter((x) => x.source === "terminal")); })
      .catch(() => {});
    // Read again when a terminal's state moves; no clock of its own.
    const soon = () => { if (!timer) timer = window.setTimeout(() => { timer = 0; load(); }, 600); };
    load();
    const offs = ["cc:activity", "cli:activity", "cli:run"].map((n) => EventsOn(n, soon));
    return () => { alive = false; window.clearTimeout(timer); offs.forEach((o) => typeof o === "function" && o()); };
  }, []);
  return terms;
}

/** The queen first, then the coding CLIs, the workers and the agents
 *  served from elsewhere: every host's agents, and every CLI a run names. */
function useCards(hive: ReturnType<typeof useHive>, hosts: Host[] | null, runs: Run[], terms: Term[], now: number, queenBusy: boolean): Card[] {
  const { t } = useI18n();
  const queen = useQueenName();
  const day = Math.floor(now / 60000);
  return useMemo(() => {
    const byKey = new Map<string, Run[]>();
    for (const r of runs) { const k = keyOf(r); byKey.set(k, [...(byKey.get(k) ?? []), r]); }
    const list = (hosts ?? []).filter((h) => h.kind !== "ha");
    const coreHost = list.find((h) => h.agents.some(isCore));
    const placeOf = (h?: Host) => (!h ? t("this Mac") : h === coreHost && h.kind === "mac" ? t("this Mac") : h.name);
    const termsOf = (key: string) => {
      const [cli, machine] = key.split(".");
      return terms.filter((x) => x.cli === cli && (machine ? x.machine === machine : !x.machine || x.machine === coreHost?.name)).length;
    };
    const cliStatus = (fig: Figures | null, state?: string, hostGone?: boolean): Status => {
      if (isBusy(state) || (fig?.running.length ?? 0) > 0) return "working";
      if (hostGone || isGone(state)) return "offline";
      if (fig && fig.rate !== null && fig.rate < 0.5 && fig.done + fig.failed + fig.cancelled >= 3) return "low";
      return "idle";
    };

    const engine = hive.engine || "";
    const cards: Card[] = [];
    const seen = new Set<string>();

    // The queen: the engine that answers for her, with its runs.
    const qRuns = engine ? byKey.get(engine) ?? [] : runs.filter((r) => r.queen);
    const qFig = qRuns.length ? figuresOf(qRuns, now) : null;
    const [qCli, qMachine] = engine.split(".");
    cards.push({
      key: "queen", kind: "queen", name: engine ? qCli : queenTitle(queen),
      where: `${queenTitle(queen)} · ${qMachine || placeOf(coreHost)}`,
      status: queenBusy || (qFig?.running.length ?? 0) > 0 ? "working" : "idle",
      fig: qFig, host: coreHost, terms: 0,
    });
    if (engine) seen.add(engine);

    const workers: Card[] = [];
    const remote: Card[] = [];
    for (const h of list) {
      for (const a of h.agents) {
        if (isStandby(a)) continue;
        const state = a.activity || a.state;
        if (a.kind === "cli") {
          const key = h === coreHost || !a.via ? cliName(a) : `${cliName(a)}.${a.via}`;
          if (seen.has(key)) continue;
          seen.add(key);
          const rs = byKey.get(key) ?? [];
          const fig = rs.length ? figuresOf(rs, now) : null;
          const n = termsOf(key);
          workers.push({
            key, kind: "cli", name: key, host: h, agent: a, fig, terms: n,
            where: [t("CLI"), placeOf(h), n ? t(n === 1 ? "1 terminal" : "{n} terminals", { n }) : ""].filter(Boolean).join(" · "),
            status: cliStatus(fig, state, h.state === "lost"),
          });
        } else if (a.kind === "agent") {
          const key = `agent:${a.name}@${a.via || h.name}`;
          if (seen.has(key) || seen.has(`agent:${a.name}`)) continue;
          seen.add(key); seen.add(`agent:${a.name}`);
          remote.push({
            key, kind: "agent", name: a.name, host: h, agent: a, fig: null, terms: 0,
            where: `${t("Agent")} · ${h.name}`,
            status: isBusy(a.activity) ? "working" : h.state === "lost" || isGone(a.state) || a.state === "configured" ? "offline" : "live",
          });
        } else if (a.kind === "superleo" && a.role === "worker") {
          const key = `worker:${a.name}`;
          if (seen.has(key)) continue;
          seen.add(key);
          const parent = h.parent ? list.find((x) => x.id === h.parent) : undefined;
          const busy = hive.tasks.some((x) => x.worker === a.name && x.state === "running");
          workers.push({
            key, kind: "worker", name: a.name.replace(/^superleo-/, ""), host: parent ?? h, agent: a, fig: null, terms: 0,
            where: `${t("Worker")} · ${(parent ?? h).name}`,
            status: busy ? "working" : isGone(a.state) || h.state === "lost" ? "offline" : "idle",
          });
        }
      }
    }
    // An older core without hosts: the hive's members are its workers.
    if (hosts === null) {
      for (const m of hive.members) {
        const busy = hive.tasks.some((x) => x.worker === m.name && x.state === "running");
        workers.push({ key: `worker:${m.name}`, kind: "worker", name: m.name.replace(/^superleo-/, ""), where: t("Worker"), fig: null, terms: 0, status: busy ? "working" : m.state === "lost" ? "offline" : "idle" });
      }
    }
    // Any CLI the runs name that no host listed.
    for (const [key, rs] of byKey) {
      if (seen.has(key)) continue;
      seen.add(key);
      const fig = figuresOf(rs, now);
      const n = termsOf(key);
      const [, machine] = key.split(".");
      workers.push({
        key, kind: "cli", name: key, fig, terms: n,
        where: [t("CLI"), machine || placeOf(coreHost), n ? t(n === 1 ? "1 terminal" : "{n} terminals", { n }) : ""].filter(Boolean).join(" · "),
        status: cliStatus(fig),
      });
    }
    // Most runs first among the CLIs; the workers after them by name.
    workers.sort((a, b) => (b.fig?.n30 ?? -1) - (a.fig?.n30 ?? -1) || a.name.localeCompare(b.name));
    return [...cards, ...workers, ...remote];
    // `day` re-reads the windows once a minute; `now` ticks every second.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hive.engine, hive.members, hive.tasks, hosts, runs, terms, queen, queenBusy, day, t]);
}

// ── The board ──────────────────────────────────────────────────────────────

interface Inv { skills: number; mcp: number; mcpTools: number }
export interface BoardStats {
  usage?: { totalTokens: number; modelTurns: number; today: number };
  graph: { nodes?: number; edges?: number } | null;
  inv: Inv;
  memoryMode?: string;
  engineLabel?: string;
}

type Tab = "all" | "working" | "idle" | "remote";

export default function AgentsBoard({ hive, now, attention, onOpenConversation, pulse, hosts, services = [], runs: rawRuns, stats, chips, engine }: {
  hive: ReturnType<typeof useHive>;
  now: number;
  attention: AttentionItem[];
  onOpenConversation: (session: string) => void;
  pulse: ReturnType<typeof usePulse>;
  hosts: ReturnType<typeof useHosts>["hosts"];
  services?: HAService[];
  runs: ReturnType<typeof useCodingRuns>;
  stats: BoardStats;
  /** The header's facts about the engine: model, memory, graph. */
  chips?: ReactNode;
  /** The reactor, below the work: the same page, the engine's side. */
  engine?: ReactNode;
}) {
  const { t, language } = useI18n();
  const bt = useBoardT();
  const navigate = useNavigate();
  const world = useDeskWorldOn();
  const queen = useQueenName();
  const plan = useEngineUsage();
  const terms = useTerminals();
  const noted = useTodayNoted(now);
  const features = useFeatures();
  const board = useDashboardCards();
  const [pickerOpen, setPickerOpen] = useState(false);
  const pickerRef = useRef<HTMLDivElement>(null);
  const runs = rawRuns as Run[];
  const [tab, setTab] = useState<Tab>("all");

  useEffect(() => {
    if (!pickerOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setPickerOpen(false); };
    const onDown = (e: MouseEvent) => { if (!pickerRef.current?.contains(e.target as Node)) setPickerOpen(false); };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onDown, true);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("mousedown", onDown, true); };
  }, [pickerOpen]);

  const cardOptions: { id: DashboardCardId; label: string }[] = [
    { id: "today", label: t("Today") },
    { id: "needs", label: bt("Needs you") },
    { id: "running", label: t("Running") },
    { id: "automations", label: t("Automations") },
    { id: "agents", label: t("Agents") },
    { id: "conversations", label: t("Recent conversations") },
    { id: "engine", label: t("Engine") },
    ...(features?.wellbeing ? [{ id: "wellbeing" as const, label: t("Wellbeing") }] : []),
    ...(features?.finance ? [{ id: "finance" as const, label: t("Investments") }] : []),
  ];

  const cards = useCards(hive, hosts, runs, terms, now, pulse.live);
  const all = useMemo(() => figuresOf(runs, now), [runs, Math.floor(now / 60000)]); // eslint-disable-line react-hooks/exhaustive-deps

  // The week so far against the whole week before, Monday first.
  const weeks = useMemo(() => {
    const d = new Date(startOfDay(now));
    const monday = d.getTime() - ((d.getDay() + 6) % 7) * DAY;
    let w = 0, pw = 0;
    for (const r of runs) {
      const at = ms(r.started);
      if (at >= monday) w++;
      else if (at >= monday - 7 * DAY) pw++;
    }
    return { w, pw };
  }, [runs, Math.floor(now / 60000)]); // eslint-disable-line react-hooks/exhaustive-deps

  const working = cards.filter((c) => c.status === "working").length;
  const remote = cards.filter((c) => c.kind === "agent").length;
  const online = cards.filter((c) => c.status !== "offline").length;
    const counts: Record<Tab, number> = { all: cards.length, working, idle: cards.filter((c) => c.status !== "working" && c.kind !== "agent").length, remote };
  const shown = cards.filter((c) => tab === "all" || (tab === "working" ? c.status === "working" : tab === "remote" ? c.kind === "agent" : c.status !== "working" && c.kind !== "agent"));

  const askQueen = () => {
    if (world) window.dispatchEvent(new CustomEvent("superleo:window", { detail: PATHS.home }));
    else navigate(PATHS.home);
    askToCompose();
  };
  const show = (kind: string, id: string) => {
    if (clientKind() === "desktop") window.dispatchEvent(new CustomEvent("superleo:world-focus", { detail: { kind, id } }));
    else focusInWorld(kind, id);
  };
  const openRun = (id?: string) => navigate(id ? `${PATHS.coding}?run=${encodeURIComponent(id)}` : PATHS.coding);

  const fin = all.done + all.failed + all.cancelled;
  const change = weeks.pw > 0 ? Math.round(((weeks.w - weeks.pw) / weeks.pw) * 100) : null;
  const win = plan.mode === "subscription" && plan.cli ? (plan.windows ?? [])[0] : undefined;
  const [tokN, tokU] = bigK(stats.usage?.totalTokens ?? 0);
    const date = new Date(now).toLocaleDateString(language === "en" ? "en-GB" : language, { weekday: "short", day: "numeric", month: "short" });

  const waiting = terms.filter((x) => x.state === "waiting");
  const needs = attention.filter((i) => i.level === "needs");
  const showToday = board.has("today");
  const todayEmpty = showToday && isTodayEmpty(now, noted);
  const needsCount = needs.length + waiting.length;
  const showHighlightsTop = board.has("needs") || board.has("running") || board.has("wellbeing") || board.has("finance") || (showToday && todayEmpty);
  const showHighlightsDetail = (showToday && !todayEmpty) || board.has("automations") || board.has("conversations");
  const showHighlights = showHighlightsTop || showHighlightsDetail;

  const machines = useMemo(() => (hosts ?? []).filter((h) => h.kind !== "ha" && !h.parent), [hosts]);
  const haClusters = useMemo(() => (hosts ?? []).filter((h) => h.kind === "ha"), [hosts]);
  const liveMachines = machines.filter((h) => h.state === "live").length;
  const haTotal = services.length || haClusters.length;
  const haLive = services.length
    ? services.filter((s) => s.state === "active").length
    : haClusters.filter((h) => h.state === "live").length;
  const [todayTokN, todayTokU] = bigK(stats.usage?.today ?? 0);
  const successPct = fin ? `${Math.round((all.done / fin) * 100)}%` : "—";
  const heapMB = Math.round((pulse.heap ?? 0) / 1048576);

  return (
    <div className="ab" data-testid="dashboard" data-view="day">
      <header className="ab-head">
        <h1>{t("Dashboard")}</h1>
        <span className="ab-when">{date} · {hm(now)}</span>
        {working > 0 && <span className="ab-pill live">{t("{n} working", { n: working })}</span>}
        {chips}
        <span className="ab-sp" />
        <div className="ab-cards-wrap" ref={pickerRef}>
          <button type="button" className={`ab-btn${pickerOpen ? " on" : ""}`} aria-expanded={pickerOpen} onClick={() => setPickerOpen((v) => !v)} data-testid="dashboard-cards-btn">
            <LayoutGridIcon size={14} />{t("Cards")}
          </button>
          {pickerOpen && (
            <div className="ab-cards-pop" role="menu" data-testid="dashboard-cards-menu">
              {cardOptions.map((opt) => {
                const on = board.has(opt.id);
                return (
                  <button key={opt.id} type="button" role="menuitemcheckbox" aria-checked={on} className={on ? "on" : ""} onClick={() => board.toggle(opt.id)}>
                    <span className="ab-chk">{on && <CheckIcon size={11} strokeWidth={2.8} />}</span>
                    <span>{opt.label}</span>
                  </button>
                );
              })}
              <div className="ab-cards-ft">
                <button type="button" onClick={() => { board.reset(); setPickerOpen(false); }}>
                  <RotateCcwIcon size={12} />{t("Reset")}
                </button>
              </div>
            </div>
          )}
        </div>
        <button type="button" className="ab-btn" onClick={askQueen}><HexagonIcon size={14} />{queen.name !== "queen" ? t("Ask {name}", { name: queenTitle(queen) }) : t("Ask the queen")}</button>
        <button type="button" className="ab-btn ink" onClick={() => navigate(PATHS.coding)}><PlusIcon size={15} />{bt("New run")}</button>
      </header>

      {/* ── 1. Superleo Stats ── */}
      <section className="ab-sec" aria-label="Superleo">
        <div className="ab-sec-h">
          <h2>Superleo</h2>
          <span className={`ab-pill${pulse.live ? " live" : ""}`}>{pulse.live ? t("Burning") : t("Idle")}</span>
          {win && <span className="ab-pill">{t(`${plan.cli} plan`)} {Math.round(win.percent)}%</span>}
          <span className="ab-sp" />
          <span className="ab-sec-meta">CPU {pulse.cpu.toFixed(0)}% · {heapMB} MB · {pulse.goroutines} gr</span>
        </div>
        <div className="ab-kpi-grid">
          <div className="ab-st">
            <div className="ab-st-k"><span className="ab-ico"><Activity size={14} /></span>{t("Tokens")}<span className="ab-chip mute">{t("today")} {todayTokN}{todayTokU}</span></div>
            <div className="ab-st-v">{tokN}<small>{tokU}</small></div>
            <div className="ab-st-sub">{fmtK(stats.usage?.modelTurns ?? 0)} {t("turns")} · {pulse.calls} {t("tool calls")}</div>
          </div>
          <div className="ab-st ab-st-btn" role="button" tabIndex={0} onClick={() => navigate(PATHS.coding)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); navigate(PATHS.coding); } }}>
            <div className="ab-st-k"><span className="ab-ico"><TerminalIcon size={14} /></span>{t("Runs · 30d")}{change !== null && <span className={`ab-chip ${change >= 0 ? "up" : "dn"}`}>{change >= 0 ? "↗" : "↘"}{Math.abs(change)}%</span>}</div>
            <div className="ab-st-v">{all.n30}<small> · {successPct}</small></div>
            <div className="ab-st-sub">{t("Avg run")} {fmtDur(all.avg)} · {all.done} {t("done")}{all.failed ? ` · ${all.failed} ${t("failed")}` : ""}</div>
          </div>
          <div className="ab-st ab-st-btn" role="button" tabIndex={0} onClick={() => navigate(PATHS.knowledge)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); navigate(PATHS.knowledge); } }}>
            <div className="ab-st-k"><span className="ab-ico"><Brain size={14} /></span>{t("Memory")}<span className="ab-chip mute">{stats.memoryMode || t("local brain")}</span></div>
            <div className="ab-st-v">{stats.graph?.nodes !== undefined ? stats.graph.nodes.toLocaleString() : "—"}<small> {t("nodes")}</small></div>
            <div className="ab-st-sub">{stats.graph?.edges !== undefined ? `${stats.graph.edges.toLocaleString()} ${t("edges")}` : "—"}{stats.engineLabel ? ` · ${stats.engineLabel}` : ""}</div>
          </div>
          <div className="ab-st ab-st-btn" role="button" tabIndex={0} onClick={() => navigate(PATHS.mcp)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); navigate(PATHS.mcp); } }}>
            <div className="ab-st-k"><span className="ab-ico"><Wrench size={14} /></span>MCP &amp; {t("Skills")}<span className="ab-chip mute">{stats.inv.skills} {t("skills")}</span></div>
            <div className="ab-st-v">{stats.inv.mcpTools}<small> {t("tools")}</small></div>
            <div className="ab-st-sub">{stats.inv.mcp} MCP {t("servers")} · {pulse.mcp} {t("mcp calls")}</div>
          </div>
        </div>
      </section>

      {/* ── 2. User Highlights ── */}
      {showHighlights && (
        <section className="ab-sec" aria-label={t("Highlights")}>
          <div className="ab-sec-h">
            <h2>{t("Highlights")}</h2>
            {needsCount > 0 && <span className="ab-pill live">{needsCount} {bt("Needs you").toLowerCase()}</span>}
          </div>
          {showHighlightsTop && (
            <div className="ab-hl-top">
              {board.has("needs") && <NeedsYou now={now} needs={needs} waiting={waiting} onUnpin={() => board.unpin("needs")} />}
              {board.has("running") && <RunningNow now={now} tasks={hive.tasks} runs={runs} terms={terms} onUnpin={() => board.unpin("running")} />}
              <TodayCards
                bare
                showWellbeing={board.has("wellbeing")}
                showFinance={board.has("finance")}
                onUnpinWellbeing={() => board.unpin("wellbeing")}
                onUnpinFinance={() => board.unpin("finance")}
              />
              {showToday && todayEmpty && <DayColumn now={now} noted={noted} onUnpin={() => board.unpin("today")} />}
            </div>
          )}
          {showHighlightsDetail && (
            <div className="ab-hl-detail">
              {showToday && !todayEmpty && <DayColumn now={now} noted={noted} onUnpin={() => board.unpin("today")} />}
              {board.has("automations") && <TodayAutomations now={now} onUnpin={() => board.unpin("automations")} />}
              {board.has("conversations") && <RecentConversations onOpenConversation={onOpenConversation} onUnpin={() => board.unpin("conversations")} />}
            </div>
          )}
        </section>
      )}

      {/* ── 3. Cluster Status ── */}
      <section className="ab-sec ab-cluster" aria-label={t("Cluster")}>
        <div className="ab-sec-h">
          <h2>{t("Cluster")}</h2>
          {board.has("agents") && (
            <div className="ab-tabs" role="tablist">
              {(["all", "working", "idle", "remote"] as Tab[]).map((k) => (
                <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>
                  {t(k === "all" ? "All" : k === "working" ? "Working" : k === "idle" ? "Idle" : "Remote")}<em>{counts[k]}</em>
                </button>
              ))}
            </div>
          )}
          <div className="ab-figs" aria-label={t("Cluster")}>
            {machines.length > 0 && <span><em>{t("Machines")}</em>{liveMachines}/{machines.length}</span>}
            <span><em>{t("Agents")}</em>{online}/{cards.length}</span>
            {haTotal > 0 && <span><em>HA</em>{haLive}/{haTotal}</span>}
          </div>
          {board.has("agents") && <button type="button" className="ab-unpin" onClick={() => board.unpin("agents")} title={t("Unpin")} aria-label={t("Unpin")}><PinOffIcon size={13} /></button>}
        </div>

        {machines.length > 0 && (
          <div className="ab-nodes">
            {machines.map((h) => {
              const visibleAgents = h.agents.filter((a) => !isStandby(a));
              const core = h.agents.some(isCore);
              const title = core && h.kind === "mac" ? t("this Mac") : h.name;
              const meta = [h.os && h.arch ? `${h.os}/${h.arch}` : h.os || "", h.addresses?.[0] || ""].filter(Boolean).join(" · ");
              return (
                <button key={h.id} type="button" className={`ab-node${h.state !== "live" ? " off" : ""}`} onClick={() => show("host", h.id)}>
                  <div className="ab-node-h">
                    <span className={`ab-node-dot ${h.state === "live" ? "live" : "off"}`} />
                    <ServerIcon size={13} className="ab-node-ico" />
                    <span className="ab-node-nm">{title}</span>
                    {h.kind && <span className="ab-tag">{h.kind}</span>}
                  </div>
                  {meta && <div className="ab-node-meta">{meta}</div>}
                  {visibleAgents.length > 0 && (
                    <div className="ab-node-ags">
                      {visibleAgents.slice(0, 6).map((a) => {
                        const st = a.activity || a.state;
                        const busy = isBusy(st);
                        const gone = h.state === "lost" || isGone(st);
                        return (
                          <span key={`${a.kind}:${a.name}`} className={`ab-node-ag${busy ? " work" : gone ? " off" : ""}`}>
                            <i />{a.name.replace(/^superleo-/, "")}
                          </span>
                        );
                      })}
                      {visibleAgents.length > 6 && <span className="ab-node-ag more">+{visibleAgents.length - 6}</span>}
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {(services.length > 0 || haClusters.length > 0) && (
          <div className="ab-ha-strip">
            {services.length > 0
              ? services.map((s) => {
                const ready = s.standbys.filter((x) => x.ready).length;
                const cls = s.state === "active" ? "ok" : s.state === "degraded" ? "warn" : "bad";
                return (
                  <div key={s.name} className={`ab-ha-pill ${cls}`}>
                    <ShieldCheckIcon size={13} />
                    <b>{s.name}</b>
                    <span>{s.active || t("down")}</span>
                    {s.vip && <em>{s.vip}</em>}
                    {s.standbys.length > 0 && <em>{ready}/{s.standbys.length} standby</em>}
                  </div>
                );
              })
              : haClusters.map((h) => {
                const cls = h.state === "live" ? "ok" : h.state === "lost" ? "bad" : "warn";
                const agNames = h.agents.map((a) => a.name).join(", ");
                return (
                  <button key={h.id} type="button" className={`ab-ha-pill ${cls}`} onClick={() => show("host", h.id)}>
                    <ShieldCheckIcon size={13} />
                    <b>{h.name}</b>
                    <span>{h.on ? `on ${h.on}` : h.state}</span>
                    {agNames && <em>{agNames}</em>}
                  </button>
                );
              })}
          </div>
        )}

        {board.has("agents") && (
          <div className="ab-grid">
            {shown.map((c) => (
              <AgentCard key={c.key} c={c} now={now}
                onRuns={() => openRun((c.fig?.running[0] ?? c.fig?.last)?.id)}
                onTalk={() => (c.kind === "queen" ? askQueen() : c.kind === "worker" ? show("worker", c.agent?.name ?? c.name) : show("agent", `${c.agent?.name ?? c.name}.${c.agent?.via || c.host?.name || ""}`))} />
            ))}
          </div>
        )}
      </section>

      {board.has("engine") && engine && (
        <section className="ab-engine" aria-label={t("Engine")}>
          <div className="ab-sec-h">
            <h2>{t("Engine")}</h2>
            <span className="ab-sp" />
            <button type="button" className="ab-unpin" onClick={() => board.unpin("engine")} title={t("Unpin")} aria-label={t("Unpin")}><PinOffIcon size={13} /></button>
          </div>
          {engine}
        </section>
      )}
    </div>
  );
}

const STATUS: Record<Status, { cls: string; label: string }> = {
  working: { cls: "s-work", label: "Working" },
  idle: { cls: "s-idle", label: "Idle" },
  live: { cls: "s-live", label: "Live" },
  offline: { cls: "s-off", label: "Offline" },
  low: { cls: "s-warn", label: "Low success" },
};

function AgentCard({ c, now, onRuns, onTalk }: { c: Card; now: number; onRuns: () => void; onTalk: () => void }) {
  const { t } = useI18n();
  const f = c.fig;
  const st = STATUS[c.status];
  const peak = Math.max(1, ...(f?.days ?? [0]));
  const lastAt = f?.last ? ms(f.last.started) : NaN;
  const today = startOfDay(now);
  const running = f?.running[0];
  const foot = running
    ? `${base(running.cwd) || running.agent} · ${t("now")}`
    : f?.last ? `${t("last")} ${lastAt >= today ? `${hm(lastAt)} ${t("today")}` : md(lastAt)}`
      : c.kind === "agent" ? t("remote") : c.host?.name ?? "";
  const facts: [string, string, boolean?][] = f
    ? [[t("Runs · 30d"), String(f.n30)], [t("Success"), fmtPct(f.rate), f.rate !== null && f.rate < 0.5], [t("Avg run"), fmtDur(f.avg)]]
    : [[t("Machine"), c.host?.name ?? "—"], c.kind === "worker" ? [t("Engine"), "—"] : [t("Via"), c.agent?.via?.replace(/^superleo-/, "") || "—"], [t("State"), t(c.agent?.activity || c.agent?.state || "—")]];
  const runsLink = c.kind === "cli" || (c.kind === "queen" && f);
  return (
    <div className={`ab-ag${c.kind === "queen" ? " queen" : ""}`} data-agent={c.name}>
      <div className="ab-ag-t">
        <span className={`ab-av${c.kind === "queen" ? " q" : ""}`}>{c.kind === "queen" ? "Q" : avatar(c.name)}</span>
        <div className="ab-ag-id"><div className="ab-nm">{c.name}</div><div className="ab-wh">{c.where}</div></div>
        <span className={`ab-st-chip ${st.cls}`}>{c.status === "working" && <i />}{t(st.label)}</span>
      </div>
      <div className="ab-spark" aria-hidden>
        {(f?.days ?? new Array(14).fill(0)).map((n, i) => <b key={i} className={n ? "" : "z"} style={n ? { height: `${Math.max(8, (n / peak) * 100)}%` } : undefined} />)}
        <span>14d</span>
      </div>
      <div className="ab-fig">
        {facts.map(([l, n, bad]) => <div key={l}><div className="ab-fig-l">{l}</div><div className={`ab-fig-n${bad ? " bad" : ""}${n.length > 7 ? " small" : ""}`} title={n}>{n}</div></div>)}
      </div>
      <div className="ab-ft">
        <span>{foot}</span>
        {runsLink
          ? <button type="button" className="ab-link strong" onClick={onRuns}>{t(running ? "Open" : "Runs")}<ChevronRightIcon size={13} /></button>
          : <button type="button" className="ab-link strong" onClick={onTalk}>{t(c.kind === "worker" ? "Open" : "Talk")}<ChevronRightIcon size={13} /></button>}
      </div>
    </div>
  );
}


/** Strings this board says differently from the rest of the app. */
function useBoardT() {
  const { t } = useI18n();
  return (k: string) => { const v = t(`board·${k}`); return v.startsWith("board·") ? t(k) : v; };
}
