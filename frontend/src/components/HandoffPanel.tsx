import { useEffect, useMemo, useState } from "react";
import { ArrowRightLeftIcon, GitBranchIcon, LaptopIcon, TerminalIcon, XIcon } from "lucide-react";
import { HandoffCodingSession, HandoffPreview } from "../../wailsjs/go/app/App";
import { useI18n } from "../lib/i18n";
import { toast } from "../lib/toasts";
import "./handoff-panel.css";

export type HandoffTargetItem = {
  agent: string;
  cli: string;
  label: string;
  machine: string;
  mode: "same-machine" | "cross-machine-worktree" | "context-only" | string;
  localRepo?: string;
  limited?: boolean;
  limitReason?: string;
  recommended?: boolean;
};

export type HandoffPreviewData = {
  sourceId: string;
  sourceKind: string;
  sourceAgent: string;
  sourceMachine?: string;
  sourceTitle?: string;
  sourceCwd?: string;
  repoName?: string;
  branch?: string;
  dirtyFiles?: number;
  matchedRepo?: string;
  targets: HandoffTargetItem[];
};

export type HandoffResultData = {
  run: any;
  threadId: string;
  conversationId: string;
  targetAgent: string;
  mode: string;
  targetCwd?: string;
  worktreeBranch?: string;
  repoRoot?: string;
  syncNote?: string;
  patchApplied?: boolean;
  untrackedCopied?: number;
};

/** Universal session / rate-limit handoff picker:
 *  - Same machine (e.g. claude.air -> agy.air): shared workspace files.
 *  - Cross machine to this Mac (e.g. claude.air -> local agy): syncs remote
 *    uncommitted git diff + untracked files into an isolated local Git worktree. */
export default function HandoffPanel({
  sourceId = "",
  sourceAgent = "",
  onDone,
  onClose,
}: {
  sourceId?: string;
  sourceAgent?: string;
  onDone: (res: HandoffResultData) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [preview, setPreview] = useState<HandoffPreviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState("");
  const [syncDiff, setSyncDiff] = useState(true);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    HandoffPreview(sourceId, sourceAgent)
      .then((res) => {
        if (!alive) return;
        const p = res as unknown as HandoffPreviewData;
        setPreview(p);
        const first = p.targets?.find((x) => !x.limited) ?? p.targets?.[0];
        setSelected(first?.agent ?? "");
      })
      .catch((e) => {
        if (alive) toast.error(String(e instanceof Error ? e.message : e));
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [sourceId, sourceAgent]);

  const activeTarget = useMemo(
    () => preview?.targets?.find((x) => x.agent === selected) ?? null,
    [preview, selected],
  );

  const runHandoff = async () => {
    if (!selected || busy) return;
    setBusy(true);
    try {
      const res = (await HandoffCodingSession({
        sourceId: preview?.sourceId || sourceId,
        sourceAgent: preview?.sourceAgent || sourceAgent,
        targetAgent: selected,
        targetModel: "",
        instruction: note.trim(),
        syncDiff,
        ask: false,
      })) as unknown as HandoffResultData;
      const msg = res.syncNote
        ? `${t("Handed off to {agent}", { agent: res.targetAgent })} · ${res.syncNote}`
        : t("Handed off to {agent}", { agent: res.targetAgent });
      toast.success(msg);
      onDone(res);
    } catch (e) {
      toast.error(String(e instanceof Error ? e.message : e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="hp" data-testid="handoff-panel">
      <div className="hp-head">
        <span className="hp-title">
          <ArrowRightLeftIcon size={13} />
          {t("Hand off session")}
        </span>
        <button type="button" className="hp-close" onClick={onClose} title={t("Close")}>
          <XIcon size={13} />
        </button>
      </div>

      {loading ? (
        <p className="hp-empty">{t("Inspecting workspace & targets…")}</p>
      ) : !preview || !preview.targets?.length ? (
        <p className="hp-empty">{t("No other coding agents available to hand off to.")}</p>
      ) : (
        <>
          {(preview.sourceTitle || preview.repoName || preview.branch) && (
            <div className="hp-src">
              <b>{preview.sourceTitle || preview.repoName}</b>
              {preview.sourceMachine && <span>@{preview.sourceMachine}</span>}
              {preview.branch && <span>· {preview.branch}</span>}
              {(preview.dirtyFiles ?? 0) > 0 && (
                <span className="hp-src-dirty">
                  {t("{n} uncommitted", { n: preview.dirtyFiles! })}
                </span>
              )}
            </div>
          )}

          <div className="hp-list">
            {preview.targets.slice(0, 8).map((item) => {
              const isSame = item.mode === "same-machine";
              const isWT = item.mode === "cross-machine-worktree";
              return (
                <button
                  key={item.agent}
                  type="button"
                  className={`hp-target${selected === item.agent ? " on" : ""}${item.limited ? " limited" : ""}`}
                  onClick={() => setSelected(item.agent)}
                  data-testid={`handoff-target-${item.agent}`}
                >
                  <div className="hp-target-top">
                    {item.machine ? <LaptopIcon size={12} /> : <TerminalIcon size={12} />}
                    <b>{item.agent}</b>
                    <span className="hp-host">{item.machine || t("This Mac")}</span>
                    {item.limited ? (
                      <span className="hp-lim">{t("Rate limited")}</span>
                    ) : item.recommended ? (
                      <span className="hp-rec">{t("Recommended")}</span>
                    ) : null}
                  </div>
                  <div className={`hp-mode${isSame ? " same" : isWT ? " wt" : ""}`}>
                    {isSame ? (
                      <span>{t("Same machine · shared workspace")}</span>
                    ) : isWT ? (
                      <>
                        <GitBranchIcon size={11} />
                        <span>{t("Sync diff → local worktree")}</span>
                      </>
                    ) : (
                      <span>{t("Carry conversation context")}</span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {activeTarget?.mode === "cross-machine-worktree" && (
            <label className="hp-sync">
              <input
                type="checkbox"
                checked={syncDiff}
                onChange={(e) => setSyncDiff(e.target.checked)}
              />
              <span>
                {t("Sync uncommitted git diff & untracked files to a new isolated worktree on this Mac")}
              </span>
            </label>
          )}

          <input
            className="hp-note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={t("Optional instruction for {agent}…", { agent: selected || "agent" })}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void runHandoff();
              }
            }}
          />

          <div className="hp-foot">
            <button type="button" className="hp-btn" onClick={onClose} disabled={busy}>
              {t("Cancel")}
            </button>
            <button
              type="button"
              className="hp-btn pri"
              disabled={!selected || busy}
              onClick={() => void runHandoff()}
              data-testid="handoff-submit-btn"
            >
              <ArrowRightLeftIcon size={12} />
              {busy ? t("Handing off…") : t("Hand off & continue")}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
