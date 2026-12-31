import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronDownIcon, GaugeIcon, HomeIcon, LocateFixedIcon, MinusIcon, MoonIcon, PlusIcon, RotateCcwIcon, RotateCwIcon, SunIcon } from "lucide-react";
import { Dashboards, DesktopStatus, FleetOverview as FetchFleetOverview, MCP, NotedToday, Skills } from "../../wailsjs/go/app/App";
import { translate } from "../lib/i18n";
import { EventsOn } from "../../wailsjs/runtime";
import { useBees, useCodingRuns, useHive, useHosts, useLinkedAgents, useWorkers } from "../canvas/data";
import { useAttentionState } from "../canvas/attention";
import { useEngineUsage, useHiveMeter } from "../components/HiveMeter";
import { useI18n } from "../lib/i18n";
import { useDaylight } from "../lib/useDaylight";
import type { ViewKey } from "../lib/types";
import { WorldEngine, type Picked } from "./engine";
import { cluster, lensOf, type WorldData } from "./cluster";
import { useFeatures } from "../lib/features";
import { focusInWorld, worldBus } from "./bus";
import Inspector from "./Inspector";
import Command from "./Command";
import StatsHud from "./StatsHud";
import { DecisionsCard, LiveWorkCard } from "./CommandBrief";
import { summarizeFleet, type FleetOverview } from "./fleetTelemetry";
import { agendaOf, touchesNoted, type AgendaEntry } from "./agenda";
import { dashboards as dashApi, type Dashboard } from "../lib/dashboards";
import { holoLines } from "./holoLines";
import { Response } from "@/components/ai-elements/response";
import { RefreshCwIcon, XIcon } from "lucide-react";
import "./world.css";
import { toggleFold } from "./fold";

const HOLO_KEY = "superleo-world-holo";

/** The app's slower lists, refreshed now and then and on the events that
 *  change them. */
function useSlow() {
  const [dashboards, setDashboards] = useState<WorldData["dashboards"]>([]);
  const [skills, setSkills] = useState<string[]>([]);
  const [mcp, setMcp] = useState<WorldData["mcp"]>([]);
  const [desktop, setDesktop] = useState<WorldData["desktop"]>(null);
  const [agenda, setAgenda] = useState<AgendaEntry[]>([]);
  const [agendaTick, setAgendaTick] = useState(0);
  // noted's day: a minute old at most, and read again after a noted call.
  useEffect(() => {
    let alive = true;
    const load = () => { NotedToday().then((r: unknown) => { if (alive) setAgenda(agendaOf(r)); }).catch(() => { if (alive) setAgenda([]); }); };
    load();
    const t = window.setInterval(load, 60000);
    return () => { alive = false; window.clearInterval(t); };
  }, [agendaTick]);
  useEffect(() => {
    let alive = true;
    const load = () => {
      Dashboards().then((l: any) => { if (alive) setDashboards(((l ?? []) as any[]).map((d) => ({ id: String(d.id), name: String(d.name ?? d.title ?? "Dashboard"), refreshed_at: d.refreshed_at, lines: holoLines(d.source), source: d.source }))); }).catch(() => {});
      Skills().then((l: any) => { if (alive) setSkills(((l ?? []) as any[]).map((s) => String(s.name))); }).catch(() => {});
      MCP().then((l: any) => { if (alive) setMcp(((l ?? []) as any[]).map((s) => ({ name: String(s.name), ok: !!s.running, tools: Number(s.tool_count ?? 0) }))); }).catch(() => {});
      loadDesktop();
    };
    // Desktop control comes up a while after it is switched on (a download,
    // then the permission), so it is asked again until it has settled.
    let again = 0;
    const loadDesktop = () => {
      window.clearTimeout(again);
      DesktopStatus().then((st) => {
        if (!alive) return;
        if (!st?.enabled) { setDesktop(null); return; }
        const granted = !st.accessibility || st.accessibility === "granted";
        const ok = st.ready && granted && !st.error;
        const note = st.error ? translate("Failed to start") : !st.ready ? translate("Installing…") : translate("Needs Accessibility permission");
        setDesktop((cur) => {
          const next = { ok, tools: st.tools ?? 0, note };
          return cur && cur.ok === next.ok && cur.tools === next.tools && cur.note === next.note ? cur : next;
        });
        if (!ok && !st.error) again = window.setTimeout(loadDesktop, 3000);
      }).catch(() => {});
    };
    load();
    const t = window.setInterval(load, 60000);
    const offs = ["dashboard:changed", "skills:changed", "mcp:changed", "settings:changed"].map((e) => EventsOn(e, load));
    return () => { alive = false; window.clearInterval(t); window.clearTimeout(again); offs.forEach((o) => typeof o === "function" && o()); };
  }, []);
  return { dashboards, skills, mcp, desktop, agenda, reloadAgenda: () => setAgendaTick((n) => n + 1) };
}

