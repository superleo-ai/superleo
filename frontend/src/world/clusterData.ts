import type { Bee, CCActivity, CCActivitySession, CLIActivity, HAService, Hive, Host, LinkedAgent } from "../canvas/data";
import type { HostPlan } from "./hosts";
import type { CodingRun } from "../canvas/tiles";
import type { AttentionItem } from "../canvas/attention";
import type { Member } from "../components/HiveMeter";
import { translate } from "../lib/i18n";
import type { AgendaEntry } from "./agenda";
import type { FleetOverview } from "./fleetTelemetry";
import { getQueenName } from "../lib/queenName";
import { engineLabel, queenEngineNote } from "../lib/format";

export interface WorldData {
  hive: Hive;
  runs: CodingRun[];
  bees: Bee[];
  linked: LinkedAgent[];
  attention: AttentionItem[];
  /** noted's day, still to come (NotedToday). */
  agenda: AgendaEntry[];
  dashboards: { id: string; name: string; refreshed_at?: string; lines?: string[]; source?: string }[];
  skills: string[];
  mcp: { name: string; ok: boolean; tools: number }[];
  /** Desktop control, when it is on: not an MCP server, but tools the queen
   *  reaches the person's apps with, so it stands among them. */
  desktop?: { ok: boolean; tools: number; note: string } | null;
  knowledge: number;
  meter: { total: Member; members: Member[] };
  busy: boolean;
  /** The hosts the hive runs on, each with what runs on it. Absent on a core
   *  from before hosts: the hive is drawn from the roster and the links. */
  hosts?: Host[] | null;
  /** The HA services that move between hosts. */
  services?: HAService[];
  /** Unified telemetry across all local & remote coding agents ("one ring"). */
  fleet?: FleetOverview | null;
}

export const short = (n: string) => n.replace(/^superleo-worker-/, "w").replace(/^superleo-/, "");

/** A tool as a screen line shows it: an MCP tool by its own name, not its server's. */
export const toolName = (t?: string) => (t && t.startsWith("mcp__") ? t.split("__").pop() || t : t || "");

/** What a terminal session of a coding CLI is on, in one line: "superleo: Bash". */
export function sessionLine(s: CCActivitySession, cli = "claude"): string {
  const what = s.state === "waiting"
    ? (s.wait === "permission" ? translate("waiting for your OK") + (s.tool ? ` · ${toolName(s.tool)}` : "") : translate("waiting for you"))
    : s.state === "working" ? toolName(s.tool) || translate("thinking") : translate("idle");
  return `${s.project || cli}: ${what}`;
}

/** Every coding CLI on a machine, by CLI: its cliActivity, with claude's
 *  terminal sessions from an older core's activity when that is all there is. */
export function clisOf(a: { activity?: CCActivity | null; cliActivity?: Record<string, CLIActivity> }): Record<string, CCActivity> {
  const out: Record<string, CCActivity> = { ...(a.cliActivity ?? {}) };
  if (!out.claude && a.activity?.sessions?.length) out.claude = a.activity;
  return out;
}

/** A robot's own terminal state from its CLI's sessions: what its 3D pill says.
 *  Shows the actual project and active tool/wait reason instead of a generic
 *  "1 session working" so the CEO can see what each agent is doing at a glance. */
export function termState(act: CCActivity | undefined) {
  const work = act?.working ?? 0, wait = act?.waiting ?? 0;
  const sessions = act?.sessions ?? [];
  const waitSess = sessions.find((s) => s.state === "waiting");
  const workSess = sessions.find((s) => s.state === "working");
  let status = "";
  if (wait > 0 && waitSess) {
    const proj = waitSess.project ? `${waitSess.project} · ` : "";
    status = waitSess.wait === "permission"
      ? `${proj}${translate("OK?")}${waitSess.tool ? ` ${toolName(waitSess.tool)}` : ""}`
      : `${proj}${translate("waiting for you")}`;
  } else if (work > 0 && workSess) {
    const proj = workSess.project || "";
    const tool = toolName(workSess.tool);
    const core = proj && tool ? `${proj} · ${tool}` : proj ? `${proj} · ${translate("working")}` : tool || translate("working");
    status = work > 1 ? `${core} +${work - 1}` : core;
  } else if (work > 0) {
    status = translate(work === 1 ? "1 session working" : "{count} sessions working", { count: work });
  } else if (wait > 0) {
    status = translate("waiting for you");
  }
  return { work, wait, status };
}

/** An HA service's pin says which it is and where to reach it: "openclaw · 192.168.123.252". */
export const svcTitle = (s: HAService) => (s.vip ? `${s.name} · ${s.vip}` : s.name);

export const clip = (s: string, n = 30) => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > n ? t.slice(0, n - 1) + "…" : t;
};

/** The queen's name over her robot, with who is thinking for her: "queen · Claude Code", or "queen · SuperLeo" when
 *  SuperLeo answered in the engine's place. */
export const queenLabel = (engine?: string, now?: string) => {
  const name = getQueenName().name;
  const note = queenEngineNote(engine, now);
  return note ? `${name} · ${note}` : engine ? `${name} · ${engineLabel(engine)}` : name;
};

let accentColor = 0xf2b416;
export function getClusterAccent() { return accentColor; }
export function setClusterAccent(c: number) { accentColor = c; }

/** Where the camera stands for each page. */
export const LENSES: Record<string, { x: number; z: number; zoom: number }> = {
  home: { x: 0, z: 3, zoom: 1.35 },
  hive: { x: -3, z: -4, zoom: 1.85 },
  agents: { x: 1, z: 2, zoom: 2.6 },
  coding: { x: 9, z: 12, zoom: 1.8 },
  knowledge: { x: -4.6, z: 3.4, zoom: 3.2 },
  skills: { x: -9, z: 13, zoom: 2.4 },
  mcp: { x: 16, z: 14, zoom: 1.8 },
  dashboards: { x: -21, z: -3, zoom: 2.2 },
  records: { x: -3.5, z: -19, zoom: 2.6 },
  tasks: { x: 0, z: 4, zoom: 1.15 },
  settings: { x: 0, z: -2.2, zoom: 2.4 },
};

/** Where the hosts stand, once a plan is drawn. */
let hostBounds: HostPlan["bounds"] | null = null;
export function setHostBounds(bounds: HostPlan["bounds"] | null) { hostBounds = bounds; }

/** Drawn by host, the hive stands on a ring further out: the pages that
 *  show the whole of it stand further back. */
const HOST_LENSES: Record<string, { x: number; z: number; zoom: number }> = {
  home: { x: 3, z: -6, zoom: 1.08 },
  hive: { x: 0, z: -8, zoom: 1.12 },
  tasks: { x: 0, z: -2, zoom: 0.95 },
};

export const lensOf = (view: string, byHost = false) => {
  const v = view === "chat" ? "home" : view;
  // The whole hive in view: its circle across the window's width (the
  // camera stands 104 / zoom away, 30° high, the window about 16:10).
  if (byHost && hostBounds && (v === "home" || v === "hive")) {
    return { x: hostBounds.x, z: hostBounds.z, zoom: Math.min(1.35, Math.max(0.75, 104 / ((hostBounds.r + 10) / 0.43))) };
  }
  return (byHost ? HOST_LENSES[v] : undefined) ?? LENSES[v] ?? LENSES.home;
};
