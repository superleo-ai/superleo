import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useSearchParams } from "react-router-dom";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { PaperclipIcon, TerminalIcon } from "lucide-react";
import {
  CLIRunDetail,
  CLIRuns,
  CodingFleet,
  CodingGitPush,
  CodingGitStatus,
  CodingOpenIn,
  CodingOpenTargets,
  CodingProjects,
  CodingSessionImage,
  CodingSessionLog,
  CodingSessions,
  DeleteCLIThread,
  PickDirectory,
  PinCodingProject,
  RemoteAgentNames,
  ReplyToCodingSession,
  UnpinCodingProject,
  WorkspaceAbsPath,
} from "../../wailsjs/go/app/App";
import { EventsOn } from "../../wailsjs/runtime";
import AttachmentChips from "../components/AttachmentChips";
import BrowserCard from "../components/BrowserCard";
import { SkeletonLines } from "../components/Skeleton";
import { mdComponents } from "../components/Transcript";
import { BrowserCall, browserOp } from "../lib/browser";
import { parseTime } from "../lib/format";
import { useI18n } from "../lib/i18n";
import { toast } from "../lib/toasts";
import { useAttachments } from "../lib/useAttachments";
import { focusInWorld } from "../world/bus";
import { DebateForm, DebateView, ReviewView, useDebates, type ReviewRec } from "./DebateParts";
import { AgentFleetHub } from "./coding/AgentFleetHub";
import { CodingComposer } from "./coding/CodingComposer";
import { CodingThreadView, LiveStreamState, SmartToolStep } from "./coding/CodingThread";
import { CommandPalette } from "./coding/CommandPalette";
import { DiffInspector } from "./coding/DiffInspector";
import { NewThreadView } from "./coding/NewThreadView";
import { ProjectSidebar } from "./coding/ProjectSidebar";
import { RaceCompareView, RaceSession } from "./coding/RaceCompare";
import { TerminalDrawer } from "./coding/TerminalDrawer";
import {
  CLIRunEv,
  CLIRunItem,
  CodingFleetViewItem,
  CodingGitSnapshotItem,
  CodingOpenTargetItem,
  CodingProjectItem,
  CodingThread,
  ExternalTermSession,
  groupThreads,
  partsOf,
  termKey,
} from "./coding/types";
import "./coding.css";

const SIDEBAR_KEY = "superleo-coding-sidebar-open";
const DIFF_WIDTH_KEY = "superleo-coding-diff-width";

