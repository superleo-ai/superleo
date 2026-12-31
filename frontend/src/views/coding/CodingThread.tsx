import React, { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  AlertTriangleIcon,
  ArrowRightLeftIcon,
  BrainIcon,
  ChevronRightIcon,
  ClockIcon,
  FileCode2Icon,
  ListPlusIcon,
  SquareIcon,
  TerminalIcon,
  XIcon,
} from "lucide-react";
import { CancelCLIRun, FollowUpCLIRun } from "../../../wailsjs/go/app/App";
import { mdComponents } from "../../components/Transcript";
import BrowserCard from "../../components/BrowserCard";
import HandoffPanel from "../../components/HandoffPanel";
import { BrowserCall, browserOp } from "../../lib/browser";
import { parseTime } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import { toast } from "../../lib/toasts";
import { ReviewTrack, type ReviewRec } from "../DebateParts";
import { CodingComposer } from "./CodingComposer";
import { GitToolbar } from "./GitToolbar";
import {
  CLIRunEv,
  CLIRunItem,
  CodingGitSnapshotItem,
  CodingOpenTargetItem,
  CodingThread,
  formatCost,
  formatTokens,
  partsOf,
} from "./types";

export interface LiveStreamState {
  text: string;
  thought: string;
}

export function CodingThreadView({
  thread,
  events,
  liveStream,
  choices,
  reviews,
  git,
  openTargets,
  diffOpen,
  termOpen,
  draftInput,
  onDraftChange,
  composerRef,
  commitTrigger,
  onToggleDiff,
  onToggleTerm,
  onGitChanged,
  onReview,
  onReviewDetail,
  onRun,
  onHandoffDone,
  onWorktreeRemoved,
}: {
  thread: CodingThread;
  events: Record<string, CLIRunEv[]>;
  liveStream?: LiveStreamState;
  choices: string[];
  reviews: ReviewRec[];
  git: CodingGitSnapshotItem | null;
  openTargets: CodingOpenTargetItem[];
  diffOpen: boolean;
  termOpen: boolean;
  draftInput: string;
  onDraftChange: (v: string) => void;
  composerRef: React.RefObject<HTMLTextAreaElement | null>;
  commitTrigger: number;
  onToggleDiff: () => void;
  onToggleTerm: () => void;
  onGitChanged: () => void;
  onReview: (r: ReviewRec) => void;
  onReviewDetail: (r: ReviewRec) => void;
  onRun: (id: string) => void;
  onHandoffDone: (r: CLIRunItem) => void;
  onWorktreeRemoved: () => void;
}) {
  const { t } = useI18n();
  const [sending, setSending] = useState(false);
  const [queue, setQueue] = useState<string[]>([]);
  const [handoffOpen, setHandoffOpen] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const prevState = useRef(thread.latest.state);

  const running = thread.latest.state === "running";
  const rateLimited =
    !running &&
    /rate.?limit|5-hour limit|usage_limit_reached|weekly limit|HTTP 429/i.test(
      `${thread.latest.error || ""} ${thread.latest.summary || ""}`,
    );
  const { cli, host } = partsOf(thread.agent);
  const count = thread.runs.reduce((n, r) => n + (events[r.id]?.length ?? 0), 0);
  const mine = reviews.filter((r) => !!r.fromRun && thread.runs.some((x) => x.id === r.fromRun));

  // Auto-scroll when new events or streaming deltas arrive (if user hasn't scrolled up).
  useEffect(() => {
    if (stick.current) {
      end.current?.scrollIntoView({ block: "end" });
    }
  }, [count, liveStream?.text?.length, liveStream?.thought?.length, thread.id]);

  // Refresh git status and auto-dispatch next queued prompt when a turn finishes.
  useEffect(() => {
    const wasRunning = prevState.current === "running";
    prevState.current = thread.latest.state;
    if (wasRunning && !running) {
      onGitChanged();
      if (queue.length > 0 && thread.latest.state === "done") {
        const [nextPrompt, ...rest] = queue;
        setQueue(rest);
        void FollowUpCLIRun(thread.latest.id, nextPrompt).catch((e) => {
          toast.error(String(e));
        });
      }
    }
  }, [running, thread.latest.state, thread.latest.id, queue, onGitChanged]);

  const sendOrQueue = async () => {
    const prompt = draftInput.trim();
    if (!prompt || sending) return;
    if (running) {
      setQueue((prev) => [...prev, prompt]);
      onDraftChange("");
      toast.success(t("Queued for after current turn"));
      return;
    }
    setSending(true);
    try {
      await FollowUpCLIRun(thread.latest.id, prompt);
      onDraftChange("");
      stick.current = true;
    } catch (e) {
      toast.error(String(e instanceof Error ? e.message : e));
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="cd-thread" data-testid="coding-thread-view">
      <GitToolbar
        thread={thread}
        git={git}
        choices={choices}
        openTargets={openTargets}
        diffOpen={diffOpen}
        termOpen={termOpen}
        commitTrigger={commitTrigger}
        onToggleDiff={onToggleDiff}
        onToggleTerm={onToggleTerm}
        onGitChanged={onGitChanged}
        onReviewStarted={onReview}
        onHandoffDone={onHandoffDone}
        onWorktreeRemoved={onWorktreeRemoved}
      />

      <div
        className="cd-log"
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}
      >
        <div className="cd-log-in">
          {thread.runs.map((r, idx) => (
            <RunBlock
              key={r.id}
              run={r}
              events={events[r.id] ?? []}
              live={idx === thread.runs.length - 1 && r.state === "running" ? liveStream : undefined}
            />
          ))}
          {mine.map((r) => (
            <ReviewTrack key={r.id} review={r} onDetail={onReviewDetail} onRun={onRun} />
          ))}
          <div ref={end} />
        </div>
      </div>

      <div className="cd-follow">
        {rateLimited && (
          <div className="cd-rl-recover" data-testid="coding-ratelimit-recover">
            <span>
              <AlertTriangleIcon size={13} style={{ verticalAlign: "-2px", marginRight: 6 }} />
              {t("{agent} hit a rate limit. Hand off this thread to another coding agent?", { agent: thread.latest.agent })}
            </span>
            <button type="button" className="hp-btn pri" onClick={() => setHandoffOpen((v) => !v)}>
              <ArrowRightLeftIcon size={12} /> {t("Hand off session")}
            </button>
          </div>
        )}
        {handoffOpen && (
          <div style={{ marginBottom: 8 }}>
            <HandoffPanel
              sourceId={"cli:" + thread.id}
              sourceAgent={thread.latest.agent}
              onClose={() => setHandoffOpen(false)}
              onDone={(res) => {
                setHandoffOpen(false);
                if (res.run) onHandoffDone(res.run as CLIRunItem);
              }}
            />
          </div>
        )}
        {queue.length > 0 && (
          <div className="cd-queue" data-testid="coding-prompt-queue">
            <span className="cd-queue-lbl">
              <ClockIcon size={11} /> {t("Queued ({n})", { n: queue.length })}
            </span>
            {queue.map((q, i) => (
              <span key={i} className="cd-queue-pill">
                <span>{q}</span>
                <button
                  type="button"
                  onClick={() => setQueue((prev) => prev.filter((_, idx) => idx !== i))}
                  aria-label={t("Remove queued prompt")}
                >
                  <XIcon size={11} />
                </button>
              </span>
            ))}
          </div>
        )}

        <CodingComposer
          boxRef={composerRef}
          value={draftInput}
          onChange={onDraftChange}
          cwd={host ? "" : thread.latest.cwd}
          placeholder={
            running
              ? t("Queue follow-up for {cli}… (sends when current turn finishes)", { cli })
              : t("Continue with {cli}… Type @ to mention project files", { cli })
          }
          onSend={() => void sendOrQueue()}
          sendable={!sending && !!draftInput.trim()}
          sendLabel={running ? t("Queue") : t("Send")}
          action={
            running ? (
              <span className="cd-run-actions">
                {draftInput.trim() && (
                  <button
                    type="button"
                    className="cd-queue-btn"
                    onClick={() => void sendOrQueue()}
                    title={t("Queue follow-up")}
                  >
                    <ListPlusIcon size={14} />
                  </button>
                )}
                <button
                  type="button"
                  className="cd-send stop"
                  onClick={() => CancelCLIRun(thread.latest.id)}
                  aria-label={t("Stop")}
                  title={t("Stop")}
                >
                  <SquareIcon size={12} fill="currentColor" />
                </button>
              </span>
            ) : undefined
          }
        />
      </div>
    </div>
  );
}

