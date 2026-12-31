import React, { useMemo, useState } from "react";
import {
  ChevronDownIcon,
  ChevronRightIcon,
  ClipboardCheckIcon,
  CommandIcon,
  FolderGit2Icon,
  FolderIcon,
  FolderPlusIcon,
  GitBranchIcon,
  PinIcon,
  PlugIcon,
  PlusIcon,
  SearchIcon,
  SwordsIcon,
  TerminalIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import { useI18n } from "../../lib/i18n";
import { fromNow, parseTime } from "../../lib/format";
import { SkeletonRows } from "../../components/Skeleton";
import type { DebateRec, ReviewRec } from "../DebateParts";
import {
  baseName,
  CodingFleetViewItem,
  CodingProjectItem,
  CodingThread,
  ExternalTermSession,
  partsOf,
  termKey,
  threadTitle,
} from "./types";

interface ProjectGroup {
  key: string;
  name: string;
  path: string;
  project?: CodingProjectItem;
  threads: CodingThread[];
}

function normPathKey(p: string): string {
  const trimmed = (p ?? "").trim().replace(/\/+$/, "");
  // macOS symlinks /tmp -> /private/tmp and /var -> /private/var
  return trimmed.replace(/^\/private(\/(?:tmp|var)(?:\/|$))/, "$1");
}

export function ProjectSidebar({
  projects,
  threads,
  terms,
  debates,
  reviews,
  fleet,
  selected,
  loading,
  onSelect,
  onNewThread,
  onNewDebate,
  onOpenAgents,
  onAddProject,
  onTogglePin,
  onDeleteThread,
  onOpenPalette,
}: {
  projects: CodingProjectItem[];
  threads: CodingThread[];
  terms: ExternalTermSession[];
  debates: DebateRec[];
  reviews: ReviewRec[];
  fleet: CodingFleetViewItem | null;
  selected: string;
  loading: boolean;
  onSelect: (key: string) => void;
  onNewThread: (projectPath?: string) => void;
  onNewDebate: () => void;
  onOpenAgents: (tab?: "fleet" | "connect" | "custom") => void;
  onAddProject: () => void;
  onTogglePin: (p: CodingProjectItem) => void;
  onDeleteThread: (t: CodingThread, removeWorktree: boolean) => void;
  onOpenPalette: () => void;
}) {
  const { t } = useI18n();
  const [filter, setFilter] = useState("");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [confirmDel, setConfirmDel] = useState<string>("");
  const [termsOpen, setTermsOpen] = useState(true);
  const [collabOpen, setCollabOpen] = useState(true);

  const toggleGroup = (k: string) => setCollapsed((prev) => ({ ...prev, [k]: !prev[k] }));

  const q = filter.trim().toLowerCase();

  // Build project groups: every pinned project + every project that has threads
  // (plus discovered projects when searching or if there are few projects).
  const groups = useMemo<ProjectGroup[]>(() => {
    const byKey = new Map<string, ProjectGroup>();
    const projMap = new Map<string, CodingProjectItem>();
    for (const p of projects) {
      projMap.set(normPathKey(p.path), p);
      if (p.repoRoot) projMap.set(normPathKey(p.repoRoot), p);
    }

    // Seed pinned projects first.
    for (const p of projects) {
      if (p.pinned) {
        const nk = normPathKey(p.path);
        byKey.set(nk, { key: nk, name: p.name, path: p.path, project: p, threads: [] });
      }
    }

    // Attach threads to their repository root (or cwd).
    for (const th of threads) {
      const rawKey = th.projectKey || "__workspace__";
      const nk = rawKey === "__workspace__" ? rawKey : normPathKey(rawKey);
      const matched = projMap.get(nk);
      const groupKey = matched ? normPathKey(matched.path) : nk;
      let g = byKey.get(groupKey);
      if (!g) {
        g = {
          key: groupKey,
          name: matched?.name ?? (rawKey === "__workspace__" ? t("Workspace") : baseName(rawKey)),
          path: matched?.path ?? (rawKey === "__workspace__" ? "" : rawKey),
          project: matched,
          threads: [],
        };
        byKey.set(groupKey, g);
      }
      g.threads.push(th);
    }

    // Also show discovered Git repos (up to 6 when not searching, all when searching)
    // so developers can launch a thread in any repo under roots in 1 click.
    let extraCount = 0;
    for (const p of projects) {
      const nk = normPathKey(p.path);
      if (byKey.has(nk)) continue;
      if (!q && extraCount >= 6) continue;
      extraCount++;
      byKey.set(nk, { key: nk, name: p.name, path: p.path, project: p, threads: [] });
    }

    const list = [...byKey.values()];
    list.sort((a, b) => {
      // Projects with running threads first, then pinned, then most recent thread, then name.
      const aRun = a.threads.some((x) => x.latest.state === "running") ? 1 : 0;
      const bRun = b.threads.some((x) => x.latest.state === "running") ? 1 : 0;
      if (aRun !== bRun) return bRun - aRun;
      const aPin = a.project?.pinned ? 1 : 0;
      const bPin = b.project?.pinned ? 1 : 0;
      if (aPin !== bPin) return bPin - aPin;
      const aAt = a.threads[0] ? +(parseTime(a.threads[0].latest.started) ?? 0) : 0;
      const bAt = b.threads[0] ? +(parseTime(b.threads[0].latest.started) ?? 0) : 0;
      if (aAt !== bAt) return bAt - aAt;
      return a.name.localeCompare(b.name);
    });

    if (!q) return list;
    return list
      .map((g) => {
        const projHit = g.name.toLowerCase().includes(q) || (g.project?.branch ?? "").toLowerCase().includes(q);
        const matchingThreads = projHit
          ? g.threads
          : g.threads.filter(
              (th) =>
                threadTitle(th.runs[0]?.prompt ?? "").toLowerCase().includes(q) ||
                th.agent.toLowerCase().includes(q) ||
                (th.latest.branch ?? "").toLowerCase().includes(q),
            );
        if (!projHit && matchingThreads.length === 0) return null;
        return { ...g, threads: matchingThreads };
      })
      .filter((x): x is ProjectGroup => x !== null);
  }, [projects, threads, q, t]);

  const filteredTerms = useMemo(() => {
    if (!q) return terms;
    return terms.filter(
      (x) =>
        x.cli.toLowerCase().includes(q) ||
        (x.project ?? "").toLowerCase().includes(q) ||
        (x.machine ?? "").toLowerCase().includes(q),
    );
  }, [terms, q]);

  const collabFeed = useMemo(() => {
    const at = (s: string) => +(parseTime(s) ?? 0);
    const items = [
      ...debates.map((d) => ({ at: at(d.started), kind: "debate" as const, key: `debate:${d.id}`, debate: d })),
      ...reviews.map((r) => ({ at: at(r.started), kind: "review" as const, key: `review:${r.id}`, review: r })),
    ].sort((a, b) => b.at - a.at);
    if (!q) return items;
    return items.filter((item) =>
      item.kind === "debate"
        ? item.debate.topic.toLowerCase().includes(q) || item.debate.agents.join(" ").toLowerCase().includes(q)
        : item.review.prompt.toLowerCase().includes(q) ||
          item.review.implementer.toLowerCase().includes(q) ||
          item.review.reviewer.toLowerCase().includes(q),
    );
  }, [debates, reviews, q]);

  return (
    <aside className="cd-side" data-testid="coding-sidebar">
      <div className="cd-side-h">
        <span className="cd-side-title">{t("Coding")}</span>
        <span className="cd-side-b">
          <button
            type="button"
            className="cd-ico"
            onClick={onAddProject}
            title={t("Add repository")}
            aria-label={t("Add repository")}
            data-testid="coding-add-project"
          >
            <FolderPlusIcon size={15} />
          </button>
          <button
            type="button"
            className={`cd-ico${selected === "debate:new" ? " on" : ""}`}
            onClick={onNewDebate}
            title={t("Multi-agent debate")}
            aria-label={t("Multi-agent debate")}
            data-testid="coding-new-debate"
          >
            <SwordsIcon size={15} />
          </button>
          <button
            type="button"
            className={`cd-new${selected === "" ? " on" : ""}`}
            onClick={() => onNewThread()}
            title={`${t("New thread")} (⌘N)`}
            data-testid="coding-new-thread"
          >
            <PlusIcon size={14} /> {t("New")}
          </button>
        </span>
      </div>

      <div className="cd-search-row">
        <div className="cd-search">
          <SearchIcon size={13} />
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder={t("Filter projects, branches, threads…")}
            aria-label={t("Filter projects, branches, threads…")}
          />
          {filter ? (
            <button type="button" className="cd-search-x" onClick={() => setFilter("")} aria-label={t("Clear")}>
              <XIcon size={12} />
            </button>
          ) : (
            <button
              type="button"
              className="cd-kbd-btn"
              onClick={onOpenPalette}
              title={t("Command palette")}
              data-testid="coding-palette-btn"
            >
              <CommandIcon size={10} />K
            </button>
          )}
        </div>
      </div>

      {/* First-class Agent Fleet & Connect bar */}
      <div className={`cd-fleet-bar${selected === "agents" ? " on" : ""}`}>
        <button
          type="button"
          className="cd-fleet-main"
          onClick={() => onOpenAgents("fleet")}
          data-testid="coding-open-agents"
        >
          <PlugIcon size={13} />
          <span>{t("Agents")}</span>
          <em>
            {(fleet?.local ?? []).filter((x) => x.installed && !x.off).length}
            {(fleet?.machines?.length ?? 0) > 0 ? ` + ${fleet!.machines.length} remote` : ""}
          </em>
        </button>
        <button
          type="button"
          className="cd-fleet-add"
          onClick={() => onOpenAgents("connect")}
          title={`${t("Connect agent or machine")} (⌘⇧A)`}
          data-testid="coding-connect-agent-btn"
        >
          <PlusIcon size={12} /> {t("Connect")}
        </button>
      </div>

      <div className="cd-list">
        {loading && groups.length === 0 && filteredTerms.length === 0 && <SkeletonRows n={5} />}

        {!loading && groups.length === 0 && filteredTerms.length === 0 && collabFeed.length === 0 && (
          <div className="cd-none">
            {t("Add a repository or start a thread to work with your coding agents.")}
          </div>
        )}

        {/* Project-grouped threads */}
        {groups.map((g) => {
          const isOpen = !collapsed[g.key];
          const p = g.project;
          return (
            <div key={g.key} className="cd-proj" data-testid="coding-project-group">
              <div className="cd-proj-h">
                <button
                  type="button"
                  className="cd-proj-toggle"
                  onClick={() => toggleGroup(g.key)}
                  aria-expanded={isOpen}
                >
                  {isOpen ? <ChevronDownIcon size={13} /> : <ChevronRightIcon size={13} />}
                  {p?.isGit ? <FolderGit2Icon size={14} className="cd-proj-ic" /> : <FolderIcon size={14} className="cd-proj-ic" />}
                  <span className="cd-proj-name" title={g.path || g.name}>
                    {g.name}
                  </span>
                </button>
                <span className="cd-proj-meta">
                  {p?.branch && (
                    <span className="cd-proj-br" title={p.branch}>
                      {p.branch}
                    </span>
                  )}
                  {(p?.dirty ?? 0) > 0 && (
                    <span className="cd-proj-dirty" title={t("{n} uncommitted changes", { n: p!.dirty })}>
                      {p!.dirty}
                    </span>
                  )}
                </span>
                <span className="cd-proj-acts">
                  {p && (
                    <button
                      type="button"
                      className={`cd-proj-act${p.pinned ? " pinned" : ""}`}
                      onClick={() => onTogglePin(p)}
                      title={p.pinned ? t("Unpin project") : t("Pin project")}
                      aria-label={p.pinned ? t("Unpin project") : t("Pin project")}
                    >
                      <PinIcon size={11} />
                    </button>
                  )}
                  {g.path && (
                    <button
                      type="button"
                      className="cd-proj-act"
                      onClick={() => onNewThread(g.path)}
                      title={t("New thread in {name}", { name: g.name })}
                      aria-label={t("New thread in {name}", { name: g.name })}
                    >
                      <PlusIcon size={13} />
                    </button>
                  )}
                </span>
              </div>

              {isOpen && (
                <div className="cd-proj-threads">
                  {g.threads.length === 0 ? (
                    <button
                      type="button"
                      className="cd-proj-empty"
                      onClick={() => onNewThread(g.path)}
                    >
                      <PlusIcon size={12} /> {t("Start a thread")}
                    </button>
                  ) : (
                    g.threads.map((th) => {
                      const { cli, host } = partsOf(th.agent);
                      const isSel = th.id === selected;
                      const isConfirming = confirmDel === th.id;
                      const title = threadTitle(th.runs[0]?.prompt ?? "");
                      const isWT = th.latest.worktree || th.runs[0]?.worktree;
                      const br = th.latest.branch || th.runs[0]?.branch;
                      return (
                        <div key={th.id} className={`cd-item-wrap${isSel ? " on" : ""}`}>
                          <button
                            type="button"
                            className={`cd-item${isSel ? " on" : ""}`}
                            onClick={() => {
                              setConfirmDel("");
                              onSelect(th.id);
                            }}
                            data-testid="coding-thread-item"
                          >
                            <span className="cd-item-top">
                              <i className={`cd-dot ${th.latest.state}`} />
                              <span className="cd-agent-pill">{cli}</span>
                              {host && <span className="cd-host-pill">{host}</span>}
                              {isWT && (
                                <span className="cd-wt-pill" title={br || t("Isolated worktree")}>
                                  <GitBranchIcon size={10} />
                                  {br ? br.replace(/^sl\//, "") : "wt"}
                                </span>
                              )}
                              <time>{fromNow(parseTime(th.latest.started) ?? new Date())}</time>
                            </span>
                            <span className="cd-item-p">{title}</span>
                          </button>

                          {!isConfirming ? (
                            <button
                              type="button"
                              className="cd-item-del"
                              title={t("Delete thread")}
                              aria-label={t("Delete thread")}
                              onClick={(e) => {
                                e.stopPropagation();
                                setConfirmDel(th.id);
                              }}
                            >
                              <Trash2Icon size={12} />
                            </button>
                          ) : (
                            <div className="cd-item-confirm" onClick={(e) => e.stopPropagation()}>
                              <button
                                type="button"
                                className="danger"
                                onClick={() => {
                                  setConfirmDel("");
                                  onDeleteThread(th, Boolean(isWT));
                                }}
                              >
                                {isWT ? t("Delete + WT") : t("Delete")}
                              </button>
                              <button type="button" onClick={() => setConfirmDel("")}>
                                {t("Cancel")}
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          );
        })}

        {/* External Live Terminals */}
        {filteredTerms.length > 0 && (
          <div className="cd-sec">
            <button type="button" className="cd-group-btn" onClick={() => setTermsOpen((v) => !v)}>
              {termsOpen ? <ChevronDownIcon size={12} /> : <ChevronRightIcon size={12} />}
              <TerminalIcon size={12} />
              <span>{t("In terminals")}</span>
              <em>{filteredTerms.length}</em>
            </button>
            {termsOpen &&
              filteredTerms.map((x) => (
                <button
                  key={termKey(x)}
                  type="button"
                  className={`cd-item${termKey(x) === selected ? " on" : ""}`}
                  onClick={() => onSelect(termKey(x))}
                  data-testid="term-session"
                >
                  <span className="cd-item-top">
                    <i className={`cd-dot ${x.state === "working" ? "running" : x.state === "waiting" ? "waiting" : "done"}`} />
                    <span className="cd-agent-pill">{x.cli}</span>
                    {x.machine && <span className="cd-host-pill">{x.machine}</span>}
                    <time>{fromNow(parseTime(x.at) ?? new Date())}</time>
                  </span>
                  <span className="cd-item-p">
                    {x.project || x.session}
                    {x.tool ? ` · ${x.tool}` : ""}
                  </span>
                </button>
              ))}
          </div>
        )}

        {/* Multi-Agent Debates & Reviews */}
        {collabFeed.length > 0 && (
          <div className="cd-sec">
            <button type="button" className="cd-group-btn" onClick={() => setCollabOpen((v) => !v)}>
              {collabOpen ? <ChevronDownIcon size={12} /> : <ChevronRightIcon size={12} />}
              <SwordsIcon size={12} />
              <span>{t("Debates & Reviews")}</span>
              <em>{collabFeed.length}</em>
            </button>
            {collabOpen &&
              collabFeed.map((row) =>
                row.kind === "debate" ? (
                  <button
                    key={row.key}
                    type="button"
                    className={`cd-item${row.key === selected ? " on" : ""}`}
                    onClick={() => onSelect(row.key)}
                    data-testid="debate-item"
                  >
                    <span className="cd-item-top">
                      <i className={`cd-dot ${row.debate.state}`} />
                      <SwordsIcon size={11} />
                      <b>{row.debate.agents.join(" · ")}</b>
                      <time>{fromNow(parseTime(row.debate.started) ?? new Date())}</time>
                    </span>
                    <span className="cd-item-p">{row.debate.topic}</span>
                  </button>
                ) : (
                  <button
                    key={row.key}
                    type="button"
                    className={`cd-item${row.key === selected ? " on" : ""}`}
                    onClick={() => onSelect(row.key)}
                    data-testid="review-item"
                  >
                    <span className="cd-item-top">
                      <i className={`cd-dot ${row.review.state === "approved" ? "done" : row.review.state}`} />
                      <ClipboardCheckIcon size={11} />
                      <b>
                        {row.review.implementer} → {row.review.reviewer}
                      </b>
                      <time>{fromNow(parseTime(row.review.started) ?? new Date())}</time>
                    </span>
                    <span className="cd-item-p">{row.review.prompt}</span>
                  </button>
                ),
              )}
          </div>
        )}
      </div>
    </aside>
  );
}