export default function AgentsView() {
  const { t } = useI18n();
  const [params] = useSearchParams();
  const requestedRun = params.get("run") ?? "";

  const [runs, setRuns] = useState<CLIRunItem[]>([]);
  const [selected, setSelected] = useState<string>("");
  const [events, setEvents] = useState<Record<string, CLIRunEv[]>>({});
  const [liveStreams, setLiveStreams] = useState<Record<string, LiveStreamState>>({});
  const [choices, setChoices] = useState<string[] | null>(null);
  const [fleet, setFleet] = useState<CodingFleetViewItem | null>(null);
  const [hubTab, setHubTab] = useState<"fleet" | "connect" | "custom">("fleet");
  const [projects, setProjects] = useState<CodingProjectItem[]>([]);
  const [openTargets, setOpenTargets] = useState<CodingOpenTargetItem[]>([]);
  const [terms, setTerms] = useState<ExternalTermSession[]>([]);

  // New-thread launch overrides (when user clicks "+" on a project, picks an agent, or ⌘K worktree).
  const [newCwd, setNewCwd] = useState<string | undefined>(undefined);
  const [newWorktree, setNewWorktree] = useState<boolean | undefined>(undefined);
  const [newAgent, setNewAgent] = useState<string | undefined>(undefined);

  // Workbench panels & composer draft.
  const [sidebarOpen, setSidebarOpen] = useState(() => {
    try {
      return localStorage.getItem(SIDEBAR_KEY) !== "0";
    } catch {
      return true;
    }
  });
  const [diffOpen, setDiffOpen] = useState(false);
  const [diffWidth, setDiffWidth] = useState(() => {
    try {
      const n = Number(localStorage.getItem(DIFF_WIDTH_KEY));
      return n >= 320 && n <= 820 ? n : 460;
    } catch {
      return 460;
    }
  });
  const [termOpen, setTermOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [activeRace, setActiveRace] = useState<RaceSession | null>(null);
  const [commitTrigger, setCommitTrigger] = useState(0);
  const [gitSnap, setGitSnap] = useState<CodingGitSnapshotItem | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const composerRef = useRef<HTMLTextAreaElement>(null);

  const refreshProjects = useCallback(() => {
    CodingProjects()
      .then((list) => setProjects((list ?? []) as unknown as CodingProjectItem[]))
      .catch(() => {});
  }, []);

  const deriveChoices = (f: CodingFleetViewItem | null, names: { name?: string }[]) => {
    const here = (f?.local ?? []).filter((a) => a.installed && !a.off).map((a) => a.id);
    const fromMachines = (f?.machines ?? []).flatMap((m) => (m.clis ?? []).map((c) => `${c}.${m.name}`));
    const fromRemoteNames = (names ?? []).map((n) => n.name ?? "").filter((n) => n.includes("."));
    return [...new Set([...here, ...fromMachines, ...fromRemoteNames])];
  };

  const refreshFleet = useCallback(async () => {
    const [fl, names] = await Promise.all([
      CodingFleet().catch(() => null),
      RemoteAgentNames().catch(() => []),
    ]);
    const fleetObj = fl as unknown as CodingFleetViewItem | null;
    setFleet(fleetObj);
    setChoices(deriveChoices(fleetObj, (names ?? []) as { name?: string }[]));
  }, []);

  // Poll external terminal sessions.
  useEffect(() => {
    let alive = true;
    const pull = () =>
      CodingSessions()
        .then((l) => {
          if (alive) setTerms(((l ?? []) as unknown as ExternalTermSession[]).filter((x) => x.source === "terminal"));
        })
        .catch(() => {});
    pull();
    const timer = window.setInterval(pull, 5000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, []);

  // Load runs, full coding fleet (all local + remote CLIs), projects, and installed editor targets.
  const load = useCallback(async () => {
    const [list, fl, names, projs, targets] = await Promise.all([
      CLIRuns(),
      CodingFleet().catch(() => null),
      RemoteAgentNames().catch(() => []),
      CodingProjects().catch(() => []),
      CodingOpenTargets().catch(() => []),
    ]);
    setRuns((list ?? []) as unknown as CLIRunItem[]);
    const fleetObj = fl as unknown as CodingFleetViewItem | null;
    setFleet(fleetObj);
    setChoices(deriveChoices(fleetObj, (names ?? []) as { name?: string }[]));
    setProjects((projs ?? []) as unknown as CodingProjectItem[]);
    setOpenTargets((targets ?? []) as unknown as CodingOpenTargetItem[]);
  }, []);

  useEffect(() => {
    void load().catch((error) => {
      setChoices([]);
      toast.error(String(error));
    });
    const offRun = EventsOn("cli:run", (p: CLIRunItem) => {
      setRuns((prev) => {
        const i = prev.findIndex((r) => r.id === p.id);
        if (i < 0) return [p, ...prev];
        const next = [...prev];
        next[i] = { ...prev[i], ...p };
        return next;
      });
      if (p.state !== "running") {
        setLiveStreams((prev) => {
          if (!prev[p.id]) return prev;
          const next = { ...prev };
          delete next[p.id];
          return next;
        });
        refreshProjects();
      }
    });
    const offEv = EventsOn("cli:event", (p: { run: string; event: CLIRunEv }) => {
      const ev = p?.event;
      if (!ev) return;
      if (ev.kind === "delta") {
        if (!ev.text) return;
        setLiveStreams((prev) => {
          const cur = prev[p.run] ?? { text: "", thought: "" };
          return { ...prev, [p.run]: { ...cur, text: cur.text + ev.text } };
        });
        return;
      }
      if (ev.kind === "thought") {
        if (!ev.text) return;
        setLiveStreams((prev) => {
          const cur = prev[p.run] ?? { text: "", thought: "" };
          return { ...prev, [p.run]: { ...cur, thought: cur.thought + ev.text } };
        });
        return;
      }
      if (ev.kind === "text" || ev.kind === "tool") {
        // Clear streamed text buffer once the complete text block or next tool step commits.
        setLiveStreams((prev) => {
          const cur = prev[p.run];
          if (!cur || !cur.text) return prev;
          return { ...prev, [p.run]: { ...cur, text: "" } };
        });
      }
      setEvents((prev) => {
        const list = prev[p.run];
        if (!list) return prev;
        if (list.some((e) => e.seq === ev.seq)) return prev;
        return { ...prev, [p.run]: [...list, ev] };
      });
    });
    const offDel = EventsOn("cli:thread-deleted", (p: { thread?: string }) => {
      if (!p?.thread) return;
      setRuns((prev) => prev.filter((r) => r.thread !== p.thread));
      setSelected((cur) => (cur === p.thread ? "" : cur));
      refreshProjects();
    });
    const offFleet = EventsOn("fleet:updated", () => {
      void refreshFleet();
    });
    const offLink = EventsOn("agent:link", () => {
      void refreshFleet();
    });
    return () => {
      offRun();
      offEv();
      offDel();
      offFleet();
      offLink();
    };
  }, [load, refreshProjects, refreshFleet]);

  useEffect(() => {
    if (!requestedRun) return;
    const match = runs.find((run) => run.id === requestedRun);
    if (match) setSelected(match.thread);
  }, [requestedRun, runs]);

  const threads = useMemo(() => groupThreads(runs, parseTime), [runs]);
  const thread = threads.find((x) => x.id === selected) ?? null;
  const { debates, reviews, putDebate, putReview } = useDebates();
  const debate = selected.startsWith("debate:") ? debates.find((d) => `debate:${d.id}` === selected) ?? null : null;
  const review = selected.startsWith("review:") ? reviews.find((r) => `review:${r.id}` === selected) ?? null : null;
  const term = terms.find((x) => termKey(x) === selected) ?? null;
  const cwds = useMemo(() => [...new Set([...projects.map((p) => p.path), ...runs.map((r) => r.cwd)].filter(Boolean))].slice(0, 12), [projects, runs]);

  // Active workspace cwd for Diff Inspector, Terminal Drawer, and Command Palette.
  const activeCwd = useMemo(() => {
    if (thread && !partsOf(thread.agent).host) return thread.latest.cwd;
    if (debate) return debate.cwd;
    if (review) return review.cwd;
    return newCwd || projects[0]?.path || "";
  }, [thread, debate, review, newCwd, projects]);

  const activeBaseRef = thread?.runs[0]?.base || "";

  // Load each run's detailed events once when a thread opens.
  useEffect(() => {
    if (!thread) return;
    for (const r of thread.runs) {
      if (events[r.id]) continue;
      setEvents((prev) => (prev[r.id] ? prev : { ...prev, [r.id]: [] }));
      CLIRunDetail(r.id)
        .then((d) =>
          setEvents((prev) => {
            const live = prev[r.id] ?? [];
            const fetched = ((d.events ?? []) as unknown as CLIRunEv[]);
            const have = new Set(fetched.map((e) => e.seq));
            return { ...prev, [r.id]: [...fetched, ...live.filter((e) => !have.has(e.seq))] };
          }),
        )
        .catch(() => {});
    }
  }, [thread, events]);

  // Live Git status for the active local thread/workspace.
  const refreshGit = useCallback(() => {
    if (!activeCwd) {
      setGitSnap(null);
      return;
    }
    CodingGitStatus(activeCwd, activeBaseRef)
      .then((snap) => setGitSnap(snap as unknown as CodingGitSnapshotItem))
      .catch(() => setGitSnap(null));
  }, [activeCwd, activeBaseRef]);

  useEffect(() => {
    refreshGit();
  }, [refreshGit]);

  // Poll git status gently while Diff Inspector is open or a run is active.
  useEffect(() => {
    if (!activeCwd || (!diffOpen && thread?.latest.state !== "running")) return;
    const h = window.setInterval(refreshGit, 4500);
    return () => window.clearInterval(h);
  }, [activeCwd, diffOpen, thread?.latest.state, refreshGit]);

  const openNewThread = useCallback((projectPath?: string, wt?: boolean, agentName?: string) => {
    if (projectPath) setNewCwd(projectPath);
    setNewWorktree(wt);
    if (agentName !== undefined) setNewAgent(agentName);
    setSelected("");
  }, []);

  const openAgentHub = useCallback((tab: "fleet" | "connect" | "custom" = "fleet") => {
    setHubTab(tab);
    setSelected("agents");
    void refreshFleet();
  }, [refreshFleet]);

  const toggleSidebar = useCallback(() => {
    setSidebarOpen((v) => {
      const next = !v;
      try {
        localStorage.setItem(SIDEBAR_KEY, next ? "1" : "0");
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);

  // Developer keyboard shortcuts inside Coding Workbench.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      const k = e.key.toLowerCase();
      if (k === "k" && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      } else if (k === "n" && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        openNewThread(activeCwd || undefined, false);
      } else if (k === "j" && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        if (activeCwd) setTermOpen((v) => !v);
      } else if (k === "d" && e.shiftKey && !e.altKey) {
        e.preventDefault();
        if (gitSnap?.isGit) setDiffOpen((v) => !v);
      } else if (k === "b" && e.shiftKey && !e.altKey) {
        e.preventDefault();
        toggleSidebar();
      } else if (k === "a" && e.shiftKey && !e.altKey) {
        e.preventDefault();
        openAgentHub("connect");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [activeCwd, gitSnap?.isGit, openNewThread, toggleSidebar, openAgentHub]);

  const addProject = async () => {
    try {
      const dir = await PickDirectory(activeCwd || "");
      if (!dir) return;
      const proj = (await PinCodingProject(dir)) as unknown as CodingProjectItem;
      toast.success(t("Added {name}", { name: proj.name }));
      refreshProjects();
      openNewThread(proj.path, false);
    } catch (e) {
      const msg = String(e instanceof Error ? e.message : e);
      if (msg && !msg.toLowerCase().includes("cancel")) toast.error(msg);
    }
  };

  const togglePin = async (p: CodingProjectItem) => {
    try {
      if (p.pinned) await UnpinCodingProject(p.path);
      else await PinCodingProject(p.path);
      refreshProjects();
    } catch (e) {
      toast.error(String(e));
    }
  };

  const deleteThread = async (th: CodingThread, removeWorktree: boolean) => {
    try {
      await DeleteCLIThread(th.id, removeWorktree);
      setRuns((prev) => prev.filter((r) => r.thread !== th.id));
      if (selected === th.id) setSelected("");
      refreshProjects();
      toast.success(removeWorktree ? t("Deleted thread & worktree") : t("Deleted thread"));
    } catch (e) {
      toast.error(String(e));
    }
  };

  const openRun = useCallback(
    (id: string) => {
      const r = runs.find((x) => x.id === id);
      if (r) setSelected(r.thread);
    },
    [runs],
  );

  const startedReview = useCallback(
    (r: ReviewRec) => {
      putReview(r);
      setSelected(`review:${r.id}`);
    },
    [putReview],
  );

  const appendToComposer = useCallback(
    (snippet: string) => {
      if (!thread) return;
      setDrafts((prev) => {
        const cur = prev[thread.id] ?? "";
        const sep = cur && !cur.endsWith("\n") && !cur.endsWith(" ") ? "\n" : "";
        return { ...prev, [thread.id]: cur + sep + snippet };
      });
      requestAnimationFrame(() => composerRef.current?.focus());
    },
    [thread],
  );

  // Horizontal resize handle for Diff Inspector.
  const startDiffResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = diffWidth;
    const onMove = (ev: MouseEvent) => {
      const next = Math.min(820, Math.max(320, startW + (startX - ev.clientX)));
      setDiffWidth(next);
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      try {
        localStorage.setItem(DIFF_WIDTH_KEY, String(diffWidth));
      } catch {
        /* ignore */
      }
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const showDiff = diffOpen && Boolean(activeCwd && gitSnap?.isGit);

  return (
    <div className="view cd" data-testid="coding-workbench">
      {sidebarOpen && (
        <ProjectSidebar
          projects={projects}
          threads={threads}
          terms={terms}
          debates={debates}
          reviews={reviews}
          fleet={fleet}
          selected={selected}
          loading={choices === null}
          onSelect={(key) => {
            setSelected(key);
            const matched = threads.find((x) => x.id === key);
            if (matched) {
              const { host } = partsOf(matched.agent);
              focusInWorld("machine", matched.latest.remote || host || "core");
            }
          }}
          onNewThread={(p) => openNewThread(p, false)}
          onNewDebate={() => setSelected("debate:new")}
          onOpenAgents={(tab) => openAgentHub(tab)}
          onAddProject={() => void addProject()}
          onTogglePin={(p) => void togglePin(p)}
          onDeleteThread={(th, rmWT) => void deleteThread(th, rmWT)}
          onOpenPalette={() => setPaletteOpen(true)}
        />
      )}

      <div className="cd-center">
        <main className="cd-main">
          {selected === "agents" ? (
            <AgentFleetHub
              fleet={fleet}
              initialTab={hubTab}
              onRefresh={() => void refreshFleet()}
              onStartWithAgent={(agentName) => openNewThread(undefined, false, agentName)}
            />
          ) : term ? (
            <TermView key={termKey(term)} term={term} />
          ) : debate ? (
            <DebateView
              key={debate.id}
              debate={debate}
              reviews={reviews}
              choices={choices ?? []}
              onDetail={putDebate}
              onRun={openRun}
              onReview={startedReview}
              onReviewDetail={putReview}
            />
          ) : review ? (
            <ReviewView key={review.id} review={review} onDetail={putReview} onRun={openRun} />
          ) : selected === "debate:new" ? (
            <DebateForm
              choices={choices ?? []}
              cwds={cwds}
              onStarted={(d) => {
                putDebate(d);
                setSelected(`debate:${d.id}`);
              }}
            />
          ) : thread ? (
            <CodingThreadView
              thread={thread}
              events={events}
              liveStream={liveStreams[thread.latest.id]}
              choices={choices ?? []}
              reviews={reviews}
              git={gitSnap}
              openTargets={openTargets}
              diffOpen={showDiff}
              termOpen={termOpen}
              draftInput={drafts[thread.id] ?? ""}
              onDraftChange={(v) => setDrafts((prev) => ({ ...prev, [thread.id]: v }))}
              composerRef={composerRef}
              commitTrigger={commitTrigger}
              onToggleDiff={() => setDiffOpen((v) => !v)}
              onToggleTerm={() => setTermOpen((v) => !v)}
              onGitChanged={() => {
                refreshGit();
                refreshProjects();
              }}
              onReview={startedReview}
              onReviewDetail={putReview}
              onRun={openRun}
              onHandoffDone={(r) => {
                setRuns((prev) => (prev.some((x) => x.id === r.id) ? prev : [r, ...prev]));
                setSelected(r.thread);
              }}
              onWorktreeRemoved={() => {
                refreshProjects();
                setDiffOpen(false);
                setSelected("");
              }}
            />
          ) : selected.startsWith("race:") && activeRace && selected === `race:${activeRace.id}` ? (
            <RaceCompareView
              race={activeRace}
              runs={runs}
              onOpenThread={(tid) => setSelected(tid)}
              onDone={() => {
                setActiveRace(null);
                setSelected("");
                refreshProjects();
                void load();
              }}
            />
          ) : (
            <NewThreadView
              choices={choices}
              projects={projects}
              fleet={fleet}
              initialCwd={newCwd}
              initialWorktree={newWorktree}
              initialAgent={newAgent}
              onConnectAgent={() => openAgentHub("connect")}
              onStarted={(r) => {
                setRuns((prev) => (prev.some((x) => x.id === r.id) ? prev : [r, ...prev]));
                setSelected(r.thread);
                refreshProjects();
              }}
              onRaceStarted={(started, prompt, cwd) => {
                setRuns((prev) => {
                  const ids = new Set(prev.map((x) => x.id));
                  return [...started.filter((x) => !ids.has(x.id)), ...prev];
                });
                const race: RaceSession = {
                  id: `r-${Date.now()}`,
                  prompt,
                  cwd,
                  runIds: started.map((r) => r.id),
                  createdAt: new Date().toISOString(),
                };
                setActiveRace(race);
                setSelected(`race:${race.id}`);
                refreshProjects();
              }}
            />
          )}
        </main>

        {activeCwd && (
          <TerminalDrawer
            cwd={activeCwd}
            open={termOpen}
            onClose={() => setTermOpen(false)}
            onSendOutputToAgent={thread ? appendToComposer : undefined}
          />
        )}
      </div>

      {showDiff && (
        <div className="cd-diff-shell" style={{ width: diffWidth }}>
          <div className="cd-diff-resizer" onMouseDown={startDiffResize} />
          <DiffInspector
            cwd={activeCwd}
            baseRef={activeBaseRef}
            git={gitSnap}
            onGitChanged={() => {
              refreshGit();
              refreshProjects();
            }}
            onCommentToAgent={appendToComposer}
            onClose={() => setDiffOpen(false)}
          />
        </div>
      )}

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        projects={projects}
        threads={threads}
        choices={choices ?? []}
        openTargets={openTargets}
        activeCwd={activeCwd}
        hasGit={Boolean(gitSnap?.isGit)}
        onNewThread={(p) => openNewThread(p, false)}
        onNewWorktreeThread={(p) => openNewThread(p, true)}
        onNewDebate={() => setSelected("debate:new")}
        onConnectAgent={() => openAgentHub("connect")}
        onSelectThread={(id) => setSelected(id)}
        onQuickDispatched={(r) => {
          setRuns((prev) => (prev.some((x) => x.id === r.id) ? prev : [r, ...prev]));
          setSelected(r.thread);
          refreshProjects();
        }}
        onToggleDiff={() => {
          if (gitSnap?.isGit) setDiffOpen((v) => !v);
          else toast.error(t("Select a Git workspace to inspect diffs"));
        }}
        onToggleTerminal={() => {
          if (activeCwd) setTermOpen((v) => !v);
        }}
        onOpenCommit={() => setCommitTrigger((n) => n + 1)}
        onPush={() => {
          if (!activeCwd) return;
          void CodingGitPush(activeCwd)
            .then(() => {
              toast.success(t("Pushed branch"));
              refreshGit();
            })
            .catch((e) => toast.error(String(e)));
        }}
        onOpenIn={(targetId) => {
          if (!activeCwd) return;
          void CodingOpenIn(activeCwd, targetId).catch((e) => toast.error(String(e)));
        }}
      />
    </div>
  );
}

// ---- External live terminal sessions (started outside SuperLeo in a host terminal) ----

const pictureCache = new Map<string, Promise<string>>();

function sessionPicture(term: ExternalTermSession, ref: string): Promise<string> {
  const key = `${termKey(term)}|${ref}`;
  let p = pictureCache.get(key);
  if (!p) {
    p = CodingSessionImage(term.machine ?? "", term.cli, term.session ?? "", ref);
    p.catch(() => pictureCache.delete(key));
    pictureCache.set(key, p);
  }
  return p;
}

function SessionPictures({ term, refs }: { term: ExternalTermSession; refs: string[] }) {
  const { t } = useI18n();
  const [srcs, setSrcs] = useState<Record<string, string>>({});
  const [open, setOpen] = useState("");
  useEffect(() => {
    let alive = true;
    for (const ref of refs) {
      sessionPicture(term, ref)
        .then((src) => {
          if (alive) setSrcs((s) => (s[ref] ? s : { ...s, [ref]: src }));
        })
        .catch(() => {});
    }
    return () => {
      alive = false;
    };
  }, [term, refs.join(" ")]);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen("");
    };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [open]);
  return (
    <div className="cd-pics">
      {refs.map((ref, i) =>
        srcs[ref] ? (
          <button
            key={ref}
            type="button"
            className="cd-pic"
            onClick={() => setOpen(srcs[ref])}
            aria-label={t("Open picture {n}", { n: i + 1 })}
          >
            <img src={srcs[ref]} alt="" />
          </button>
        ) : (
          <span key={ref} className="cd-pic loading" />
        ),
      )}
      {open &&
        createPortal(
          <div className="cd-lightbox" role="dialog" aria-modal="true" onClick={() => setOpen("")}>
            <img src={open} alt="" />
          </div>,
          document.body,
        )}
    </div>
  );
}

type BrowserItem = { kind: "browser"; seq: number; key: string; calls: BrowserCall[]; running: boolean };
const isBrowserCard = (e: CLIRunEv | BrowserItem): e is BrowserItem => e.kind === "browser";

function withTermBrowserCards(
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

function TermView({ term }: { term: ExternalTermSession }) {
  const { t } = useI18n();
  const [evs, setEvs] = useState<CLIRunEv[] | null>(null);
  const [err, setErr] = useState("");
  const [reply, setReply] = useState("");
  const [sending, setSending] = useState(false);
  const local = !term.machine;
  const att = useAttachments({ drop: local });
  const end = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const log = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    const pull = () =>
      CodingSessionLog(term.machine ?? "", term.cli, term.session ?? "")
        .then((l) => {
          if (alive) {
            setEvs(((l as { events?: CLIRunEv[] }).events ?? []) as CLIRunEv[]);
            setErr("");
          }
        })
        .catch((e) => {
          if (alive) setErr(String(e instanceof Error ? e.message : e));
        });
    pull();
    const timer = window.setInterval(pull, 2500);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [term.machine, term.cli, term.session]);

  const n = evs?.length ?? 0;
  useEffect(() => {
    if (stick.current) end.current?.scrollIntoView({ block: "end" });
  }, [n]);

  const send = async () => {
    const typed = reply.trim();
    if ((!typed && att.paths.length === 0) || sending) return;
    setSending(true);
    try {
      const files = await Promise.all(att.paths.map((p) => WorkspaceAbsPath(p)));
      const text = [typed, ...files.map((f) => (/\s/.test(f) ? `"${f}"` : f))].filter(Boolean).join("\n");
      const d = (await ReplyToCodingSession(term.machine ?? "", term.cli, term.session ?? "", text)) as {
        via?: string;
        note?: string;
      };
      setReply("");
      att.clear();
      stick.current = true;
      if (d?.note) toast.success(d.note);
    } catch (e) {
      toast.error(String(e instanceof Error ? e.message : e));
    } finally {
      setSending(false);
    }
  };

  const shown = evs ?? [];
  const results = new Map<string, CLIRunEv>();
  for (const e of shown) if (e.kind === "result" && e.callId) results.set(e.callId, e);

  return (
    <div className="cd-thread">
      <div className="cd-thread-h">
        <div className="cd-th-left">
          <span className="cd-th-agent">
            <TerminalIcon size={13} />
            <b>{term.cli}</b>
            <span>{t("on {host}", { host: term.machine || "core" })}</span>
          </span>
          <span className="cd-path">{term.project}</span>
        </div>
        <div className="cd-th-right">
          <span className="cd-meta">{t(term.state)}</span>
        </div>
      </div>
      <div
        className="cd-log"
        ref={log}
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
        }}
      >
        <div className="cd-log-in">
          {evs === null && !err && <SkeletonLines n={5} />}
          {err && <div className="agents-note bad">{err}</div>}
          <div className="agents-run" data-testid="term-log">
            {withTermBrowserCards(
              shown.filter(
                (e) => !(e.kind === "result" && e.callId && results.has(e.callId) && shown.some((c) => c.kind === "tool" && c.callId === e.callId)),
              ),
              results,
              term.state === "running",
              termKey(term),
            ).map((e) =>
              isBrowserCard(e) ? (
                <BrowserCard key={`bw-${e.seq}`} turnKey={e.key} calls={e.calls} running={e.running} live={e.running} />
              ) : e.kind === "you" ? (
                <div key={e.seq} className="agents-you">
                  {e.text}
                  {(e.images?.length ?? 0) > 0 && <SessionPictures term={term} refs={e.images!} />}
                </div>
              ) : e.kind === "tool" ? (
                <SmartToolStep key={e.seq} call={e} result={e.callId ? results.get(e.callId) : undefined} />
              ) : e.kind === "result" ? (
                <SmartToolStep key={e.seq} call={{ ...e, kind: "tool", detail: "" } as CLIRunEv} result={e} />
              ) : (
                <div key={e.seq} className="agents-text md">
                  <ReactMarkdown remarkPlugins={[remarkGfm]} components={mdComponents}>
                    {e.text ?? ""}
                  </ReactMarkdown>
                </div>
              ),
            )}
          </div>
          <div ref={end} />
        </div>
      </div>
      <div className="cd-follow">
        <AttachmentChips paths={att.paths} onRemove={att.remove} />
        <CodingComposer
          value={reply}
          onChange={setReply}
          placeholder={term.replyable ? t("Reply to {cli}", { cli: term.cli }) : t("This session has ended")}
          onSend={() => void send()}
          onPaste={local ? att.paste : undefined}
          sendable={term.replyable && !sending && !att.importing && (!!reply.trim() || att.paths.length > 0)}
          disabled={!term.replyable}
          foot={
            local && term.replyable ? (
              <button
                type="button"
                className="cd-attach"
                title={t("Attach files")}
                aria-label={t("Attach files")}
                onClick={att.pick}
                disabled={att.importing}
              >
                <PaperclipIcon size={16} />
              </button>
            ) : undefined
          }
        />
      </div>
    </div>
  );
}