function RunBlock({
  run,
  events,
  live,
}: {
  run: CLIRunItem;
  events: CLIRunEv[];
  live?: LiveStreamState;
}) {
  const { t } = useI18n();
  const results = new Map<string, CLIRunEv>();
  for (const e of events) if (e.kind === "result" && e.callId) results.set(e.callId, e);
  const shown = events.filter(
    (e) => !(e.kind === "result" && e.callId && events.some((c) => c.kind === "tool" && c.callId === e.callId)),
  );
  const secs = run.ended ? (+(parseTime(run.ended) ?? 0) - +(parseTime(run.started) ?? 0)) / 1000 : 0;
  const totalTokens = (run.in ?? 0) + (run.out ?? 0);

  return (
    <div className="agents-run">
      <div className="agents-you">
        <span className="cd-turn-who">{partsOf(run.agent).cli}</span>
        <div>{run.prompt}</div>
      </div>

      {withBrowserCards(shown, results, run.state === "running", run.id).map((e) =>
        isCard(e) ? (
          <BrowserCard key={`bw-${e.seq}`} turnKey={e.key} calls={e.calls} running={e.running} live={e.running} />
        ) : e.kind === "tool" ? (
          <SmartToolStep key={e.seq} call={e} result={e.callId ? results.get(e.callId) : undefined} />
        ) : e.kind === "text" ? (
          <div key={e.seq} className="agents-text md">
            <ReactMarkdown remarkPlugins={[remarkGfm]} components={mdComponents}>
              {e.text ?? ""}
            </ReactMarkdown>
          </div>
        ) : e.kind === "note" ? (
          <div key={e.seq} className={`agents-note${e.failed ? " bad" : ""}`}>
            {e.tool && <b>{e.tool}</b>} {e.text}
          </div>
        ) : e.kind === "error" ? (
          <div key={e.seq} className="agents-note bad">
            {e.text}
          </div>
        ) : (
          <SmartToolStep key={e.seq} call={{ ...e, kind: "tool", detail: "" } as CLIRunEv} result={e} />
        ),
      )}

      {/* Live streaming thinking & markdown deltas */}
      {live?.thought && (
        <details className="cd-thought" open>
          <summary>
            <BrainIcon size={12} /> {t("Thinking")}
          </summary>
          <pre>{live.thought}</pre>
        </details>
      )}
      {live?.text && (
        <div className="agents-text md cd-streaming">
          <ReactMarkdown remarkPlugins={[remarkGfm]} components={mdComponents}>
            {live.text}
          </ReactMarkdown>
        </div>
      )}

      <div className={`agents-end ${run.state}`}>
        {run.state === "running" ? (
          <>
            <span className="spinner" style={{ borderTopColor: "var(--accent)" }} /> {t("working")}
          </>
        ) : (
          <>
            {run.state}
            {secs > 0 && ` · ${secs.toFixed(1)}s`}
            {` · ${run.tools} ${t("tools")}`}
            {totalTokens > 0 && ` · ${formatTokens(totalTokens)} tok`}
            {run.costUsd > 0 && ` · ${formatCost(run.costUsd)}`}
            {run.error && ` · ${run.error}`}
          </>
        )}
      </div>
    </div>
  );
}

