import type React from "react";
import { fmtK, usePulse } from "../components/Reactor";
import { useTween } from "../lib/useTween";
import { useI18n } from "../lib/i18n";
import type { WorldData } from "./clusterData";
import { summarizeFleet } from "./fleetTelemetry";

/** A number that eases to its next value instead of jumping. */
function N({ v, fmt = fmtK }: { v: number; fmt?: (n: number) => string }) {
  return <>{fmt(useTween(v))}</>;
}

/** One figure: its number, then its name. main is what a narrow screen keeps. */
function Fig({ v, label, big, main, bad }: { v: React.ReactNode; label: string; big?: boolean; main?: boolean; bad?: boolean }) {
  return (
    <div className={`wh-fig${big ? " big" : ""}${main ? " main" : ""}${bad ? " bad" : ""}`}>
      <b>{v}</b><span>{label}</span>
    </div>
  );
}

const intK = (n: number) => fmtK(Math.round(n));
const int = (n: number) => String(Math.round(n));

/**
 * The fleet's live figures as panes of light pinned to the right corners of the
 * 3D view: turns & tool calls across hive + coding agents (top right) and
 * process weight (bottom right). The left side is owned by Hud, DecisionsCard,
 * and LiveWorkCard.
 */
export default function StatsHud({ data, on }: { data: WorldData; on: boolean }) {
  const { t } = useI18n();
  const p = usePulse();
  const fl = summarizeFleet(data);
  const cls = (corner: string) => `wl-holo ${corner}${on ? "" : " off"}`;
  const totalTurns = p.rounds + fl.codingRunsToday;
  const totalCalls = p.calls + (fl.totalToolCalls - (data.meter.total.calls ?? 0));
  return (
    <>
      <div className={cls("tr")} aria-hidden={!on}>
        <div className="wh-row">
          <Fig main v={<N v={totalTurns} fmt={int} />} label={t("turns")} />
          <Fig v={<N v={totalCalls} fmt={intK} />} label={t("tool calls")} />
        </div>
        <div className="wh-line">
          <span>{t("shells")} <b>{p.shells}</b></span><span>{t("writes")} <b>{p.writes}</b></span>
          <span>mcp <b>{p.mcp}</b></span><span>{t("agents")} <b>{fl.agentsBusy}/{fl.agentsTotal}</b></span>
        </div>
      </div>
      <div className={cls("br")} aria-hidden={!on}>
        <div className="wh-row">
          <Fig main v={<N v={p.cpu} fmt={(n) => `${Math.round(n)}%`} />} label="cpu" />
          <Fig v={<N v={p.heap / 1048576} fmt={(n) => `${Math.round(n)} MB`} />} label={t("heap")} />
        </div>
      </div>
    </>
  );
}