/** Whether a conversation turn is going, anywhere in the app. */
function useBusy() {
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let timer = 0;
    const on = () => { setBusy(true); window.clearTimeout(timer); timer = window.setTimeout(() => setBusy(false), 20000); };
    const off = () => { window.clearTimeout(timer); setBusy(false); };
    const a = EventsOn("chat:event", on);
    const b = ["chat:done", "chat:error", "chat:cancelled"].map((e) => EventsOn(e, off));
    return () => { window.clearTimeout(timer); [a, ...b].forEach((x) => typeof x === "function" && x()); };
  }, []);
  return busy;
}

/**
 * The cluster behind the whole desktop app: one scene, a lens per page.
 * What is selected gets a card tied to it by a line, with everything that can
 * be done to it; the bar along the bottom talks to the queen from anywhere.
 */
/** onFlipTheme: light or dark, from the world's own controls. In 3D the
 *  desk's toolbar is not drawn, so without it the switch had no way in. */
export default function World({ view, onFlipTheme }: { view: ViewKey; onFlipTheme?: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const line = useRef<SVGLineElement>(null);
  const engine = useRef<WorldEngine<WorldData> | null>(null);
  const navigate = useNavigate();
  const [picked, setPicked] = useState<Picked | null>(null);
  const [screenFocus, setScreenFocus] = useState(false);
  const [inset, setInsetState] = useState(0);
  const [dash, setDash] = useState("");
  const home = view === "home" || view === "chat";
  const { t } = useI18n();
  // The figures in the corners: on unless turned off, and remembered.
  const [holo, setHolo] = useState(() => { try { return localStorage.getItem(HOLO_KEY) !== "0"; } catch { return true; } });
  const flipHolo = () => setHolo((v) => { try { localStorage.setItem(HOLO_KEY, v ? "0" : "1"); } catch { /* this visit only */ } return !v; });
  // S, when nothing is being typed into.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "s" || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      if (e.isComposing || e.keyCode === 229) return;
      if ((e.target as HTMLElement)?.closest?.("input,textarea,select,[contenteditable=''],[contenteditable=true]")) return;
      e.preventDefault();
      flipHolo();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  const hive = useHive();
  const runs = useCodingRuns();
  const bees = useBees();
  const linked = useLinkedAgents();
  const topo = useHosts();
  const byHost = !!topo.hosts?.length;
  const { items: attention } = useAttentionState();
  const meter = useHiveMeter();
  const slow = useSlow();
  const busy = useBusy();
  // A noted tool call that just ended may have changed today.
  const notedBusy = meter.members.some((m) => m.live && touchesNoted(m.doing));
  const wasNoted = useRef(false);
  useEffect(() => {
    if (wasNoted.current && !notedBusy) slow.reloadAgenda();
    wasNoted.current = notedBusy;
  }, [notedBusy]);

  useEffect(() => {
    if (!host.current) return;
    // Idle, the world draws 30 frames a second, not the screen's 60 or 120:
    // every frame moves each label in the page, and at full rate that kept
    // the page busy enough that typing in the chat bar lagged.
    const e = new WorldEngine<WorldData>(host.current, { idleFps: 30 });
    e.add(cluster);
    e.pickHandler((p) => {
      if (p?.kind === "mcphub") toggleFold("mcp");
      setPicked(p);
      worldBus.publish(p ? { kind: p.kind, id: p.id } : null);
    });
    e.screenFocusHandler((on) => setScreenFocus(on));
    const l = lensOf(view);
    e.look(l.x, l.z, l.zoom, "cluster", true);
    engine.current = e;
    if (import.meta.env.DEV) (window as unknown as { __world: unknown }).__world = e;
    worldBus.setFocus((kind, id) => e.focusOn(kind, id));
    return () => { worldBus.setFocus(null); e.dispose(); engine.current = null; };
  }, []);

  // Coding switched off, the coding agents are not in the world: no robot,
  // no run, no terminal session on a machine's screen.
  const coding = useFeatures()?.coding !== false;
  const [fleetOverview, setFleetOverview] = useState<FleetOverview | null>(null);
  useEffect(() => {
    if (!coding) { setFleetOverview(null); return; }
    let alive = true;
    const load = () => {
      FetchFleetOverview()
        .then((res) => { if (alive) setFleetOverview((res as unknown as FleetOverview) ?? null); })
        .catch(() => {});
    };
    load();
    let debounce = 0;
    const soon = () => {
      window.clearTimeout(debounce);
      debounce = window.setTimeout(load, 350);
    };
    const timer = window.setInterval(load, 3000);
    const offs = ["cli:run", "cc:activity", "cli:activity", "fleet:updated", "tool:approval", "tool:approval:resolved", "hive:task", "agent:update"].map((ev) => EventsOn(ev, soon));
    return () => {
      alive = false;
      window.clearInterval(timer);
      window.clearTimeout(debounce);
      offs.forEach((off) => typeof off === "function" && off());
    };
  }, [coding]);
  const data: WorldData = useMemo(() => ({
    hive, bees, attention, agenda: slow.agenda,
    dashboards: slow.dashboards, skills: slow.skills, mcp: slow.mcp, desktop: slow.desktop,
    knowledge: 0, meter: { total: meter.total, members: meter.members }, busy,
    services: topo.services,
    runs: coding ? runs : [],
    linked: coding ? linked : linked.map((a) => ({ ...a, clis: [], activity: null, cliActivity: undefined })),
    hosts: coding || !topo.hosts ? topo.hosts : topo.hosts.map((h) => ({ ...h, agents: h.agents.filter((a) => a.kind !== "cli") })),
    fleet: coding ? fleetOverview : null,
  }), [hive, runs, bees, linked, topo, attention, slow, meter, busy, coding, fleetOverview]);
  useEffect(() => { engine.current?.update(data); }, [data]);
  const day = useDaylight();
  useEffect(() => { engine.current?.setNight(!day); }, [day]);

  // A new page: a new lens, and nothing selected.
  useEffect(() => {
    const l = lensOf(view, byHost);
    engine.current?.look(l.x, l.z, l.zoom, "cluster");
    engine.current?.select(null);
    setPicked(null);
    worldBus.publish(null);
  }, [view]);
  // The hosts arrive after the first look: stand back for them, once.
  useEffect(() => {
    if (!byHost) return;
    const l = lensOf(view, true);
    engine.current?.look(l.x, l.z, l.zoom, "cluster");
  }, [byHost]);

  // The card follows what it describes; the engine moves it every frame.
  useEffect(() => { engine.current?.setCallout(picked ? card.current : null, picked ? line.current : null); }, [picked]);

  // Keep what is looked at centred in the part of the window left open.
  useEffect(() => {
    const measure = () => {
      const root = host.current?.getBoundingClientRect();
      const cover = document.querySelector(home ? ".dk-live" : ".dk-page") as HTMLElement | null;
      if (!root || !cover || cover.offsetParent === null) { engine.current?.setInset(0); setInsetState(0); return; }
      const r = cover.getBoundingClientRect();
      const inset = home ? r.left - root.left - (root.right - r.right) : r.right - root.left;
      engine.current?.setInset(Math.max(0, inset));
      setInsetState(home ? 0 : Math.max(0, r.right - root.left));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(document.body);
    const t = window.setTimeout(measure, 300);
    return () => { ro.disconnect(); window.clearTimeout(t); };
  }, [view]);

  const close = () => { setPicked(null); engine.current?.select(null); worldBus.publish(null); };
  const [inspectorFull, setInspectorFull] = useState(false);
  useEffect(() => { setInspectorFull(false); }, [picked?.kind, picked?.id]);
  const hudOn = holo && !screenFocus;
  return (
    <div className={`wl-root${screenFocus ? " screen-focus" : ""}`}>
      <div ref={host} className="wl-host" />
      {/* The leader to the open card; none when no card is open. */}
      <svg className="wl-lead" style={{ display: picked ? "" : "none" }}><line ref={line} /></svg>
      {screenFocus && (
        <button
          type="button"
          className="wl-holo wl-screen-exit"
          data-testid="screen-focus-exit"
          onClick={() => engine.current?.exitScreenFocus(true)}
        >
          <XIcon size={13} />
          <span>{t("Exit screen view")}</span>
          <kbd>Esc</kbd>
        </button>
      )}
      <div className="wl-cam">
        <button title={t("Zoom in")} onClick={() => engine.current?.zoomBy(1.3)}><PlusIcon size={16} /></button>
        <button title={t("Zoom out")} onClick={() => engine.current?.zoomBy(1 / 1.3)}><MinusIcon size={16} /></button>
        <button title={t("Turn left")} onClick={() => engine.current?.rotateBy(-Math.PI / 8)}><RotateCcwIcon size={15} /></button>
        <button title={t("Turn right")} onClick={() => engine.current?.rotateBy(Math.PI / 8)}><RotateCwIcon size={15} /></button>
        <button title={t("Back to this view")} onClick={() => { engine.current?.exitScreenFocus(false); engine.current?.home(); }}><HomeIcon size={15} /></button>
        <span className="wl-cam-sep" />
        <button title={t("Reset to the default view")} onClick={() => {
          // The whole cluster, from the usual corner, nothing selected.
          const l = lensOf("home", byHost);
          engine.current?.exitScreenFocus(false);
          engine.current?.select(null);
          setPicked(null);
          worldBus.publish(null);
          engine.current?.look(l.x, l.z, l.zoom, "cluster");
        }}><LocateFixedIcon size={15} /></button>
        <span className="wl-cam-sep" />
        <button className={holo ? "on" : ""} aria-pressed={holo} aria-label={t("Stats")} title={`${t("Stats")} (S)`} onClick={flipHolo}><GaugeIcon size={15} /></button>
        {onFlipTheme && (
          <button aria-pressed={!day} aria-label={day ? t("Dark") : t("Light")} title={day ? t("Dark") : t("Light")} onClick={onFlipTheme}>
            {day ? <MoonIcon size={15} /> : <SunIcon size={15} />}
          </button>
        )}
      </div>
      <div className="wl-corner">
        <Hud view={view} data={data} on={hudOn} />
        <DecisionsCard
          data={data}
          on={hudOn}
          onNavigate={(to) => window.dispatchEvent(new CustomEvent("superleo:window", { detail: to }))}
        />
      </div>
      <LiveWorkCard
        data={data}
        on={hudOn}
        onNavigate={(to) => window.dispatchEvent(new CustomEvent("superleo:window", { detail: to }))}
      />
      <StatsHud data={data} on={hudOn} />
      <div ref={card} className={`wl-callout${inspectorFull ? " wl-callout-full" : ""}`} style={{ display: picked ? "" : "none" }}>
        {picked && <Inspector key={picked.kind + ":" + picked.id} picked={picked} data={data} onClose={close} full={inspectorFull} setFull={setInspectorFull} openDash={setDash} open={(to, full) => { if (full) window.dispatchEvent(new CustomEvent("superleo:window", { detail: to })); else navigate(to); }} />}
      </div>
      {dash && <DashScreen id={dash} onClose={() => setDash("")} />}
      <Command view={view} onConversation={() => window.dispatchEvent(new CustomEvent("superleo:window", { detail: "/" }))} onTyping={(kind, id) => engine.current?.hint(kind, id)} hosts={topo.hosts} />
    </div>
  );
}

/** The hive's status, as one pane of light in the top-left corner: what the
 *  cluster spends and how many of its workers answer on the top line, and
 *  opened, its work, how fast tokens have gone lately, and each member's
 *  share. It comes and goes with the other corners (the stats switch). */
function Hud({ data, on }: { view: ViewKey; data: WorldData; on: boolean }) {
  const { t } = useI18n();
  // Folded to its top line unless opened; it remembers.
  const [open, setOpen] = useState(() => { try { return localStorage.getItem("superleo-world-stats") === "1"; } catch { return false; } });
  const toggle = () => setOpen((v) => { try { localStorage.setItem("superleo-world-stats", v ? "0" : "1"); } catch { /* fine */ } return !v; });
  // Tokens spent between updates, for the line.
  const hist = useRef<number[]>([]);
  const last = useRef(-1);
  const tt = data.meter.total;
  const fl = summarizeFleet(data);
  // On a subscription the CLI spends the tokens, not this app: show the plan.
  const usage = useEngineUsage();
  const plan = usage.mode === "subscription" && !!usage.cli;
  const win = usage.windows ?? [];
  const resets = (w?: { resetsAt?: number }) => w?.resetsAt ? new Date(w.resetsAt * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
  useEffect(() => {
    if (last.current > 0) { hist.current.push(Math.max(0, fl.totalTokens - last.current)); if (hist.current.length > 90) hist.current.shift(); }
    last.current = fl.totalTokens;
  }, [fl.totalTokens]);
  const fmt = (n: number) => (n >= 1e6 ? (n / 1e6).toFixed(2) + "M" : n >= 1e3 ? (n / 1e3).toFixed(1) + "k" : String(Math.round(n)));
  const workers = useWorkers();
  const live = workers.up;
  const pts = hist.current;
  const max = Math.max(1, ...pts);
  const W = 260, H = 40;
  const line = pts.map((v, i) => `${(i / Math.max(1, pts.length - 1)) * W},${H - 2 - (v / max) * (H - 6)}`).join(" ");
  const topTokens = Math.max(1, ...fl.agentRows.map((m) => m.tokens));
  return (
    <div className={`wl-holo tl wl-hive${open ? " open" : ""}${on ? "" : " off"}`} aria-hidden={!on}>
      <button className="wh-hive-top" onClick={toggle} aria-expanded={open} title={t(open ? "Fold" : "Show the figures")}>
        {plan ? (
          <div className="wh-fig big main">
            <b><i className={fl.anyWorking || tt.tokPerSec > 0.5 ? "wh-dot on" : "wh-dot"} />{win[0] ? `${Math.round(win[0].percent)}%` : usage.cli === "claude" && !usage.remote ? fmt(usage.tokens ?? 0) : fmt(fl.totalTokens)}</b>
            <span>{t(`${usage.cli} plan`)}{win[0] ? ` · ${t(win[0].label)}` : usage.cli === "claude" && !usage.remote ? ` · ${t("tokens today")}` : ""}</span>
          </div>
        ) : (
          <div className="wh-fig big main">
            <b><i className={fl.anyWorking || tt.tokPerSec > 0.5 ? "wh-dot on" : "wh-dot"} />{fmt(fl.totalTokens)}</b>
            <span>{t("fleet tokens")}</span>
          </div>
        )}
        <ChevronDownIcon size={14} className="wh-hive-chev" />
      </button>
      <div className="wh-row">
        {plan && win[1]
          ? <div className="wh-fig"><b>{Math.round(win[1].percent)}%</b><span>{t(win[1].label)}</span></div>
          : plan ? null : <div className="wh-fig"><b>{tt.tokPerSec > 0.5 ? Math.round(tt.tokPerSec) : fl.activeTasks}</b><span>{tt.tokPerSec > 0.5 ? "tok/s" : t("active tasks")}</span></div>}
        {plan && resets(win[0]) && <div className="wh-fig"><b>{resets(win[0])}</b><span>{t("resets")}</span></div>}
        {plan && fl.totalTokens > 0 && <div className="wh-fig"><b>{fmt(fl.totalTokens)}</b><span>{t("fleet tokens")}</span></div>}
        <div className={`wh-fig${live < workers.list.length ? " bad" : ""}`}><b>{live}/{workers.list.length}</b><span>{t("workers")}</span></div>
      </div>
      {open && (
        <>
          <div className="wh-grid">
            <div className="wh-fig"><b>{fmt(fl.totalToolCalls)}</b><span>{t("tool calls")}</span></div>
            <div className="wh-fig"><b>{fl.activeTasks}</b><span>{t("active tasks")}</span></div>
            <div className="wh-fig"><b>{fl.codingSessions}</b><span>{t("coding sessions")}</span></div>
            <div className={`wh-fig${fl.failedToday ? " bad" : ""}`}><b>{fl.failedToday}</b><span>{t("failures")}</span></div>
          </div>
          <svg className="wh-spark" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
            {pts.length > 1 && <polyline points={`0,${H} ${line} ${W},${H}`} className="fill" />}
            {pts.length > 1 && <polyline points={line} className="stroke" />}
          </svg>
          <div className="wh-cap"><span>{pts.length > 1 ? t("tokens, lately") : t("all agents")}</span>{pts.length > 1 && <span>{t("peak")} {fmt(max)}</span>}</div>
          <ul className="wh-who">
            {fl.agentRows.map((m) => (
              <li key={m.key} className="wh-who-click" onClick={() => focusInWorld(m.focusKind, m.focusId)} title={m.sub || m.name}>
                <i className={m.limited ? "lim" : m.live ? "on" : ""} />
                <span className="wh-who-name">
                  <span>{m.name}</span>
                  {m.sub && <small className={m.limited ? "lim" : ""}>{m.sub}</small>}
                </span>
                <span className="bar"><span style={{ width: `${Math.max(4, (m.tokens / topTokens) * 100)}%` }} /></span>
                <b>{m.tokens > 0 ? fmt(m.tokens) : m.live ? "live" : "—"}</b>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/** A dashboard full size, over the world, as the screen it stands for would
 *  show it up close. */
function DashScreen({ id, onClose }: { id: string; onClose: () => void }) {
  const { t } = useI18n();
  const [d, setD] = useState<Dashboard | null>(null);
  const [busy, setBusy] = useState(false);
  const load = () => dashApi.list().then((l) => setD((l ?? []).find((x) => String(x.id) === id) ?? null)).catch(() => {});
  useEffect(() => { void load(); }, [id]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);
  return (
    <div className="wl-screen" onClick={onClose}>
      <div className="wl-screen-in" onClick={(e) => e.stopPropagation()}>
        <header>
          <b>{d?.name ?? "…"}</b>
          <button disabled={busy} title={t("Refresh")} onClick={async () => { setBusy(true); try { await dashApi.refresh(id); await load(); } finally { setBusy(false); } }}><RefreshCwIcon size={15} /></button>
          <button title={t("Close")} onClick={onClose}><XIcon size={16} /></button>
        </header>
        <div className="wl-screen-body">{d ? <Response>{(d as any).source ?? ""}</Response> : t("Loading…")}</div>
      </div>
    </div>
  );
}
