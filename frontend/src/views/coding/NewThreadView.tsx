import React, { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  FolderGit2Icon,
  FolderIcon,
  FolderOpenIcon,
  GitBranchIcon,
  LaptopIcon,
  PlugIcon,
  ShieldCheckIcon,
  SparklesIcon,
  TerminalIcon,
  TrophyIcon,
  ZapIcon,
} from "lucide-react";
import {
  CodingGitBranches,
  PickDirectory,
  StartCodingThread,
} from "../../../wailsjs/go/app/App";
import { translate, useI18n } from "../../lib/i18n";
import { PATHS } from "../../lib/routes";
import { toast } from "../../lib/toasts";
import CLIPlanBanner from "../../components/CLIPlanBanner";
import { addressOf, CodingComposer } from "./CodingComposer";
import {
  CLIRunItem,
  CodingFleetViewItem,
  CodingGitBranchItem,
  CodingProjectItem,
  partsOf,
  whereOf,
} from "./types";

const LAST_AGENT_KEY = "superleo-coding-agent";
const LAST_CWD_KEY = "superleo-coding-cwd";

const loadStored = (k: string) => {
  try {
    return localStorage.getItem(k) ?? "";
  } catch {
    return "";
  }
};

const QUICK_STARTERS = [
  { label: "Explain this codebase", prompt: "Give me a concise architectural map of this repository, entry points, and how tests run." },
  { label: "Run tests & fix failures", prompt: "Run the test suite, diagnose any failures, and fix them cleanly." },
  { label: "Review uncommitted changes", prompt: "Review the current uncommitted git diff for bugs, edge cases, and regressions." },
];