type BrowserItem = { kind: "browser"; seq: number; key: string; calls: BrowserCall[]; running: boolean };
const isCard = (e: CLIRunEv | BrowserItem): e is BrowserItem => e.kind === "browser";

function withBrowserCards(
  evs: CLIRunEv[],
  results: Map<string, CLIRunEv>,
  running: boolean,
  key: string,
): (CLIRunEv | BrowserItem)[] {
  const out: (CLIRunEv | BrowserItem)[] = [];
  let card: BrowserItem | null = null;
  evs.forEach((e, i) => {
    if (e.kind === "you") card = null;
    const op = e.kind === "tool" ? browserOp(e.tool) : "";
    if (!op) {
      out.push(e);
      return;
    }
    const r = e.callId ? results.get(e.callId) : undefined;
    const call: BrowserCall = {
      id: String(e.seq),
      op,
      args: {},
      detail: e.detail,
      status: r ? (r.failed ? "fail" : "ok") : running ? "running" : "ok",
    };
    if (!card) {
      card = { kind: "browser", seq: e.seq, key: `${key}:${e.seq}`, calls: [], running: false };
      out.push(card);
    }
    card.calls.push(call);
    card.running = running && !evs.slice(i + 1).some((x) => x.kind === "you");
  });
  return out;
}

function classifyTool(name?: string): "shell" | "edit" | "read" | "other" {
  const n = (name ?? "").toLowerCase();
  if (n.includes("bash") || n.includes("shell") || n.includes("command") || n.includes("exec")) return "shell";
  if (n.includes("edit") || n.includes("write") || n.includes("patch") || n.includes("replace")) return "edit";
  if (n.includes("read") || n.includes("grep") || n.includes("glob") || n.includes("find") || n.includes("list")) return "read";
  return "other";
}

function looksLikeDiff(text: string): boolean {
  return text.includes("\n@@ ") || text.startsWith("@@ ") || text.includes("\ndiff --git ");
}

export function SmartToolStep({ call, result }: { call: CLIRunEv; result?: CLIRunEv }) {
  const [open, setOpen] = useState(false);
  const out = result?.text ?? "";
  const kind = classifyTool(call.tool);
  const isDiff = out && looksLikeDiff(out);

  return (
    <div className={`agents-tool kind-${kind}${result?.failed ? " bad" : ""}${result ? "" : " live"}`}>
      <button type="button" className="agents-tool-head" onClick={() => setOpen((v) => !v)} disabled={!out}>
        <ChevronRightIcon size={13} className={open ? "rot" : ""} style={{ opacity: out ? 1 : 0.25 }} />
        <span className="agents-tool-ic">
          {kind === "shell" ? <TerminalIcon size={12} /> : kind === "edit" ? <FileCode2Icon size={12} /> : null}
        </span>
        <span className="agents-tool-name">{call.tool}</span>
        <span className="agents-tool-detail">{call.detail}</span>
      </button>
      {open && out && (
        isDiff ? (
          <pre className="agents-tool-out diff">
            {out.split("\n").map((line, i) => (
              <span
                key={i}
                className={
                  line.startsWith("@@")
                    ? "hunk"
                    : line.startsWith("+") && !line.startsWith("+++")
                      ? "add"
                      : line.startsWith("-") && !line.startsWith("---")
                        ? "del"
                        : ""
                }
              >
                {line + "\n"}
              </span>
            ))}
          </pre>
        ) : (
          <pre className="agents-tool-out">{out}</pre>
        )
      )}
    </div>
  );
}
