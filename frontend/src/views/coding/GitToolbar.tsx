import React, { useEffect, useRef, useState } from "react";
import {
  AlertCircleIcon,
  ArrowLeftRightIcon,
  ArrowUpIcon,
  CheckCircle2Icon,
  CheckIcon,
  ChevronDownIcon,
  ClipboardCheckIcon,
  ExternalLinkIcon,
  FileDiffIcon,
  GitBranchIcon,
  GitCommitHorizontalIcon,
  GitMergeIcon,
  GitPullRequestIcon,
  GlobeIcon,
  Loader2Icon,
  PlusIcon,
  ShieldCheckIcon,
  SparklesIcon,
  TerminalIcon,
  Trash2Icon,
  ZapIcon,
} from "lucide-react";
import {
  CodingGitBranches,
  CodingGitCheckout,
  CodingGitCommit,
  CodingGitCreatePR,
  CodingGitDraftCommit,
  CodingGitPush,
  CodingOpenIn,
  CodingWorktreeMerge,
  CodingWorktreeRemove,
  HandoffCodingSession,
  StartImplementReview,
} from "../../../wailsjs/go/app/App";
import { useI18n } from "../../lib/i18n";
import { openExternal } from "../../lib/openExternal";
import { toast } from "../../lib/toasts";
import type { ReviewRec } from "../DebateParts";
import {
  CLIRunItem,
  CodingGitBranchItem,
  CodingGitSnapshotItem,
  CodingOpenTargetItem,
  CodingThread,
  formatCost,
  partsOf,
  shortPath,
} from "./types";

type PopKind = "" | "branch" | "commit" | "pr" | "open" | "handoff" | "review";

