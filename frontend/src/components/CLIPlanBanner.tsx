import { useEffect, useState } from "react";
import { AlertTriangleIcon, ArrowRightLeftIcon, ClockIcon } from "lucide-react";
import { CLIPlanStatus } from "../../wailsjs/go/app/App";
import { useI18n } from "../lib/i18n";
import "./cli-plan-banner.css";

type UsageWindow = {
  label: string;
  percent: number;
  resetsAt?: number;
};

type PlanStatus = {
  cli: string;
  machine?: string;
  plan?: string;
  account?: string;
  limited?: boolean;
  limitKind?: string;
  limitReason?: string;
  resetsAt?: number;
  windows?: UsageWindow[];
  tokensToday?: number;
};

function baseCLI(agent: string): string {
  const i = agent.indexOf(".");
  return (i < 0 ? agent : agent.slice(0, i)).toLowerCase().trim();
}

function fmtResetClock(unixSec: number): string {
  if (!unixSec) return "";
  const d = new Date(unixSec * 1000);
  if (isNaN(d.getTime())) return "";
  const now = new Date();
  const hhmm = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
  if (d.toDateString() === now.toDateString()) return hhmm;
  return `${d.toLocaleDateString([], { month: "numeric", day: "numeric" })} ${hhmm}`;
}

function fmtCountdown(unixSec: number, nowMs: number): string {
  if (!unixSec) return "";
  const diffSec = Math.max(0, Math.round(unixSec - nowMs / 1000));
  if (diffSec < 60) return "<1m";
  const h = Math.floor(diffSec / 3600);
  const m = Math.floor((diffSec % 3600) / 60);
  if (h > 0) return m > 0 ? `${h}h ${m}m` : `${h}h`;
  return `${m}m`;
}

/** Displays subscription tier (e.g. Claude Pro) and rolling 5h/weekly quota or
 *  active rate-limit reset countdown for a local or remote coding CLI. */
export default function CLIPlanBanner({
  agent,
  compact = false,
  onHandoff,
  quickSwitch,
  onSwitchAgent,
}: {
  agent: string;
  compact?: boolean;
  onHandoff?: () => void;
  quickSwitch?: string[];
  onSwitchAgent?: (nextAgent: string) => void;
}) {
  const { t } = useI18n();
  const cli = baseCLI(agent);
  const supported = cli === "claude" || cli === "codex";
  const [status, setStatus] = useState<PlanStatus | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!supported || !agent) {
      setStatus(null);
      return;
    }
    let alive = true;
    const load = () => {
      CLIPlanStatus(agent)
        .then((res) => { if (alive) setStatus((res as unknown as PlanStatus) ?? null); })
        .catch(() => {});
    };
    load();
    const poll = window.setInterval(load, 30_000);
    const tick = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => {
      alive = false;
      window.clearInterval(poll);
      window.clearInterval(tick);
    };
  }, [agent, supported]);

  if (!supported || !status) return null;

  const activeLimited = Boolean(status.limited && (!status.resetsAt || status.resetsAt * 1000 > nowMs));
  const windows = (status.windows ?? []).map((w) => {
    if (w.resetsAt && w.resetsAt * 1000 <= nowMs) return { ...w, percent: 0, resetsAt: 0 };
    return w;
  });
  const hasInfo = activeLimited || Boolean(status.plan) || windows.some((w) => w.percent > 0);
  if (!hasInfo) return null;

  const resetTime = status.resetsAt ? fmtResetClock(status.resetsAt) : "";
  const left = status.resetsAt ? fmtCountdown(status.resetsAt, nowMs) : "";
  const limitLabel = status.limitKind === "week" ? t("Weekly limit reached") : t("5h limit reached");
  const cliLabel = cli === "claude" ? "Claude" : "Codex";

  if (activeLimited) {
    return (
      <div className={`cpb cpb-limited${compact ? " compact" : ""}`} data-testid="cli-plan-banner" role="status">
        <div className="cpb-top">
          <AlertTriangleIcon size={13} className="cpb-ico" />
          <span className="cpb-plan">{cliLabel}{status.plan ? ` ${status.plan}` : ""}</span>
          <b className="cpb-state">{limitLabel}</b>
        </div>
        {(resetTime || status.limitReason) && (
          <div className="cpb-sub">
            <ClockIcon size={11} />
            <span>
              {resetTime
                ? t("Resets {time} (in {left})", { time: resetTime, left })
                : status.limitReason}
            </span>
          </div>
        )}
        {windows.length > 0 && (
          <div className="cpb-bars">
            {windows.map((w) => {
              const pct = Math.min(100, Math.max(0, Math.round(w.percent)));
              return (
                <div key={w.label} className="cpb-win">
                  <span>{w.label}</span>
                  <div className="cpb-track"><i style={{ width: `${pct}%` }} className={pct >= 95 ? "hot" : pct >= 75 ? "warm" : ""} /></div>
                  <em>{pct}%</em>
                </div>
              );
            })}
          </div>
        )}
        {(onHandoff || (onSwitchAgent && quickSwitch && quickSwitch.length > 0)) && (
          <div className="cpb-acts">
            {onHandoff && (
              <button type="button" className="cpb-act" onClick={onHandoff} data-testid="plan-handoff-btn">
                <ArrowRightLeftIcon size={11} />
                {t("Hand off session")}
              </button>
            )}
            {onSwitchAgent && quickSwitch?.slice(0, 3).map((alt) => (
              <button
                key={alt}
                type="button"
                className="cpb-act"
                onClick={() => onSwitchAgent(alt)}
                data-testid={`plan-switch-${alt}`}
              >
                <ArrowRightLeftIcon size={11} />
                {t("Switch to {agent}", { agent: alt })}
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className={`cpb${compact ? " compact" : ""}`} data-testid="cli-plan-banner">
      <div className="cpb-row">
        {status.plan && <span className="cpb-plan">{cliLabel} {status.plan}</span>}
        {windows.map((w) => {
          const pct = Math.min(100, Math.max(0, Math.round(w.percent)));
          return (
            <span key={w.label} className="cpb-chip">
              {w.label} <b>{pct}%</b>
            </span>
          );
        })}
      </div>
    </div>
  );
}
