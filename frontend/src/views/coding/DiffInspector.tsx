import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckIcon,
  Columns2Icon,
  CopyIcon,
  FileCode2Icon,
  MessageSquarePlusIcon,
  MinusIcon,
  PlusIcon,
  RefreshCwIcon,
  Rows2Icon,
  SendIcon,
  Trash2Icon,
  Undo2Icon,
  XIcon,
} from "lucide-react";
import { CodingGitDiff, CodingGitRevert, CodingGitStage } from "../../../wailsjs/go/app/App";
import { useI18n } from "../../lib/i18n";
import { toast } from "../../lib/toasts";
import {
  buildSplitRows,
  CodingGitDiffItem,
  CodingGitFileItem,
  CodingGitSnapshotItem,
  DiffFileSection,
  parseUnifiedDiff,
} from "./types";

type DiffScope = "working" | "staged" | "thread";
type DiffLayout = "unified" | "split";

export interface DiffReviewComment {
  id: string;
  file: string;
  line?: number;
  code: string;
  text: string;
}

export function formatReviewBatch(comments: DiffReviewComment[]): string {
  const header =
    comments.length === 1
      ? "Please address this review comment:"
      : `Please address these ${comments.length} review comments:`;
  const body = comments
    .map((c, i) => {
      const loc = c.line ? `\`${c.file}:L${c.line}\`` : `\`${c.file}\``;
      const code = c.code.trim() ? ` (\`${c.code.trim().slice(0, 72)}\`)` : "";
      return `${i + 1}. ${loc}${code}\n   ${c.text.trim()}`;
    })
    .join("\n\n");
  return `${header}\n\n${body}`;
}

