import React, { useEffect, useState } from "react";
import {
  CheckCircle2Icon,
  ExternalLinkIcon,
  GitBranchIcon,
  GitMergeIcon,
  Loader2Icon,
  RefreshCwIcon,
  TrophyIcon,
  XCircleIcon,
} from "lucide-react";
import {
  CodingGitDiff,
  CodingGitStatus,
  CodingWorktreeMerge,
  CodingWorktreeRemove,
} from "../../../wailsjs/go/app/App";
import { useI18n } from "../../lib/i18n";
import { toast } from "../../lib/toasts";
import {
  CLIRunItem,
  CodingGitDiffItem,
  CodingGitSnapshotItem,
  formatCost,
  partsOf,
  whereOf,
} from "./types";

export interface RaceSession {
  id: string;
  prompt: string;
  cwd: string;
  runIds: string[];
  createdAt: string;
}

interface LaneState {
  git: CodingGitSnapshotItem | null;
  diff: string;
  loading: boolean;
}

export function RaceCompareView({
  race,
  runs,
  onOpenThread,
  onDone,
}: {
  race: RaceSession;
  runs: CLIRunItem[];
  onOpenThread: (threadId: string) => void;
  onDone: () => void;
}) {
  const { t } = useI18n();
  const [lanes, setLanes] = useState<Record<string, LaneState>>({});
  const [picking, setPicking] = useState<string>("");

  const raceRuns = race.runIds
    .map((id) => runs.find((r) => r.id === id))
    .filter((r): r is CLIRunItem => Boolean(r));

  const refreshLanes = async () => {
    for (const r of raceRuns) {
      if (!r.cwd || whereOf(r.agent) !== "core") continue;
      setLanes((prev) => ({
        ...prev,
        [r.id]: { git: prev[r.id]?.git ?? null, diff: prev[r.id]?.diff ?? "", loading: true },
      }));
      try {
        const [git, diffRes] = await Promise.all([
          CodingGitStatus(r.cwd, "").catch(() => null),
          CodingGitDiff(r.cwd, "", "working", "").catch(() => null),
        ]);
        setLanes((prev) => ({
          ...prev,
          [r.id]: {
            git: (git as unknown as CodingGitSnapshotItem) ?? null,
            diff: ((diffRes as unknown as CodingGitDiffItem)?.diff ?? "").slice(0, 12000),
            loading: false,
          },
        }));
      } catch {
        setLanes((prev) => ({
          ...prev,
          [r.id]: { git: prev[r.id]?.git ?? null, diff: prev[r.id]?.diff ?? "", loading: false },
        }));
      }
    }
  };

  useEffect(() => {
    void refreshLanes();
    const timer = window.setInterval(() => void refreshLanes(), 4000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [race.id, raceRuns.map((r) => `${r.id}:${r.state}`).join("|")]);

  const keepWinner = async (winner: CLIRunItem) => {
    if (picking) return;
    setPicking(winner.id);
    try {
      const wGit = lanes[winner.id]?.git;
      if (winner.cwd && whereOf(winner.agent) === "core" && wGit?.isWorktree) {
        await CodingWorktreeMerge(winner.cwd, "", true);
      }
      for (const other of raceRuns) {
        if (other.id === winner.id) continue;
        const oGit = lanes[other.id]?.git;
        if (other.cwd && whereOf(other.agent) === "core" && oGit?.isWorktree) {
          await CodingWorktreeRemove(other.cwd, true).catch(() => {});
        }
      }
      toast.success(t("Merged {agent} and cleaned up losing worktrees", { agent: winner.agent }));
      onDone();
    } catch (e) {
      toast.error(String(e instanceof Error ? e.message : e));
    } finally {
      setPicking("");
    }
  };

  return (
    <div className="cd-race" data-testid="coding-race-compare">
      <header className="cd-race-head">
        <div>
          <span className="cd-race-kicker">
            <TrophyIcon size={13} /> {t("Parallel Agent Race")}
          </span>
          <h2>{race.prompt}</h2>
        </div>
        <button type="button" className="cd-mini-btn" onClick={() => void refreshLanes()}>
          <RefreshCwIcon size={12} /> {t("Refresh diffs")}
        </button>
      </header>

      <div className="cd-race-grid">
        {raceRuns.map((r) => {
          const lane = lanes[r.id];
          const { cli } = partsOf(r.agent);
          const host = whereOf(r.agent);
          const running = r.state === "running";
          const failed = r.state === "error";
          const files = lane?.git?.files?.length ?? 0;
          return (
            <section key={r.id} className={`cd-race-lane st-${r.state}`} data-testid="coding-race-lane">
              <div className="cd-race-lhead">
                <div className="cd-race-who">
                  <strong>{cli}</strong>
                  <small>{host}</small>
                  {r.branch && (
                    <span className="cd-del-chip">
                      <GitBranchIcon size={10} /> {r.branch}
                    </span>
                  )}
                </div>
                <div className="cd-race-meta">
                  {running ? (
                    <span className="cd-del-chip st-running">
                      <Loader2Icon size={11} className="spin" /> {t("Running…")}
                    </span>
                  ) : failed ? (
                    <span className="cd-del-chip st-error">
                      <XCircleIcon size={11} /> {t("Failed")}
                    </span>
                  ) : (
                    <span className="cd-del-chip st-done">
                      <CheckCircle2Icon size={11} /> {t("Done")}
                    </span>
                  )}
                  {r.costUsd ? <span className="cd-del-chip">{formatCost(r.costUsd)}</span> : null}
                </div>
              </div>

              {lane?.git && (
                <div className="cd-race-stat">
                  {files > 0 ? (
                    <>
                      <em className="add">+{lane.git.totalAdd}</em>
                      <em className="del">−{lane.git.totalDel}</em>
                      <span>
                        {files} {files === 1 ? t("file") : t("files")}
                      </span>
                    </>
                  ) : (
                    <span>{t("No file changes yet")}</span>
                  )}
                </div>
              )}

              <div className="cd-race-body">
                {lane?.diff ? (
                  <pre className="cd-race-diff">{lane.diff}</pre>
                ) : (
                  <pre className="cd-race-out">{(r as { final?: string }).final || r.error || t("Waiting for agent output…")}</pre>
                )}
              </div>

              <div className="cd-race-foot">
                <button type="button" className="cd-mini-btn" onClick={() => onOpenThread(r.thread)}>
                  <ExternalLinkIcon size={11} /> {t("Open thread")}
                </button>
                <button
                  type="button"
                  className="cd-mini-btn primary"
                  disabled={running || picking !== ""}
                  onClick={() => void keepWinner(r)}
                >
                  <GitMergeIcon size={11} />
                  {picking === r.id ? t("Merging…") : t("Keep & merge winner")}
                </button>
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
