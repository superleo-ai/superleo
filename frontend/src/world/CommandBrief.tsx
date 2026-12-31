import { useEffect, useState } from "react";
import {
  AlertTriangleIcon,
  ArrowRightLeftIcon,
  CheckCircle2Icon,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  MessageSquareIcon,
  XIcon,
} from "lucide-react";
import { HandoffCodingSession, ResolveToolApproval } from "../../wailsjs/go/app/App";
import { elapsed, type Host } from "../canvas/data";
import { useI18n } from "../lib/i18n";
import { PATHS, taskPath } from "../lib/routes";
import { toast } from "../lib/toasts";
import { focusInWorld } from "./bus";
import { openCLIHandoff, openCLISession } from "./CLISessions";
import type { WorldData } from "./clusterData";
import { summarizeFleet, type DecisionItem, type LiveWorkItem } from "./fleetTelemetry";

const WORK_FOLD_KEY = "superleo-world-livework-folded";
const DEC_FOLD_KEY = "superleo-world-decisions-folded";

/** Focuses the target robot in the 3D scene; if a specific CLI isn't drawn
 *  individually (e.g. a process-only daemon), falls back to its host slab or
 *  machine so every row click lands reliably. */
function focusFleetTarget(
  kind: string,
  id: string,
  machine: string | undefined,
  hosts: Host[] | null | undefined,
): boolean {
  if (focusInWorld(kind, id)) return true;
  if (kind === "cli" && id.includes(".")) {
    const base = id.split(".")[0];
    if (focusInWorld("agent", id) || focusInWorld("cli", base)) return true;
  }
  if (machine) {
    const h = (hosts ?? []).find(
      (x) => x.name === machine || x.id === machine || x.hostname?.toLowerCase().startsWith(machine.toLowerCase()),
    );
    if (h && focusInWorld("host", h.id)) return true;
    if (focusInWorld("machine", machine)) return true;
  }
  return false;
}

function fmtReset(unixSec?: number): string {
  if (!unixSec) return "";
  const d = new Date(unixSec * 1000);
  return isNaN(d.getTime()) ? "" : d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
}

/**
 * Top-left executive Decisions panel ("哪里需要我决策？"):
 *  - Calm 1-line "All clear" indicator when nothing is blocked on a human.
 *  - Prioritized interactive queue when approvals, terminal permission prompts,
 *    5h/weekly quota blocks, agent questions, or failures need action, with
 *    inline 1-click Allow / Deny / Hand off / Reply / Inspect controls.
 */
