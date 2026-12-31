import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ExternalLinkIcon,
  FolderGit2Icon,
  GitBranchIcon,
  GitCommitHorizontalIcon,
  GitPullRequestIcon,
  PanelRightIcon,
  PlugIcon,
  PlusIcon,
  SearchIcon,
  SendIcon,
  SwordsIcon,
  TerminalIcon,
  ZapIcon,
} from "lucide-react";
import { StartCodingThread } from "../../../wailsjs/go/app/App";
import { useI18n } from "../../lib/i18n";
import { toast } from "../../lib/toasts";
import type { CLIRunItem, CodingOpenTargetItem, CodingProjectItem, CodingThread } from "./types";
import { partsOf, threadTitle, whereOf } from "./types";

export interface PaletteAction {
  id: string;
  group: string;
  label: string;
  detail?: string;
  shortcut?: string;
  icon: React.ReactNode;
  run: () => void;
}

export function CommandPalette({
  open,
  onClose,
  projects,
  threads,
  choices = [],
  openTargets,
  activeCwd,
  hasGit,
  onNewThread,
  onNewWorktreeThread,
  onNewDebate,
  onConnectAgent,
  onSelectThread,
  onToggleDiff,
  onToggleTerminal,
  onOpenCommit,
  onPush,
  onOpenIn,
  onQuickDispatched,
}: {
  open: boolean;
  onClose: () => void;
  projects: CodingProjectItem[];
  threads: CodingThread[];
  choices?: string[];
  openTargets: CodingOpenTargetItem[];
  activeCwd: string;
  hasGit: boolean;
  onNewThread: (cwd?: string) => void;
  onNewWorktreeThread: (cwd?: string) => void;
  onNewDebate: () => void;
  onConnectAgent: () => void;
  onSelectThread: (id: string) => void;
  onToggleDiff: () => void;
  onToggleTerminal: () => void;
  onOpenCommit: () => void;
  onPush: () => void;
  onOpenIn: (targetId: string) => void;
  onQuickDispatched?: (run: CLIRunItem) => void;
}) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [dispatchMode, setDispatchMode] = useState(false);
  const [dispCwd, setDispCwd] = useState("");
  const [dispAgent, setDispAgent] = useState("");
  const [dispWorktree, setDispWorktree] = useState(true);
  const [dispBusy, setDispBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActive(0);
    setDispatchMode(false);
    setDispCwd(activeCwd || projects[0]?.path || "");
    setDispAgent(choices[0] || "agy");
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [open, activeCwd, projects, choices]);

  const isDispatch = dispatchMode || query.startsWith(">");
  const dispatchPrompt = (query.startsWith(">") ? query.slice(1) : query).trim();

  const runQuickDispatch = async () => {
    if (!dispatchPrompt || !dispAgent || dispBusy) return;
    setDispBusy(true);
    try {
      const remote = whereOf(dispAgent) !== "core";
      const run = (await StartCodingThread({
        agent: dispAgent,
        prompt: dispatchPrompt,
        cwd: remote ? "" : dispCwd,
        model: "",
        ask: false,
        worktree: !remote && dispWorktree,
        branch: "",
        baseBranch: "",
      })) as unknown as CLIRunItem;
      toast.success(t("Dispatched to {agent}", { agent: dispAgent }));
      onClose();
      onQuickDispatched?.(run);
    } catch (e) {
      toast.error(String(e instanceof Error ? e.message : e));
    } finally {
      setDispBusy(false);
    }
  };

  const actions = useMemo<PaletteAction[]>(() => {
    const list: PaletteAction[] = [
      {
        id: "new-thread",
        group: t("Actions"),
        label: t("New coding thread"),
        shortcut: "⌘N",
        icon: <PlusIcon size={14} />,
        run: () => onNewThread(activeCwd || undefined),
      },
      {
        id: "new-worktree",
        group: t("Actions"),
        label: t("New isolated worktree thread"),
        detail: activeCwd ? activeCwd : undefined,
        icon: <GitBranchIcon size={14} />,
        run: () => onNewWorktreeThread(activeCwd || undefined),
      },
      {
        id: "toggle-diff",
        group: t("Actions"),
        label: t("Toggle Diff Inspector"),
        shortcut: "⌘⇧D",
        icon: <PanelRightIcon size={14} />,
        run: onToggleDiff,
      },
      {
        id: "toggle-term",
        group: t("Actions"),
        label: t("Toggle Terminal Drawer"),
        shortcut: "⌘J",
        icon: <TerminalIcon size={14} />,
        run: onToggleTerminal,
      },
      {
        id: "connect-agent",
        group: t("Actions"),
        label: t("Connect coding agent or remote machine"),
        shortcut: "⌘⇧A",
        icon: <PlugIcon size={14} />,
        run: onConnectAgent,
      },
      {
        id: "new-debate",
        group: t("Actions"),
        label: t("Start multi-agent architecture debate"),
        icon: <SwordsIcon size={14} />,
        run: onNewDebate,
      },
    ];

    if (hasGit && activeCwd) {
      list.push(
        {
          id: "git-commit",
          group: "Git",
          label: t("Commit changes"),
          icon: <GitCommitHorizontalIcon size={14} />,
          run: onOpenCommit,
        },
        {
          id: "git-push",
          group: "Git",
          label: t("Push current branch"),
          icon: <GitPullRequestIcon size={14} />,
          run: onPush,
        },
      );
    }

    if (activeCwd) {
      for (const target of openTargets) {
        list.push({
          id: `open:${target.id}`,
          group: t("Open workspace in"),
          label: t("Open in {app}", { app: target.label }),
          icon: <ExternalLinkIcon size={14} />,
          run: () => onOpenIn(target.id),
        });
      }
    }

    for (const p of projects) {
      list.push({
        id: `proj:${p.path}`,
        group: t("Projects"),
        label: p.name,
        detail: p.branch ? `${p.branch} · ${p.path}` : p.path,
        icon: <FolderGit2Icon size={14} />,
        run: () => onNewThread(p.path),
      });
    }

    for (const th of threads.slice(0, 30)) {
      const { cli } = partsOf(th.agent);
      list.push({
        id: `thread:${th.id}`,
        group: t("Threads"),
        label: threadTitle(th.runs[0]?.prompt ?? ""),
        detail: `${cli}${th.latest.branch ? ` · ${th.latest.branch}` : ""}`,
        icon: <TerminalIcon size={14} />,
        run: () => onSelectThread(th.id),
      });
    }
    return list;
  }, [
    t,
    activeCwd,
    hasGit,
    openTargets,
    projects,
    threads,
    onNewThread,
    onNewWorktreeThread,
    onNewDebate,
    onConnectAgent,
    onSelectThread,
    onToggleDiff,
    onToggleTerminal,
    onOpenCommit,
    onPush,
    onOpenIn,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions.slice(0, 24);
    return actions
      .filter(
        (a) =>
          a.label.toLowerCase().includes(q) ||
          (a.detail ?? "").toLowerCase().includes(q) ||
          a.group.toLowerCase().includes(q),
      )
      .slice(0, 24);
  }, [actions, query]);

  useEffect(() => {
    setActive(0);
  }, [query]);

  if (!open) return null;

  const exec = (item?: PaletteAction) => {
    if (!item) return;
    onClose();
    item.run();
  };

  return createPortal(
    <div className="cd-pal-scrim" role="dialog" aria-modal="true" onClick={onClose} data-testid="coding-command-palette">
      <div className="cd-pal" onClick={(e) => e.stopPropagation()}>
        <div className="cd-pal-in">
          {isDispatch ? <ZapIcon size={15} /> : <SearchIcon size={15} />}
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              isDispatch
                ? t("Type a coding task and press Enter to dispatch…")
                : t("Jump to project, thread, Git action… or type > to dispatch a task")
            }
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                onClose();
              } else if (isDispatch && e.key === "Enter") {
                e.preventDefault();
                void runQuickDispatch();
              } else if (!isDispatch && e.key === "ArrowDown") {
                e.preventDefault();
                setActive((i) => (filtered.length ? (i + 1) % filtered.length : 0));
              } else if (!isDispatch && e.key === "ArrowUp") {
                e.preventDefault();
                setActive((i) => (filtered.length ? (i + filtered.length - 1) % filtered.length : 0));
              } else if (!isDispatch && e.key === "Enter") {
                e.preventDefault();
                exec(filtered[active]);
              }
            }}
          />
          <button
            type="button"
            className={`cd-mini-btn${isDispatch ? " primary" : ""}`}
            onClick={() => {
              setDispatchMode((v) => !v);
              inputRef.current?.focus();
            }}
            data-testid="palette-dispatch-toggle"
          >
            <ZapIcon size={11} /> {t("Dispatch")}
          </button>
          <kbd>ESC</kbd>
        </div>
        {isDispatch ? (
          <div className="cd-pal-dispatch" data-testid="palette-quick-dispatch">
            <select value={dispCwd} onChange={(e) => setDispCwd(e.target.value)} aria-label={t("Project")}>
              {projects.map((p) => (
                <option key={p.path} value={p.path}>
                  {p.name}
                </option>
              ))}
              {dispCwd && !projects.some((p) => p.path === dispCwd) && <option value={dispCwd}>{dispCwd}</option>}
            </select>
            <select value={dispAgent} onChange={(e) => setDispAgent(e.target.value)} aria-label={t("Agent")}>
              {(choices.length ? choices : ["agy", "claude", "codex"]).map((a) => (
                <option key={a} value={a}>
                  {partsOf(a).cli} · {whereOf(a)}
                </option>
              ))}
            </select>
            <label className="cd-pal-wt">
              <input
                type="checkbox"
                checked={dispWorktree}
                disabled={whereOf(dispAgent) !== "core"}
                onChange={(e) => setDispWorktree(e.target.checked)}
              />
              <span>{t("Worktree")}</span>
            </label>
            <button
              type="button"
              className="cd-mini-btn primary"
              disabled={!dispatchPrompt || dispBusy}
              onClick={() => void runQuickDispatch()}
            >
              <SendIcon size={11} /> {dispBusy ? t("Starting…") : t("Run")}
            </button>
          </div>
        ) : (
        <div className="cd-pal-list">
          {filtered.length === 0 && <div className="cd-pal-empty">{t("No matching commands")}</div>}
          {filtered.map((item, idx) => (
            <button
              key={item.id}
              type="button"
              className={`cd-pal-item${idx === active ? " on" : ""}`}
              onMouseEnter={() => setActive(idx)}
              onClick={() => exec(item)}
            >
              <span className="cd-pal-ic">{item.icon}</span>
              <span className="cd-pal-lbl">
                <b>{item.label}</b>
                {item.detail && <small>{item.detail}</small>}
              </span>
              <span className="cd-pal-grp">{item.group}</span>
              {item.shortcut && <kbd>{item.shortcut}</kbd>}
            </button>
          ))}
        </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