export function DiffInspector({
  cwd,
  baseRef,
  git,
  onGitChanged,
  onCommentToAgent,
  onClose,
}: {
  cwd: string;
  baseRef?: string;
  git: CodingGitSnapshotItem | null;
  onGitChanged: () => void;
  onCommentToAgent: (snippet: string) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [scope, setScope] = useState<DiffScope>("working");
  const [layout, setLayout] = useState<DiffLayout>("unified");
  const [selectedFile, setSelectedFile] = useState<string>("");
  const [diffRes, setDiffRes] = useState<CodingGitDiffItem | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");
  const [confirmRevert, setConfirmRevert] = useState<string>("");
  const [copiedPath, setCopiedPath] = useState<string>("");
  const [comments, setComments] = useState<DiffReviewComment[]>([]);
  const [activeDraft, setActiveDraft] = useState<{ key: string; file: string; line?: number; code: string } | null>(
    null,
  );
  const [draftText, setDraftText] = useState("");

  const loadDiff = useCallback(async () => {
    if (!cwd) return;
    setLoading(true);
    setErr("");
    try {
      const res = (await CodingGitDiff(
        cwd,
        selectedFile,
        scope,
        scope === "thread" ? baseRef ?? "" : "",
      )) as unknown as CodingGitDiffItem;
      setDiffRes(res);
    } catch (e) {
      setErr(String(e instanceof Error ? e.message : e));
      setDiffRes(null);
    } finally {
      setLoading(false);
    }
  }, [cwd, selectedFile, scope, baseRef]);

  useEffect(() => {
    void loadDiff();
  }, [loadDiff, git?.totalAdd, git?.totalDel, git?.files?.length, git?.head]);

  const sections = useMemo<DiffFileSection[]>(() => parseUnifiedDiff(diffRes?.diff ?? ""), [diffRes?.diff]);
  const files = git?.files ?? [];

  const fileMeta = useMemo(() => {
    const m = new Map<string, CodingGitFileItem>();
    for (const f of files) m.set(f.path, f);
    return m;
  }, [files]);

  const stageFile = async (f: CodingGitFileItem, unstage: boolean) => {
    try {
      await CodingGitStage(cwd, [f.path], unstage);
      onGitChanged();
      void loadDiff();
    } catch (e) {
      toast.error(String(e));
    }
  };

  const stageAll = async () => {
    try {
      await CodingGitStage(cwd, [], false);
      toast.success(t("Staged all changes"));
      onGitChanged();
      void loadDiff();
    } catch (e) {
      toast.error(String(e));
    }
  };

  const revertFile = async (f: CodingGitFileItem) => {
    try {
      await CodingGitRevert(cwd, f.path, f.untracked);
      setConfirmRevert("");
      if (selectedFile === f.path) setSelectedFile("");
      toast.success(t("Reverted {path}", { path: f.path }));
      onGitChanged();
      void loadDiff();
    } catch (e) {
      toast.error(String(e));
    }
  };

  const copyText = (key: string, text: string) => {
    void navigator.clipboard?.writeText(text).then(() => {
      setCopiedPath(key);
      window.setTimeout(() => setCopiedPath((c) => (c === key ? "" : c)), 1400);
    });
  };

  const openLineComment = (key: string, filePath: string, lineNum?: number, code?: string) => {
    setActiveDraft({ key, file: filePath, line: lineNum, code: code ?? "" });
    setDraftText("");
  };

  const addDraftComment = () => {
    if (!activeDraft || !draftText.trim()) return;
    setComments((prev) => [
      ...prev,
      {
        id: `rc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        file: activeDraft.file,
        line: activeDraft.line,
        code: activeDraft.code,
        text: draftText.trim(),
      },
    ]);
    setActiveDraft(null);
    setDraftText("");
  };

  const sendReviewBatch = () => {
    if (comments.length === 0) return;
    onCommentToAgent(formatReviewBatch(comments));
    setComments([]);
    toast.success(t("Sent {n} review comments to agent", { n: comments.length }));
  };

  const commentLine = (filePath: string, lineNum?: number, code?: string) => {
    const loc = lineNum ? `\`${filePath}:L${lineNum}\`` : `\`${filePath}\``;
    const trimmed = (code ?? "").trim();
    const snippet = trimmed
      ? `In ${loc} (\`${trimmed.slice(0, 72)}\`): `
      : `In ${loc}: `;
    onCommentToAgent(snippet);
  };

  return (
    <aside className="cd-diff-pane" data-testid="coding-diff-inspector">
      <div className="cd-diff-head">
        <div className="cd-diff-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={scope === "working"}
            className={scope === "working" ? "on" : ""}
            onClick={() => setScope("working")}
          >
            {t("Changes")}
            {files.length > 0 && <em>{files.length}</em>}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={scope === "staged"}
            className={scope === "staged" ? "on" : ""}
            onClick={() => setScope("staged")}
          >
            {t("Staged")}
            {files.some((f) => f.staged) && <em>{files.filter((f) => f.staged).length}</em>}
          </button>
          {baseRef && (
            <button
              type="button"
              role="tab"
              aria-selected={scope === "thread"}
              className={scope === "thread" ? "on" : ""}
              onClick={() => setScope("thread")}
            >
              {t("Thread")}
            </button>
          )}
        </div>

        <div className="cd-diff-acts">
          <div className="cd-seg-sm" role="group" aria-label={t("Diff layout")}>
            <button
              type="button"
              className={layout === "unified" ? "on" : ""}
              onClick={() => setLayout("unified")}
              title={t("Unified diff")}
              aria-label={t("Unified diff")}
            >
              <Rows2Icon size={13} />
            </button>
            <button
              type="button"
              className={layout === "split" ? "on" : ""}
              onClick={() => setLayout("split")}
              title={t("Split diff")}
              aria-label={t("Split diff")}
            >
              <Columns2Icon size={13} />
            </button>
          </div>
          {files.length > 0 && scope === "working" && (
            <button
              type="button"
              className="cd-mini-btn"
              onClick={() => void stageAll()}
              title={t("Stage all")}
            >
              {t("Stage all")}
            </button>
          )}
          <button
            type="button"
            className="cd-ico-sm"
            onClick={() => {
              onGitChanged();
              void loadDiff();
            }}
            title={t("Refresh")}
            aria-label={t("Refresh")}
          >
            <RefreshCwIcon size={13} className={loading ? "spin" : ""} />
          </button>
          <button
            type="button"
            className="cd-ico-sm"
            onClick={onClose}
            title={`${t("Close")} (⌘⇧D)`}
            aria-label={t("Close")}
          >
            <XIcon size={14} />
          </button>
        </div>
      </div>

      {/* File strip */}
      {files.length > 0 && scope !== "thread" && (
        <div className="cd-diff-files">
          <button
            type="button"
            className={`cd-df-row${selectedFile === "" ? " on" : ""}`}
            onClick={() => setSelectedFile("")}
          >
            <FileCode2Icon size={12} />
            <span className="cd-df-path">
              {t("All files")} ({files.length})
            </span>
            <span className="cd-df-stat">
              {git && git.totalAdd > 0 && <em className="add">+{git.totalAdd}</em>}
              {git && git.totalDel > 0 && <em className="del">−{git.totalDel}</em>}
            </span>
          </button>
          {files
            .filter((f) => scope !== "staged" || f.staged)
            .map((f) => (
              <div key={f.path} className={`cd-df-row${selectedFile === f.path ? " on" : ""}`}>
                <button
                  type="button"
                  className="cd-df-main"
                  onClick={() => setSelectedFile(selectedFile === f.path ? "" : f.path)}
                  title={f.path}
                >
                  <span className={`cd-df-st st-${f.status === "?" ? "U" : f.status}`}>{f.status}</span>
                  <span className="cd-df-path">{f.path}</span>
                  <span className="cd-df-stat">
                    {f.add > 0 && <em className="add">+{f.add}</em>}
                    {f.del > 0 && <em className="del">−{f.del}</em>}
                  </span>
                </button>
                <span className="cd-df-ops">
                  <button
                    type="button"
                    className="cd-df-op"
                    title={f.staged && !f.unstaged ? t("Unstage") : t("Stage")}
                    onClick={() => void stageFile(f, f.staged && !f.unstaged)}
                  >
                    {f.staged && !f.unstaged ? <MinusIcon size={11} /> : <PlusIcon size={11} />}
                  </button>
                  {confirmRevert === f.path ? (
                    <button
                      type="button"
                      className="cd-df-op danger"
                      title={t("Confirm discard")}
                      onClick={() => void revertFile(f)}
                    >
                      <CheckIcon size={11} />
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="cd-df-op"
                      title={t("Discard changes")}
                      onClick={() => {
                        setConfirmRevert(f.path);
                        window.setTimeout(() => setConfirmRevert((c) => (c === f.path ? "" : c)), 3500);
                      }}
                    >
                      <Undo2Icon size={11} />
                    </button>
                  )}
                </span>
              </div>
            ))}
        </div>
      )}

      {/* Diff body */}
      <div className="cd-diff-body">
        {err && <div className="cd-diff-empty bad">{err}</div>}
        {!err && !loading && sections.length === 0 && (
          <div className="cd-diff-empty">
            <b>{scope === "staged" ? t("Nothing staged") : t("Working tree clean")}</b>
            {git?.headSubject && <span>HEAD · {git.head} · {git.headSubject}</span>}
          </div>
        )}
        {diffRes?.truncated && (
          <div className="cd-diff-trunc">{t("Diff truncated at 512 KB — select a single file to view it whole.")}</div>
        )}

        {sections.map((sec) => {
          const meta = fileMeta.get(sec.path);
          return (
            <div key={sec.path} className="cd-dfile">
              <div className="cd-dfile-h">
                <span className="cd-dfile-name" title={sec.path}>
                  {sec.isNew && <i className="cd-df-st st-A">A</i>}
                  {sec.isDeleted && <i className="cd-df-st st-D">D</i>}
                  {sec.path}
                </span>
                <span className="cd-df-stat">
                  {sec.add > 0 && <em className="add">+{sec.add}</em>}
                  {sec.del > 0 && <em className="del">−{sec.del}</em>}
                </span>
                <span className="cd-dfile-acts">
                  <button
                    type="button"
                    className="cd-df-op"
                    title={t("Ask agent about this file")}
                    onClick={() => commentLine(sec.path)}
                  >
                    <MessageSquarePlusIcon size={12} />
                  </button>
                  <button
                    type="button"
                    className="cd-df-op"
                    title={t("Copy diff")}
                    onClick={() =>
                      copyText(
                        sec.path,
                        sec.lines
                          .map((l) => (l.kind === "add" ? "+" : l.kind === "del" ? "-" : l.kind === "ctx" ? " " : "") + l.text)
                          .join("\n"),
                      )
                    }
                  >
                    {copiedPath === sec.path ? <CheckIcon size={12} /> : <CopyIcon size={12} />}
                  </button>
                  {meta && (
                    <button
                      type="button"
                      className="cd-df-op"
                      title={meta.staged && !meta.unstaged ? t("Unstage") : t("Stage")}
                      onClick={() => void stageFile(meta, meta.staged && !meta.unstaged)}
                    >
                      {meta.staged && !meta.unstaged ? <MinusIcon size={12} /> : <PlusIcon size={12} />}
                    </button>
                  )}
                </span>
              </div>

              {layout === "unified" ? (
                <div className="cd-dlines">
                  {sec.lines.map((l, idx) => {
                    const lineNum = l.newLine ?? l.oldLine;
                    const rowKey = `${sec.path}:${idx}`;
                    const lineComments = comments.filter(
                      (c) => c.file === sec.path && c.line === lineNum && (l.kind === "add" || l.kind === "del" || l.kind === "ctx"),
                    );
                    const isDrafting = activeDraft?.key === rowKey;
                    return (
                      <React.Fragment key={idx}>
                        <div
                          className={`cd-dl ${l.kind}${isDrafting ? " drafting" : ""}`}
                          onClick={() => {
                            if (l.kind === "add" || l.kind === "del" || l.kind === "ctx") {
                              openLineComment(rowKey, sec.path, lineNum, l.text);
                            }
                          }}
                          title={
                            l.kind === "add" || l.kind === "del" || l.kind === "ctx"
                              ? t("Click to add a review comment on this line")
                              : undefined
                          }
                        >
                          <span className="cd-dn">{l.oldLine ?? ""}</span>
                          <span className="cd-dn">{l.newLine ?? ""}</span>
                          <span className="cd-ds">{l.kind === "add" ? "+" : l.kind === "del" ? "−" : " "}</span>
                          <span className="cd-dt">{l.text}</span>
                        </div>
                        {lineComments.map((c) => (
                          <div key={c.id} className="cd-rc-chip" data-testid="diff-review-comment">
                            <span className="cd-rc-loc">L{c.line}</span>
                            <span className="cd-rc-txt">{c.text}</span>
                            <button
                              type="button"
                              className="cd-df-op"
                              aria-label={t("Remove comment")}
                              onClick={() => setComments((prev) => prev.filter((x) => x.id !== c.id))}
                            >
                              <Trash2Icon size={11} />
                            </button>
                          </div>
                        ))}
                        {isDrafting && (
                          <div className="cd-rc-box" data-testid="diff-review-box">
                            <textarea
                              autoFocus
                              rows={2}
                              value={draftText}
                              onChange={(e) => setDraftText(e.target.value)}
                              placeholder={t("Leave a review comment for L{n}… (⌘Enter to add)", { n: lineNum ?? 0 })}
                              onKeyDown={(e) => {
                                if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                                  e.preventDefault();
                                  addDraftComment();
                                } else if (e.key === "Escape") {
                                  setActiveDraft(null);
                                }
                              }}
                            />
                            <div className="cd-rc-acts">
                              <button
                                type="button"
                                className="cd-mini-btn"
                                onClick={() => {
                                  commentLine(sec.path, lineNum, l.text);
                                  setActiveDraft(null);
                                }}
                              >
                                {t("Insert ref")}
                              </button>
                              <div style={{ flex: 1 }} />
                              <button type="button" className="cd-mini-btn" onClick={() => setActiveDraft(null)}>
                                {t("Cancel")}
                              </button>
                              <button
                                type="button"
                                className="cd-mini-btn primary"
                                disabled={!draftText.trim()}
                                onClick={addDraftComment}
                              >
                                {t("Add comment")}
                              </button>
                            </div>
                          </div>
                        )}
                      </React.Fragment>
                    );
                  })}
                </div>
              ) : (
                <div className="cd-dsplit">
                  {buildSplitRows(sec.lines).map((row, idx) =>
                    row.kind !== "pair" ? (
                      <div key={idx} className={`cd-dsplit-h ${row.kind}`}>
                        {row.header}
                      </div>
                    ) : (
                      <div key={idx} className="cd-dsplit-r">
                        <div
                          className={`cd-dsplit-c ${row.left?.kind ?? "empty"}`}
                          onClick={() => row.left && commentLine(sec.path, row.left.oldLine, row.left.text)}
                        >
                          <span className="cd-dn">{row.left?.oldLine ?? ""}</span>
                          <span className="cd-dt">{row.left?.text ?? ""}</span>
                        </div>
                        <div
                          className={`cd-dsplit-c ${row.right?.kind ?? "empty"}`}
                          onClick={() => row.right && commentLine(sec.path, row.right.newLine, row.right.text)}
                        >
                          <span className="cd-dn">{row.right?.newLine ?? ""}</span>
                          <span className="cd-dt">{row.right?.text ?? ""}</span>
                        </div>
                      </div>
                    ),
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {comments.length > 0 && (
        <div className="cd-rc-bar" data-testid="diff-review-bar">
          <span>{t("{n} review comments", { n: comments.length })}</span>
          <button type="button" className="cd-mini-btn" onClick={() => setComments([])}>
            {t("Clear")}
          </button>
          <button type="button" className="cd-mini-btn primary" onClick={sendReviewBatch}>
            <SendIcon size={11} />
            {t("Send to agent")}
          </button>
        </div>
      )}
    </aside>
  );
}