export function GitToolbar({
  thread,
  git,
  choices,
  openTargets,
  diffOpen,
  termOpen,
  commitTrigger,
  onToggleDiff,
  onToggleTerm,
  onGitChanged,
  onReviewStarted,
  onHandoffDone,
  onWorktreeRemoved,
}: {
  thread: CodingThread;
  git: CodingGitSnapshotItem | null;
  choices: string[];
  openTargets: CodingOpenTargetItem[];
  diffOpen: boolean;
  termOpen: boolean;
  commitTrigger: number;
  onToggleDiff: () => void;
  onToggleTerm: () => void;
  onGitChanged: () => void;
  onReviewStarted: (r: ReviewRec) => void;
  onHandoffDone: (r: CLIRunItem) => void;
  onWorktreeRemoved: () => void;
}) {
  const { t } = useI18n();
  const [pop, setPop] = useState<PopKind>("");
  const barRef = useRef<HTMLDivElement>(null);

  // Branch popover state
  const [branches, setBranches] = useState<CodingGitBranchItem[]>([]);
  const [newBranch, setNewBranch] = useState("");
  const [branchBusy, setBranchBusy] = useState(false);

  // Commit popover state
  const [commitMsg, setCommitMsg] = useState("");
  const [stageAll, setStageAll] = useState(true);
  const [commitBusy, setCommitBusy] = useState(false);
  const [draftBusy, setDraftBusy] = useState(false);

  // Push / PR state
  const [pushBusy, setPushBusy] = useState(false);
  const [prTitle, setPrTitle] = useState("");
  const [prBody, setPrBody] = useState("");
  const [prBase, setPrBase] = useState("");
  const [prDraft, setPrDraft] = useState(false);
  const [prBusy, setPrBusy] = useState(false);

  // Handoff state
  const localChoices = choices.filter((c) => !c.includes("."));
  const otherAgents = localChoices.filter((c) => c !== thread.agent);
  const [handoffAgent, setHandoffAgent] = useState("");
  const [handoffNote, setHandoffNote] = useState("");
  const [handoffBusy, setHandoffBusy] = useState(false);

  // Cross-review state
  const [reviewer, setReviewer] = useState("");
  const [reviewCycles, setReviewCycles] = useState(2);
  const [reviewBusy, setReviewBusy] = useState(false);

  // Live listening dev server ports for this worktree/cwd.
  const [ports, setPorts] = useState<number[]>([]);

  const cwd = thread.latest.cwd;
  const { cli, host } = partsOf(thread.agent);
  const running = thread.latest.state === "running";
  const totalCost = thread.runs.reduce((n, r) => n + (r.costUsd ?? 0), 0);
  const isLocal = !host;
  const isGit = Boolean(isLocal && git?.isGit);
  const fileCount = git?.files?.length ?? 0;

  useEffect(() => {
    if (!isLocal || !cwd) {
      setPorts([]);
      return;
    }
    let alive = true;
    const poll = () => {
      const fn = (window as any)?.go?.app?.App?.CodingListeningPorts;
      if (typeof fn !== "function") return;
      Promise.resolve(fn(cwd))
        .then((list: number[]) => {
          if (alive) setPorts(Array.isArray(list) ? list : []);
        })
        .catch(() => {});
    };
    poll();
    const timer = window.setInterval(poll, 10000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [isLocal, cwd]);

  useEffect(() => {
    if (!handoffAgent && otherAgents[0]) setHandoffAgent(otherAgents[0]);
    if (!reviewer && otherAgents[0]) setReviewer(otherAgents[0]);
  }, [otherAgents.join(" "), handoffAgent, reviewer]);

  // Open Commit popover when triggered via ⌘K Command Palette.
  useEffect(() => {
    if (commitTrigger > 0 && isGit) {
      openCommitPopover();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [commitTrigger]);

  // Close popovers on outside click or Escape.
  useEffect(() => {
    if (!pop) return;
    const onDown = (e: MouseEvent) => {
      if (barRef.current && !barRef.current.contains(e.target as Node)) {
        setPop("");
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPop("");
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [pop]);

  const togglePop = (next: PopKind) => setPop((cur) => (cur === next ? "" : next));

  const openBranchPopover = () => {
    if (pop === "branch") {
      setPop("");
      return;
    }
    setPop("branch");
    CodingGitBranches(cwd)
      .then((list) => setBranches((list ?? []) as unknown as CodingGitBranchItem[]))
      .catch(() => setBranches([]));
  };

  const openCommitPopover = () => {
    if (pop === "commit") {
      setPop("");
      return;
    }
    setPop("commit");
    if (!commitMsg.trim() && fileCount > 0) {
      setDraftBusy(true);
      CodingGitDraftCommit(cwd)
        .then((msg) => setCommitMsg(msg || ""))
        .catch(() => {})
        .finally(() => setDraftBusy(false));
    }
  };

  const openPRPopover = () => {
    if (git?.pr?.url) {
      openExternal(git.pr.url);
      return;
    }
    if (pop === "pr") {
      setPop("");
      return;
    }
    setPop("pr");
    if (!prTitle.trim()) {
      setPrTitle(git?.headSubject || git?.branch || "");
    }
  };

  const doCheckout = async (branch: string, create: boolean) => {
    if (!branch.trim() || branchBusy) return;
    setBranchBusy(true);
    try {
      await CodingGitCheckout(cwd, branch.trim(), create, "");
      setNewBranch("");
      setPop("");
      toast.success(create ? t("Created branch {b}", { b: branch.trim() }) : t("Switched to {b}", { b: branch.trim() }));
      onGitChanged();
    } catch (e) {
      toast.error(String(e instanceof Error ? e.message : e));
    } finally {
      setBranchBusy(false);
    }
  };

  const doMergeWorktree = async (removeAfter: boolean) => {
    if (branchBusy) return;
    setBranchBusy(true);
    try {
      await CodingWorktreeMerge(cwd, "", removeAfter);
      setPop("");
      toast.success(removeAfter ? t("Merged worktree and cleaned up") : t("Merged worktree into main branch"));
      onGitChanged();
      if (removeAfter) onWorktreeRemoved();
    } catch (e) {
      toast.error(String(e instanceof Error ? e.message : e));
    } finally {
      setBranchBusy(false);
    }
  };

  const doRemoveWorktree = async () => {
    if (branchBusy) return;
    setBranchBusy(true);
    try {
      await CodingWorktreeRemove(cwd, true);
      setPop("");
      toast.success(t("Removed worktree"));
      onWorktreeRemoved();
    } catch (e) {
      toast.error(String(e instanceof Error ? e.message : e));
    } finally {
      setBranchBusy(false);
    }
  };

  const doDraftCommit = async () => {
    setDraftBusy(true);
    try {
      const msg = await CodingGitDraftCommit(cwd);
      setCommitMsg(msg);
    } catch (e) {
      toast.error(String(e instanceof Error ? e.message : e));
    } finally {
      setDraftBusy(false);
    }
  };

  const doCommit = async (push: boolean) => {
    if (!commitMsg.trim() || commitBusy) return;
    setCommitBusy(true);
    try {
      const res = await CodingGitCommit(cwd, commitMsg.trim(), stageAll, push);
      setCommitMsg("");
      setPop("");
      toast.success(
        res.pushed
          ? t("Committed {sha} & pushed", { sha: res.sha })
          : t("Committed {sha}", { sha: res.sha }),
      );
      onGitChanged();
    } catch (e) {
      toast.error(String(e instanceof Error ? e.message : e));
    } finally {
      setCommitBusy(false);
    }
  };

  const doPush = async () => {
    if (pushBusy) return;
    setPushBusy(true);
    try {
      await CodingGitPush(cwd);
      toast.success(t("Pushed {branch}", { branch: git?.branch || "branch" }));
      onGitChanged();
    } catch (e) {
      toast.error(String(e instanceof Error ? e.message : e));
    } finally {
      setPushBusy(false);
    }
  };

  const doCreatePR = async () => {
    if (!prTitle.trim() || prBusy) return;
    setPrBusy(true);
    try {
      const pr = await CodingGitCreatePR(cwd, prTitle.trim(), prBody.trim(), prBase.trim(), prDraft);
      setPop("");
      toast.success(pr.number ? t("Created PR #{n}", { n: pr.number }) : t("Created Pull Request"));
      onGitChanged();
      if (pr.url) openExternal(pr.url);
    } catch (e) {
      toast.error(String(e instanceof Error ? e.message : e));
    } finally {
      setPrBusy(false);
    }
  };

  const doHandoff = async () => {
    if (!handoffAgent || handoffBusy) return;
    setHandoffBusy(true);
    try {
      const res: any = await HandoffCodingSession({
        sourceId: "cli:" + thread.id,
        sourceAgent: thread.latest.agent,
        targetAgent: handoffAgent,
        targetModel: "",
        instruction: handoffNote.trim(),
        syncDiff: true,
        ask: thread.latest.ask,
      });
      setHandoffNote("");
      setPop("");
      toast.success(
        res?.syncNote
          ? `${t("Handed off to {agent}", { agent: handoffAgent })} · ${res.syncNote}`
          : t("Handed off to {agent}", { agent: handoffAgent }),
      );
      if (res?.run) onHandoffDone(res.run as CLIRunItem);
    } catch (e) {
      toast.error(String(e instanceof Error ? e.message : e));
    } finally {
      setHandoffBusy(false);
    }
  };

  const doReview = async () => {
    if (!reviewer || reviewBusy) return;
    setReviewBusy(true);
    try {
      const rv = (await StartImplementReview({
        fromRun: thread.runs[0].id,
        reviewer,
        cycles: reviewCycles,
        cwd: "",
        prompt: "",
        implementer: "",
        debate: "",
      } as any)) as unknown as ReviewRec;
      setPop("");
      onReviewStarted(rv);
    } catch (e) {
      toast.error(String(e instanceof Error ? e.message : e));
    } finally {
      setReviewBusy(false);
    }
  };

  const canReview =
    isLocal &&
    !running &&
    !thread.runs[0].readOnly &&
    thread.runs[0].origin !== "review" &&
    thread.runs[0].origin !== "debate" &&
    otherAgents.length > 0;

  return (
    <header className="cd-thread-h" ref={barRef} data-testid="coding-git-toolbar">
      {/* Left identity + agent handoff + access mode */}
      <div className="cd-th-left">
        <div className="cd-pop-wrap">
          <button
            type="button"
            className="cd-th-agent"
            onClick={() => isLocal && otherAgents.length > 0 && !running && togglePop("handoff")}
            title={isLocal && otherAgents.length > 0 ? t("Switch / hand off to another agent") : undefined}
          >
            <TerminalIcon size={13} />
            <b>{cli}</b>
            {host && <span>· {host}</span>}
            {isLocal && otherAgents.length > 0 && !running && <ChevronDownIcon size={12} />}
          </button>
          {pop === "handoff" && (
            <div className="cd-pop" data-testid="coding-handoff-popover">
              <div className="cd-pop-title">
                <ArrowLeftRightIcon size={13} /> {t("Hand off thread to another agent")}
              </div>
              <p className="cd-pop-sub">
                {t("Carries recent turns & git status into the new agent in this same workspace.")}
              </p>
              <select
                className="cd-pop-sel"
                value={handoffAgent}
                onChange={(e) => setHandoffAgent(e.target.value)}
              >
                {otherAgents.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
              <textarea
                rows={2}
                className="cd-pop-ta"
                value={handoffNote}
                onChange={(e) => setHandoffNote(e.target.value)}
                placeholder={t("Optional instruction for the next agent…")}
              />
              <div className="cd-pop-foot">
                <button type="button" className="cd-pop-pri" disabled={handoffBusy} onClick={() => void doHandoff()}>
                  {t("Hand off")}
                </button>
              </div>
            </div>
          )}
        </div>

        <span
          className={`cd-th-mode${thread.latest.ask ? " supervised" : " yolo"}`}
          title={thread.latest.ask ? t("Supervised mode") : t("Full Access mode")}
        >
          {thread.latest.ask ? <ShieldCheckIcon size={11} /> : <ZapIcon size={11} />}
          {thread.latest.ask ? t("Ask") : t("Auto")}
        </span>

        {isGit ? (
          <div className="cd-pop-wrap">
            <button
              type="button"
              className={`cd-th-branch${git?.isWorktree ? " wt" : ""}`}
              onClick={openBranchPopover}
              title={cwd}
              data-testid="coding-branch-btn"
            >
              <GitBranchIcon size={12} />
              <span>{git?.branch || "HEAD"}</span>
              {git?.isWorktree && <em className="cd-wt-tag">WT</em>}
              {(git?.ahead ?? 0) > 0 && <em className="cd-ab">↑{git!.ahead}</em>}
              {(git?.behind ?? 0) > 0 && <em className="cd-ab">↓{git!.behind}</em>}
              <ChevronDownIcon size={11} />
            </button>
            {pop === "branch" && (
              <div className="cd-pop wide" data-testid="coding-branch-popover">
                <div className="cd-pop-title">
                  <GitBranchIcon size={13} /> {git?.isWorktree ? t("Worktree branch") : t("Switch branch")}
                </div>
                <div className="cd-pop-path" title={cwd}>
                  {shortPath(cwd)}
                </div>

                {git?.isWorktree && (
                  <div className="cd-wt-box">
                    <button
                      type="button"
                      className="cd-pop-pri sm"
                      disabled={branchBusy || fileCount > 0}
                      title={fileCount > 0 ? t("Commit or discard worktree changes first") : undefined}
                      onClick={() => void doMergeWorktree(true)}
                    >
                      <GitMergeIcon size={12} /> {t("Merge & clean up")}
                    </button>
                    <button
                      type="button"
                      className="cd-pop-sec sm"
                      disabled={branchBusy || fileCount > 0}
                      onClick={() => void doMergeWorktree(false)}
                    >
                      {t("Merge only")}
                    </button>
                    <button
                      type="button"
                      className="cd-pop-danger sm"
                      disabled={branchBusy}
                      onClick={() => void doRemoveWorktree()}
                    >
                      <Trash2Icon size={12} />
                    </button>
                  </div>
                )}

                {!git?.isWorktree && (
                  <>
                    <div className="cd-pop-row">
                      <input
                        className="cd-pop-in"
                        value={newBranch}
                        onChange={(e) => setNewBranch(e.target.value)}
                        placeholder={t("New branch name…")}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") void doCheckout(newBranch, true);
                        }}
                      />
                      <button
                        type="button"
                        className="cd-pop-pri sm"
                        disabled={!newBranch.trim() || branchBusy}
                        onClick={() => void doCheckout(newBranch, true)}
                      >
                        <PlusIcon size={12} /> {t("Create")}
                      </button>
                    </div>
                    <div className="cd-br-list">
                      {branches.map((b) => (
                        <button
                          key={b.name}
                          type="button"
                          className={`cd-br-item${b.current ? " cur" : ""}`}
                          disabled={branchBusy || b.current}
                          onClick={() => void doCheckout(b.name, false)}
                        >
                          <span className="cd-br-name">
                            {b.current ? <CheckIcon size={12} /> : <GitBranchIcon size={11} />}
                            {b.name}
                          </span>
                          <small>{b.updatedAt}</small>
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        ) : (
          <span className="cd-path" title={cwd}>
            {shortPath(cwd)}
          </span>
        )}
      </div>

      {/* Right Git + Review + Open-in + Terminal toolbar */}
      <div className="cd-th-right">
        {totalCost > 0 && <span className="cd-meta">{formatCost(totalCost)}</span>}

        {isGit && (
          <>
            <button
              type="button"
              className={`cd-tb-btn diff${diffOpen ? " on" : ""}`}
              onClick={onToggleDiff}
              title={`${t("Diff Inspector")} (⌘⇧D)`}
              data-testid="coding-diff-toggle"
            >
              <FileDiffIcon size={13} />
              {fileCount > 0 ? (
                <>
                  <span>{fileCount}</span>
                  {(git?.totalAdd ?? 0) > 0 && <em className="add">+{git!.totalAdd}</em>}
                  {(git?.totalDel ?? 0) > 0 && <em className="del">−{git!.totalDel}</em>}
                </>
              ) : (
                <span>{t("Diff")}</span>
              )}
            </button>

            <div className="cd-pop-wrap">
              <button
                type="button"
                className={`cd-tb-btn${pop === "commit" ? " on" : ""}`}
                disabled={fileCount === 0}
                onClick={openCommitPopover}
                title={fileCount === 0 ? t("No uncommitted changes") : t("Commit changes")}
                data-testid="coding-commit-btn"
              >
                <GitCommitHorizontalIcon size={13} />
                <span>{t("Commit")}</span>
              </button>
              {pop === "commit" && (
                <div className="cd-pop wide right" data-testid="coding-commit-popover">
                  <div className="cd-pop-title">
                    <GitCommitHorizontalIcon size={13} /> {t("Commit changes")}
                    <button
                      type="button"
                      className="cd-pop-link"
                      disabled={draftBusy}
                      onClick={() => void doDraftCommit()}
                    >
                      <SparklesIcon size={11} /> {draftBusy ? t("Drafting…") : t("Auto-draft")}
                    </button>
                  </div>
                  <textarea
                    rows={3}
                    className="cd-pop-ta"
                    value={commitMsg}
                    onChange={(e) => setCommitMsg(e.target.value)}
                    placeholder={t("Commit message…")}
                    autoFocus
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                        e.preventDefault();
                        void doCommit(false);
                      }
                    }}
                  />
                  <label className="cd-pop-check">
                    <input type="checkbox" checked={stageAll} onChange={(e) => setStageAll(e.target.checked)} />
                    <span>{t("Stage all modified & untracked files")}</span>
                  </label>
                  <div className="cd-pop-foot">
                    <button
                      type="button"
                      className="cd-pop-sec"
                      disabled={!commitMsg.trim() || commitBusy}
                      onClick={() => void doCommit(false)}
                    >
                      {t("Commit")}
                    </button>
                    <button
                      type="button"
                      className="cd-pop-pri"
                      disabled={!commitMsg.trim() || commitBusy}
                      onClick={() => void doCommit(true)}
                    >
                      {t("Commit & Push")}
                    </button>
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              className="cd-tb-btn"
              disabled={pushBusy}
              onClick={() => void doPush()}
              title={t("Push current branch")}
              data-testid="coding-push-btn"
            >
              <ArrowUpIcon size={13} />
              <span>{t("Push")}</span>
              {(git?.ahead ?? 0) > 0 && <em className="cd-pill-n">{git!.ahead}</em>}
            </button>

            {git?.hasGh && (
              <div className="cd-pop-wrap">
                <button
                  type="button"
                  className={`cd-tb-btn${git.pr ? " pr-live" : ""}${pop === "pr" ? " on" : ""}`}
                  onClick={openPRPopover}
                  title={git.pr ? `${git.pr.title} (${git.pr.state})` : t("Create Pull Request")}
                  data-testid="coding-pr-btn"
                >
                  <GitPullRequestIcon size={13} />
                  <span>{git.pr ? `PR #${git.pr.number}` : t("PR")}</span>
                </button>
                {pop === "pr" && (
                  <div className="cd-pop wide right" data-testid="coding-pr-popover">
                    <div className="cd-pop-title">
                      <GitPullRequestIcon size={13} /> {t("Create Pull Request")}
                    </div>
                    <input
                      className="cd-pop-in"
                      value={prTitle}
                      onChange={(e) => setPrTitle(e.target.value)}
                      placeholder={t("Pull request title")}
                    />
                    <textarea
                      rows={3}
                      className="cd-pop-ta"
                      value={prBody}
                      onChange={(e) => setPrBody(e.target.value)}
                      placeholder={t("Summary / test plan (optional)")}
                    />
                    <div className="cd-pop-row">
                      <input
                        className="cd-pop-in"
                        value={prBase}
                        onChange={(e) => setPrBase(e.target.value)}
                        placeholder={t("Base branch (default repo base)")}
                      />
                      <label className="cd-pop-check inline">
                        <input type="checkbox" checked={prDraft} onChange={(e) => setPrDraft(e.target.checked)} />
                        <span>{t("Draft")}</span>
                      </label>
                    </div>
                    <div className="cd-pop-foot">
                      <button
                        type="button"
                        className="cd-pop-pri"
                        disabled={!prTitle.trim() || prBusy}
                        onClick={() => void doCreatePR()}
                      >
                        {prBusy ? t("Creating…") : t("Push & Create PR")}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {canReview && (
          <div className="cd-pop-wrap">
            <button
              type="button"
              className={`cd-tb-btn${pop === "review" ? " on" : ""}`}
              onClick={() => togglePop("review")}
              title={t("Have another coding agent review and fix this thread's changes")}
              data-testid="coding-review-btn"
            >
              <ClipboardCheckIcon size={13} />
              <span>{t("Review")}</span>
            </button>
            {pop === "review" && (
              <div className="cd-pop right" data-testid="coding-review-popover">
                <div className="cd-pop-title">
                  <ClipboardCheckIcon size={13} /> {t("Cross-agent review")}
                </div>
                <label className="cd-pop-lbl">
                  <span>{t("Reviewer")}</span>
                  <select className="cd-pop-sel" value={reviewer} onChange={(e) => setReviewer(e.target.value)}>
                    {otherAgents.map((a) => (
                      <option key={a} value={a}>
                        {a}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="cd-pop-lbl">
                  <span>{t("Auto-fix cycles")}</span>
                  <select
                    className="cd-pop-sel"
                    value={reviewCycles}
                    onChange={(e) => setReviewCycles(Number(e.target.value))}
                  >
                    {[0, 1, 2, 3].map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="cd-pop-foot">
                  <button type="button" className="cd-pop-pri" disabled={reviewBusy} onClick={() => void doReview()}>
                    {t("Start review")}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {isLocal && openTargets.length > 0 && (
          <div className="cd-pop-wrap">
            <button
              type="button"
              className={`cd-tb-btn${pop === "open" ? " on" : ""}`}
              onClick={() => togglePop("open")}
              title={t("Open workspace in editor or terminal")}
              data-testid="coding-open-in-btn"
            >
              <ExternalLinkIcon size={13} />
              <span>{t("Open")}</span>
            </button>
            {pop === "open" && (
              <div className="cd-pop right compact" data-testid="coding-open-in-popover">
                {openTargets.map((target) => (
                  <button
                    key={target.id}
                    type="button"
                    className="cd-open-item"
                    onClick={() => {
                      setPop("");
                      void CodingOpenIn(cwd, target.id).catch((e) => toast.error(String(e)));
                    }}
                  >
                    <span>{target.label}</span>
                    <small>{target.kind}</small>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {isLocal && (
          <button
            type="button"
            className={`cd-tb-btn icon-only${termOpen ? " on" : ""}`}
            onClick={onToggleTerm}
            title={`${t("Terminal")} (⌘J)`}
            aria-label={t("Terminal")}
            data-testid="coding-term-toggle"
          >
            <TerminalIcon size={14} />
          </button>
        )}
      </div>
      {(isGit || ports.length > 0 || thread.latest.state) && (
        <div className="cd-delivery-bar" data-testid="coding-delivery-bar">
          {isGit && (
            <span className="cd-del-chip">
              <GitBranchIcon size={11} />
              <span>{git?.branch || "HEAD"}</span>
              {Boolean(git?.ahead) && <em className="up">↑{git?.ahead}</em>}
              {Boolean(git?.behind) && <em className="dn">↓{git?.behind}</em>}
            </span>
          )}
          {isGit && (
            <button type="button" className="cd-del-chip clickable" onClick={onToggleDiff}>
              {fileCount > 0 ? (
                <>
                  {Boolean(git?.totalAdd) && <em className="add">+{git?.totalAdd}</em>}
                  {Boolean(git?.totalDel) && <em className="del">−{git?.totalDel}</em>}
                  <span>{fileCount} {fileCount === 1 ? t("file") : t("files")}</span>
                </>
              ) : (
                <span>{t("Clean tree")}</span>
              )}
            </button>
          )}
          <span className={`cd-del-chip st-${thread.latest.state}`}>
            {running ? (
              <>
                <Loader2Icon size={11} className="spin" />
                <span>{t("Running…")}</span>
              </>
            ) : thread.latest.state === "error" ? (
              <>
                <AlertCircleIcon size={11} />
                <span>{t("Failed")}</span>
              </>
            ) : (
              <>
                <CheckCircle2Icon size={11} />
                <span>{t("Ready")}</span>
              </>
            )}
          </span>
          {ports.slice(0, 4).map((port) => (
            <button
              key={port}
              type="button"
              className="cd-del-chip port clickable"
              onClick={() => openExternal(`http://127.0.0.1:${port}`)}
              title={t("Open local preview on port {p}", { p: port })}
            >
              <GlobeIcon size={11} />
              <span>:{port}</span>
            </button>
          ))}
        </div>
      )}
    </header>
  );
}