export function NewThreadView({
  choices,
  projects,
  fleet,
  initialCwd,
  initialWorktree,
  initialAgent,
  onConnectAgent,
  onStarted,
  onRaceStarted,
}: {
  choices: string[] | null;
  projects: CodingProjectItem[];
  fleet?: CodingFleetViewItem | null;
  initialCwd?: string;
  initialWorktree?: boolean;
  initialAgent?: string;
  onConnectAgent?: () => void;
  onStarted: (r: CLIRunItem) => void;
  onRaceStarted?: (runs: CLIRunItem[], prompt: string, cwd: string) => void;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [text, setText] = useState("");
  const [cwd, setCwd] = useState(() => initialCwd || loadStored(LAST_CWD_KEY) || projects[0]?.path || "");
  const [model, setModel] = useState("");
  const [ask, setAsk] = useState(true);
  const [worktree, setWorktree] = useState(Boolean(initialWorktree));
  const [branch, setBranch] = useState("");
  const [baseBranch, setBaseBranch] = useState("");
  const [branches, setBranches] = useState<CodingGitBranchItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [fallback, setFallback] = useState(() => loadStored(LAST_AGENT_KEY));
  const [raceMode, setRaceMode] = useState(false);
  const [raceAgents, setRaceAgents] = useState<string[]>([]);
  const box = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (initialCwd) setCwd(initialCwd);
  }, [initialCwd]);

  useEffect(() => {
    if (initialWorktree !== undefined) setWorktree(initialWorktree);
  }, [initialWorktree]);

  useEffect(() => {
    if (initialAgent) {
      setFallback(initialAgent);
      if (whereOf(initialAgent) !== "core") {
        setWorktree(false);
        if (projects.some((p) => p.path === cwd || p.repoRoot === cwd)) setCwd("");
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialAgent]);

  useEffect(() => {
    if (!cwd && projects[0]?.path) setCwd(projects[0].path);
  }, [cwd, projects]);

  const activeProject = useMemo(
    () => projects.find((p) => p.path === cwd || p.repoRoot === cwd) ?? null,
    [projects, cwd],
  );

  // Load branches for the selected repo when worktree mode is available.
  useEffect(() => {
    if (!cwd) {
      setBranches([]);
      return;
    }
    let alive = true;
    CodingGitBranches(cwd)
      .then((list) => {
        if (!alive) return;
        const arr = (list ?? []) as unknown as CodingGitBranchItem[];
        setBranches(arr);
        const cur = arr.find((b) => b.current);
        if (cur) setBaseBranch(cur.name);
      })
      .catch(() => {
        if (alive) setBranches([]);
      });
    return () => {
      alive = false;
    };
  }, [cwd]);

  const names = choices ?? [];
  const [addressed, task] = addressOf(text, names);
  const agent = addressed || (names.includes(fallback) ? fallback : names[0] ?? "");
  const isRemote = !!agent && whereOf(agent) !== "core";
  const canPick = !isRemote && typeof window !== "undefined" && !!(window as any).runtime;
  const canWorktree = !isRemote && (activeProject?.isGit ?? branches.length > 0);

  const machines = useMemo(() => {
    const by = new Map<string, string[]>();
    for (const n of names) by.set(whereOf(n), [...(by.get(whereOf(n)) ?? []), n]);
    return [...by.entries()].sort(([a], [b]) => (a === "core" ? -1 : b === "core" ? 1 : a.localeCompare(b)));
  }, [names]);

  const pickFolder = async () => {
    try {
      const dir = await PickDirectory(cwd);
      if (dir) setCwd(dir);
    } catch {
      /* dismissed */
    }
  };

  const pickAgent = (n: string) => {
    setFallback(n);
    try {
      localStorage.setItem(LAST_AGENT_KEY, n);
    } catch {
      /* ignore */
    }
    if (whereOf(n) !== "core") {
      setWorktree(false);
      // Avoid sending a local-only project path to a remote machine.
      if (projects.some((p) => p.path === cwd || p.repoRoot === cwd)) {
        setCwd("");
      }
    } else if (!cwd && projects[0]?.path) {
      setCwd(projects[0].path);
    }
    const rest = addressOf(text, names)[1];
    const next = addressed ? `@${n} ${rest}` : rest;
    setText(next);
    requestAnimationFrame(() => {
      box.current?.focus();
    });
  };

  const toggleRaceAgent = (n: string) => {
    setRaceAgents((prev) => (prev.includes(n) ? prev.filter((x) => x !== n) : [...prev, n]));
  };

  const start = async () => {
    if (!task.trim() || busy) return;
    if (raceMode) {
      const picked = raceAgents.length >= 2 ? raceAgents : names.slice(0, 2);
      if (picked.length < 2) {
        toast.error(t("Select at least 2 agents to race"));
        return;
      }
      setBusy(true);
      try {
        const started = await Promise.all(
          picked.map((ag) => {
            const remote = whereOf(ag) !== "core";
            return StartCodingThread({
              agent: ag,
              prompt: task.trim(),
              cwd: remote ? "" : cwd.trim(),
              model: "",
              ask,
              worktree: !remote && (activeProject?.isGit ?? branches.length > 0),
              branch: "",
              baseBranch: baseBranch.trim(),
            }) as unknown as Promise<CLIRunItem>;
          }),
        );
        if (onRaceStarted) onRaceStarted(started, task.trim(), cwd.trim());
        else if (started[0]) onStarted(started[0]);
      } catch (e) {
        toast.error(String(e instanceof Error ? e.message : e));
      } finally {
        setBusy(false);
      }
      return;
    }
    if (!agent) return;
    setBusy(true);
    try {
      const run = (await StartCodingThread({
        agent,
        prompt: task.trim(),
        cwd: cwd.trim(),
        model: model.trim(),
        ask,
        worktree: canWorktree && worktree,
        branch: branch.trim(),
        baseBranch: baseBranch.trim(),
      })) as unknown as CLIRunItem;
      try {
        localStorage.setItem(LAST_AGENT_KEY, agent);
        if (cwd.trim()) localStorage.setItem(LAST_CWD_KEY, cwd.trim());
      } catch {
        /* ignore */
      }
      setFallback(agent);
      onStarted(run);
    } catch (e) {
      toast.error(String(e instanceof Error ? e.message : e));
    } finally {
      setBusy(false);
    }
  };

  if (choices && choices.length === 0) {
    return (
      <div className="cd-start">
        <div className="cd-start-in">
          <h2>{t("No coding CLI to run")}</h2>
          <p className="cd-sub">
            {t("Core has none installed and no linked agent offers one. Install Codex, Antigravity, or Grok on core, or run")}{" "}
            <code>superleo agent</code> {t("on a machine that has them.")}
          </p>
          <button type="button" className="cd-btn" onClick={() => navigate(PATHS.settings)}>
            {t("Open Settings")}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="cd-start" data-testid="coding-new-thread-view">
      <div className="cd-start-in">
        <div className="cd-start-head">
          <h2>{t("New thread")}</h2>
          <span className="cd-start-hint">{t("⌘K palette · @file mentions · worktree isolation")}</span>
        </div>

        {/* Workspace + Isolation strip */}
        <div className="cd-setup-bar">
          <div className="cd-setup-repo">
            {activeProject?.isGit && !isRemote ? <FolderGit2Icon size={14} /> : <FolderIcon size={14} />}
            {!isRemote && (
              <select
                className="cd-proj-select"
                aria-label={t("Project")}
                value={projects.some((p) => p.path === cwd) ? cwd : "__custom__"}
                onChange={(e) => {
                  if (e.target.value !== "__custom__") setCwd(e.target.value);
                }}
              >
                {projects.map((p) => (
                  <option key={p.path} value={p.path}>
                    {p.name}
                    {p.branch ? ` (${p.branch})` : ""}
                  </option>
                ))}
                {!projects.some((p) => p.path === cwd) && (
                  <option value="__custom__">{cwd || t("Default workspace")}</option>
                )}
              </select>
            )}
            <input
              className="cd-cwd-inline"
              value={cwd}
              placeholder={
                isRemote
                  ? t("Directory on {host} (optional)", { host: whereOf(agent) })
                  : t("Repository path…")
              }
              aria-label={translate("workspace")}
              onChange={(e) => setCwd(e.target.value)}
              spellCheck={false}
            />
            {canPick && (
              <button
                type="button"
                className="cd-pick"
                aria-label={t("Choose a folder")}
                title={t("Choose a folder")}
                onClick={() => void pickFolder()}
              >
                <FolderOpenIcon size={14} />
              </button>
            )}
          </div>

          <div className="cd-iso-seg" role="group" aria-label={t("Workspace isolation")}>
            <button
              type="button"
              className={!worktree ? "on" : ""}
              onClick={() => setWorktree(false)}
              title={t("Edit directly in the selected directory")}
            >
              {t("Local")}
            </button>
            <button
              type="button"
              className={worktree && canWorktree && !raceMode ? "on" : ""}
              disabled={!canWorktree}
              onClick={() => {
                setRaceMode(false);
                setWorktree(true);
              }}
              title={
                canWorktree
                  ? t("Create an isolated Git worktree & branch so parallel agents never collide")
                  : t("Select a local Git repository to use worktree isolation")
              }
              data-testid="coding-worktree-toggle"
            >
              <GitBranchIcon size={12} /> {t("New worktree")}
            </button>
            {names.length >= 2 && (
              <button
                type="button"
                className={raceMode ? "on" : ""}
                onClick={() => {
                  setRaceMode((v) => {
                    const next = !v;
                    if (next && raceAgents.length < 2) setRaceAgents(names.slice(0, 2));
                    return next;
                  });
                }}
                title={t("Run 2+ agents in parallel worktrees and pick the best diff")}
                data-testid="coding-race-toggle"
              >
                <TrophyIcon size={12} /> {t("Race (2+)")}
              </button>
            )}
          </div>
        </div>

        {raceMode && (
          <div className="cd-race-pick" data-testid="coding-race-picker">
            <span>{t("Race agents:")}</span>
            {names.map((n) => (
              <button
                key={n}
                type="button"
                className={`cd-mini-btn${raceAgents.includes(n) ? " primary" : ""}`}
                onClick={() => toggleRaceAgent(n)}
              >
                {partsOf(n).cli} · {whereOf(n)}
              </button>
            ))}
          </div>
        )}

        {/* Worktree branch options when enabled */}
        {worktree && canWorktree && (
          <div className="cd-wt-opts" data-testid="coding-worktree-options">
            <label className="cd-wt-field">
              <span>{t("Branch")}</span>
              <input
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                placeholder={t("Auto (sl/<from-prompt>)")}
                spellCheck={false}
              />
            </label>
            {branches.length > 0 && (
              <label className="cd-wt-field">
                <span>{t("Base")}</span>
                <select value={baseBranch} onChange={(e) => setBaseBranch(e.target.value)}>
                  {branches.map((b) => (
                    <option key={b.name} value={b.name}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        )}

        <CodingComposer
          boxRef={box}
          value={text}
          onChange={setText}
          names={names}
          cwd={isRemote ? "" : cwd}
          placeholder={
            agent
              ? t("Ask {cli} on {host}… Type @ to mention files or switch agents", {
                  cli: partsOf(agent).cli,
                  host: whereOf(agent),
                })
              : t("Loading…")
          }
          onSend={() => void start()}
          sendable={!!task.trim() && (raceMode ? raceAgents.length >= 2 : !!agent) && !busy}
          sendLabel={
            raceMode
              ? t("Start {n}-agent race", { n: Math.max(raceAgents.length, 2) })
              : worktree && canWorktree
                ? t("Start in worktree")
                : t("Start thread")
          }
          foot={
            <>
              {agent && (
                <label className="cd-to" title={translate("Select a coding agent")}>
                  <TerminalIcon size={13} />
                  <select
                    className="cd-agent-select"
                    aria-label={translate("Select a coding agent")}
                    value={agent}
                    onChange={(e) => pickAgent(e.target.value)}
                  >
                    {machines.map(([host, list]) => (
                      <optgroup key={host} label={host === "core" ? "This Mac" : host}>
                        {list.map((name) => (
                          <option key={name} value={name}>
                            {partsOf(name).cli} · {whereOf(name)}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </label>
              )}

              <input
                className="cd-model-in"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder={t("Model (default)")}
                aria-label={t("Model override")}
                spellCheck={false}
              />

              <button
                type="button"
                className={`cd-mode-pill${ask ? " supervised" : " yolo"}`}
                onClick={() => setAsk((v) => !v)}
                title={
                  ask
                    ? t("Supervised: asks before sensitive tools run")
                    : t("Full Access: runs tools without prompting")
                }
              >
                {ask ? <ShieldCheckIcon size={12} /> : <ZapIcon size={12} />}
                {ask ? t("Supervised") : t("Full Access")}
              </button>
            </>
          }
        />

        {/* Quick machine-grouped agent pills + 1-click Connect Agent */}
        {machines.length > 0 && (
          <div className="cd-agent-strip" data-testid="coding-agent-strip">
            {machines.map(([host, list]) => (
              <div key={host} className="cd-agent-group">
                <span className="cd-ag-host">
                  {host === "core" ? <TerminalIcon size={11} /> : <LaptopIcon size={11} />}
                  {host === "core" ? fleet?.hostName || t("This Mac") : host}
                </span>
                <div className="cd-ag-pills">
                  {list.map((name) => (
                    <button
                      key={name}
                      type="button"
                      className={`cd-ag-pill${agent === name ? " on" : ""}`}
                      onClick={() => pickAgent(name)}
                    >
                      {partsOf(name).cli}
                    </button>
                  ))}
                </div>
              </div>
            ))}
            {onConnectAgent && (
              <button
                type="button"
                className="cd-ag-connect"
                onClick={onConnectAgent}
                data-testid="new-thread-connect-agent"
              >
                <PlugIcon size={11} /> {t("Connect agent")}
              </button>
            )}
          </div>
        )}

        {/* Subscription tier & 5h/weekly quota warning + 1-click agent switch */}
        {agent && (
          <CLIPlanBanner
            agent={agent}
            compact
            quickSwitch={names.filter((n) => n !== agent).sort((a, b) => {
              // Prefer same machine first (e.g. agy.air when claude.air is limited), then local agy/codex.
              const sa = whereOf(a) === whereOf(agent) ? 0 : whereOf(a) === "core" ? 1 : 2;
              const sb = whereOf(b) === whereOf(agent) ? 0 : whereOf(b) === "core" ? 1 : 2;
              if (sa !== sb) return sa - sb;
              return a.localeCompare(b);
            })}
            onSwitchAgent={(nextAgent) => pickAgent(nextAgent)}
          />
        )}

        {/* Quick developer starters */}
        <div className="cd-starters">
          {QUICK_STARTERS.map((s) => (
            <button
              key={s.label}
              type="button"
              className="cd-starter"
              onClick={() => {
                setText(s.prompt);
                requestAnimationFrame(() => box.current?.focus());
              }}
            >
              <SparklesIcon size={11} />
              {t(s.label)}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