export function DecisionsCard({
  data,
  on,
  onNavigate,
}: {
  data: WorldData;
  on: boolean;
  onNavigate?: (path: string) => void;
}) {
  const { t } = useI18n();
  const fl = summarizeFleet(data);
  const items = fl.decisions;
  const [folded, setFolded] = useState(() => {
    try { return localStorage.getItem(DEC_FOLD_KEY) === "1"; } catch { return false; }
  });
  const [busyId, setBusyId] = useState("");
  const [resolved, setResolved] = useState<Set<string>>(() => new Set());
  const visible = items.filter((d) => !resolved.has(d.id));
  const urgentCount = visible.filter((d) => d.severity === "urgent").length;

  // Pick the best idle local coding agent for instant 1-click handoff when a
  // remote or local agent hits a rate limit.
  const bestHandoffTarget = (sourceAgent?: string): string => {
    const limited = new Set(
      items
        .filter((d) => d.kind === "limit" && d.agentId)
        .map((d) => d.agentId!),
    );
    const localInstalled = new Set<string>(
      (data.hosts ?? [])
        .flatMap((h) => (h.agents ?? []).map((a) => a.name))
        .filter((a) => a && !a.includes(".")),
    );
    for (const cand of ["agy", "codex", "claude", "grok"]) {
      if (cand === sourceAgent || limited.has(cand)) continue;
      if (localInstalled.size === 0 || localInstalled.has(cand)) return cand;
    }
    return sourceAgent === "agy" ? "codex" : "agy";
  };

  const handleInstantHandoff = async (item: DecisionItem) => {
    if (!item.agentId) return;
    const target = bestHandoffTarget(item.agentId);
    setBusyId(item.id);
    try {
      const res: any = await HandoffCodingSession({
        sourceId: item.convId || "",
        sourceAgent: item.agentId,
        targetAgent: target,
        targetModel: "",
        instruction: "Continue seamlessly from the rate-limited session.",
        syncDiff: true,
        ask: false,
      });
      setResolved((prev) => new Set(prev).add(item.id));
      toast.success(
        res?.syncNote
          ? `${t("Handed off to {agent}", { agent: target })} · ${res.syncNote}`
          : t("Handed off to {agent}", { agent: target }),
      );
      if (res?.run?.id) {
        onNavigate?.(`${PATHS.coding}?run=${encodeURIComponent(res.run.id)}`);
      }
    } catch (e) {
      toast.error(String(e instanceof Error ? e.message : e));
    } finally {
      setBusyId("");
    }
  };

  const toggleFold = () => setFolded((v) => {
    try { localStorage.setItem(DEC_FOLD_KEY, v ? "0" : "1"); } catch { /* ignore */ }
    return !v;
  });

  const handleApprove = async (item: DecisionItem, allow: boolean) => {
    setBusyId(item.id);
    try {
      await ResolveToolApproval(item.ref, allow);
      setResolved((prev) => new Set(prev).add(item.id));
      toast.success(t(allow ? "Allowed" : "Denied"));
    } catch (e) {
      toast.error(String(e instanceof Error ? e.message : e));
    } finally {
      setBusyId("");
    }
  };

  const handlePrimary = (item: DecisionItem) => {
    if (item.action === "handoff" && item.agentId) {
      openCLIHandoff(item.agentId);
      if (!focusFleetTarget(item.focusKind, item.focusId, item.machine, data.hosts)) {
        onNavigate?.(PATHS.coding);
      }
      return;
    }
    if (item.action === "reply") {
      if (item.convId && item.agentId) {
        openCLISession(item.agentId, item.convId);
      }
      if (!focusFleetTarget(item.focusKind, item.focusId, item.machine, data.hosts)) {
        onNavigate?.(item.kind === "bee" ? `${PATHS.agents}?agent=${encodeURIComponent(item.ref)}` : PATHS.coding);
      }
      return;
    }
    if (item.kind === "failed" && item.ref) {
      if (!focusFleetTarget(item.focusKind, item.focusId, item.machine, data.hosts)) {
        onNavigate?.(taskPath(item.ref));
      }
      return;
    }
    if (!focusFleetTarget(item.focusKind, item.focusId, item.machine, data.hosts)) {
      onNavigate?.(item.kind === "run" ? `${PATHS.coding}?run=${encodeURIComponent(item.ref)}` : PATHS.tasks);
    }
  };

  if (visible.length === 0) {
    return (
      <div
        className={`wl-holo wb-card wb-dec clear${on ? "" : " off"}`}
        data-testid="ceo-decisions"
        aria-hidden={!on}
      >
        <div className="wb-clear-row">
          <CheckCircle2Icon size={13} className="wb-ok-ic" />
          <span className="wb-title">{t("Decisions")}</span>
          <span className="wb-clear-tag">{t("All clear")}</span>
        </div>
      </div>
    );
  }

  return (
    <section
      className={`wl-holo wb-card wb-dec active${urgentCount > 0 ? " urgent" : ""}${folded ? " folded" : ""}${on ? "" : " off"}`}
      data-testid="ceo-decisions"
      aria-label={t("Decisions")}
      aria-hidden={!on}
    >
      <button
        type="button"
        className="wb-head"
        onClick={toggleFold}
        aria-expanded={!folded}
      >
        <span className={`wb-dot ${urgentCount > 0 ? "urgent" : "warn"}`} />
        <span className="wb-title">{t("Decisions")}</span>
        <span className={`wb-badge ${urgentCount > 0 ? "urgent" : "warn"}`}>{visible.length}</span>
        <ChevronDownIcon size={14} className="wb-chev" />
      </button>
      {!folded && (
        <ul className="wb-list">
          {visible.slice(0, 6).map((item) => (
            <li key={item.id} className={`wb-dec-item sev-${item.severity}`} data-testid="ceo-decision-row">
              <button
                type="button"
                className="wb-dec-main"
                onClick={() => handlePrimary(item)}
                title={`${item.who} — ${item.summary}`}
              >
                <div className="wb-row-top">
                  <AlertTriangleIcon size={12} className={`wb-sev-ic ${item.severity}`} />
                  <strong className="wb-who">{item.who}</strong>
                  <span className="wb-ctx">{t(item.context)}</span>
                </div>
                <p className="wb-summary">{item.summary}</p>
              </button>
              <div className="wb-dec-acts">
                {item.action === "approve" ? (
                  <>
                    <button
                      type="button"
                      className="wb-btn primary"
                      disabled={busyId === item.id}
                      onClick={() => void handleApprove(item, true)}
                    >
                      <CheckIcon size={12} />{t("Allow")}
                    </button>
                    <button
                      type="button"
                      className="wb-btn ghost"
                      disabled={busyId === item.id}
                      onClick={() => void handleApprove(item, false)}
                    >
                      <XIcon size={12} />{t("Deny")}
                    </button>
                  </>
                ) : item.action === "handoff" ? (
                  <>
                    <button
                      type="button"
                      className="wb-btn primary"
                      disabled={busyId === item.id}
                      onClick={() => void handleInstantHandoff(item)}
                      title={t("Sync diff & continue immediately on {agent}", { agent: bestHandoffTarget(item.agentId) })}
                    >
                      <ArrowRightLeftIcon size={12} />
                      {busyId === item.id ? t("Handing off…") : `→ ${bestHandoffTarget(item.agentId)}`}
                    </button>
                    <button type="button" className="wb-btn ghost" onClick={() => handlePrimary(item)}>
                      {t("Options")}
                    </button>
                  </>
                ) : item.action === "reply" ? (
                  <button type="button" className="wb-btn primary" onClick={() => handlePrimary(item)}>
                    <MessageSquareIcon size={12} />{t("Reply")}
                  </button>
                ) : (
                  <button type="button" className="wb-btn ghost" onClick={() => handlePrimary(item)}>
                    {t("Inspect")}<ChevronRightIcon size={12} />
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * Bottom-left interactive executive Live Work board ("哪个 Agent 在干什么活儿？"):
 *  - Shows every active, blocked, waiting, and recent agent job across the
 *    entire fleet (Queen, Hive workers, local/remote coding CLIs, terminal
 *    sessions, Bees, HA agents) with project, actual task/tool, and elapsed time.
 *  - Switch between "Active" and "All" (entire roster including idle/ready).
 *  - Clicking any row flies the 3D camera directly to that robot and opens its
 *    live output / reply stream.
 */
export function LiveWorkCard({
  data,
  on,
  onNavigate,
}: {
  data: WorldData;
  on: boolean;
  onNavigate?: (path: string) => void;
}) {
  const { t } = useI18n();
  const fl = summarizeFleet(data);
  const [folded, setFolded] = useState(() => {
    try { return localStorage.getItem(WORK_FOLD_KEY) === "1"; } catch { return false; }
  });
  const [tab, setTab] = useState<"active" | "all">("active");
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 15000);
    return () => window.clearInterval(timer);
  }, []);

  const toggleFold = () => setFolded((v) => {
    try { localStorage.setItem(WORK_FOLD_KEY, v ? "0" : "1"); } catch { /* ignore */ }
    return !v;
  });

  const workingCount = fl.liveWork.filter((w) => w.state === "working").length;
  const blockedCount = fl.liveWork.filter((w) => w.state === "waiting" || w.state === "limited" || w.state === "failed").length;
  const allRows = [...fl.liveWork, ...fl.readyAgents];
  const rows = tab === "active" ? fl.liveWork : allRows;

  const openRow = (item: LiveWorkItem) => {
    if (item.state === "limited" && item.agentId) {
      openCLIHandoff(item.agentId);
    } else if (item.convId && item.agentId) {
      openCLISession(item.agentId, item.convId);
    }
    if (!focusFleetTarget(item.focusKind, item.focusId, item.machine, data.hosts)) {
      if (item.taskId) onNavigate?.(taskPath(item.taskId));
      else if (item.runId) onNavigate?.(`${PATHS.coding}?run=${encodeURIComponent(item.runId)}`);
      else if (item.focusKind === "cli") onNavigate?.(PATHS.coding);
    }
  };

  const statusMeta = (w: LiveWorkItem): { text: string; cls: string } => {
    if (w.state === "waiting") return { text: t("waiting"), cls: "warn" };
    if (w.state === "limited") {
      const clk = fmtReset(w.resetsAt);
      return { text: clk ? `${w.limitKind || "5h"} · ${clk}` : t("Rate limited"), cls: "warn" };
    }
    if (w.state === "failed") return { text: t("failed"), cls: "bad" };
    if (w.state === "working") return { text: w.since ? elapsed(w.since, now) : t("live"), cls: "work" };
    if (w.state === "done") return { text: t("Done"), cls: "done" };
    return { text: t("ready"), cls: "idle" };
  };

  return (
    <section
      className={`wl-holo wb-card wb-work bl${folded ? " folded" : ""}${on ? "" : " off"}`}
      data-testid="ceo-live-work"
      aria-label={t("Live work")}
      aria-hidden={!on}
    >
      <div className="wb-head-wrap">
        <button
          type="button"
          className="wb-head"
          onClick={toggleFold}
          aria-expanded={!folded}
        >
          <span className={`wb-dot ${blockedCount > 0 ? "warn" : workingCount > 0 ? "work" : "idle"}`} />
          <span className="wb-title">{t("Live work")}</span>
          <span className="wb-counts">
            {workingCount > 0 && <em className="work">{t("{n} busy", { n: workingCount })}</em>}
            {blockedCount > 0 && <em className="warn">{t("{n} blocked", { n: blockedCount })}</em>}
            {workingCount === 0 && blockedCount === 0 && <em className="idle">{t("{n} ready", { n: fl.readyAgents.length })}</em>}
          </span>
          <ChevronDownIcon size={14} className="wb-chev" />
        </button>
        {!folded && (
          <div className="wb-tabs" role="tablist" aria-label={t("Filter agents")}>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "active"}
              className={tab === "active" ? "on" : ""}
              onClick={() => setTab("active")}
            >
              {t("Active")} <span>{fl.liveWork.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "all"}
              className={tab === "all" ? "on" : ""}
              onClick={() => setTab("all")}
            >
              {t("All")} <span>{allRows.length}</span>
            </button>
          </div>
        )}
      </div>

      {!folded && (
        rows.length === 0 ? (
          <div className="wb-empty">
            {t("All agents standing by.")}
          </div>
        ) : (
          <ul className="wb-list wb-work-list">
            {rows.map((w) => {
              const meta = statusMeta(w);
              const showTool = w.tool && !w.task.toLowerCase().includes(w.tool.toLowerCase());
              return (
                <li key={w.key}>
                  <button
                    type="button"
                    className={`wb-work-row st-${w.state}${!w.task ? " compact" : ""}`}
                    onClick={() => openRow(w)}
                    data-testid="ceo-work-row"
                    title={`${w.who}${w.project ? ` (${w.project})` : ""}${w.task ? ` — ${w.task}` : ""}`}
                  >
                    <span className={`wb-sdot ${w.state}`} />
                    <span className="wb-work-body">
                      <span className="wb-row-top">
                        <strong className="wb-who">{w.who}</strong>
                        {w.project && <span className="wb-proj">{w.project}</span>}
                        {showTool && <span className="wb-tool">{w.tool}</span>}
                      </span>
                      {w.task && <span className="wb-task">{w.task}</span>}
                    </span>
                    <span className={`wb-meta ${meta.cls}`}>{meta.text}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )
      )}
    </section>
  );
}
