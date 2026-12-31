// Shared types, diff parser (Unified & Split), and grouping helpers for the
// SuperLeo Coding Workbench.

export interface CLIRunEv {
  seq: number;
  at?: string;
  kind: string;
  text?: string;
  tool?: string;
  detail?: string;
  callId?: string;
  failed?: boolean;
  images?: string[];
}

export interface CLIRunItem {
  id: string;
  thread: string;
  agent: string;
  prompt: string;
  cwd: string;
  model?: string;
  session?: string;
  ask: boolean;
  chat?: string;
  queen?: boolean;
  remote?: string;
  remoteRun?: string;
  origin?: string;
  pid?: number;
  resumed?: number;
  paused?: string;
  base?: string;
  branch?: string;
  worktree?: boolean;
  repoRoot?: string;
  readOnly?: boolean;
  state: string;
  started: string;
  ended?: string;
  summary?: string;
  error?: string;
  in: number;
  out: number;
  cache: number;
  costUsd: number;
  tools: number;
  events?: CLIRunEv[];
}

export interface CodingThread {
  id: string;
  agent: string;
  runs: CLIRunItem[]; // oldest first
  latest: CLIRunItem;
  projectKey: string; // repoRoot || cwd
}

export interface ExternalTermSession {
  machine?: string;
  cli: string;
  session?: string;
  source: string;
  project?: string;
  state: string;
  tool?: string;
  at: string;
  readable: boolean;
  replyable: boolean;
}

export interface CodingProjectItem {
  path: string;
  name: string;
  pinned: boolean;
  isGit: boolean;
  repoRoot?: string;
  branch?: string;
  dirty: number;
  ahead: number;
  behind: number;
  worktrees: number;
}

export interface CodingGitFileItem {
  path: string;
  oldPath?: string;
  status: string;
  staged: boolean;
  unstaged: boolean;
  untracked: boolean;
  add: number;
  del: number;
  binary?: boolean;
}

export interface CodingGitPRItem {
  number: number;
  title: string;
  url: string;
  state: string;
  draft?: boolean;
}

export interface CodingGitSnapshotItem {
  isGit: boolean;
  cwd: string;
  repoRoot?: string;
  mainRepoRoot?: string;
  isWorktree?: boolean;
  branch?: string;
  upstream?: string;
  head?: string;
  headSubject?: string;
  ahead: number;
  behind: number;
  files: CodingGitFileItem[];
  totalAdd: number;
  totalDel: number;
  hasGh: boolean;
  pr?: CodingGitPRItem;
}

export interface CodingGitDiffItem {
  diff: string;
  truncated?: boolean;
  files: number;
  add: number;
  del: number;
}

export interface CodingGitBranchItem {
  name: string;
  current: boolean;
  upstream?: string;
  worktree?: string;
  updatedAt?: string;
}

export interface CodingOpenTargetItem {
  id: string;
  label: string;
  kind: string;
}

export interface PTYSessionItem {
  id: string;
  cwd: string;
  title: string;
  shell: string;
  cols: number;
  rows: number;
  alive: boolean;
  exitCode?: number;
  startedAt: string;
}

export interface FleetCLIInfoItem {
  id: string;
  name: string;
  kind: string;
  installed: boolean;
  off?: boolean;
  path?: string;
  override?: string;
  version?: string;
  model?: string;
  command?: string;
  installCmd?: string;
  tried?: { ok: boolean; ms: number; text?: string; reason?: string; at?: string };
}

export interface FleetMachineItem {
  name: string;
  host: string;
  os: string;
  arch: string;
  kind: string;
  version?: string;
  clis: string[];
  working: number;
  idle: number;
  online: boolean;
  connectedAt?: string;
  lastSeen?: string;
}

export interface CodingSSHHostItem {
  alias: string;
  hostName?: string;
  user?: string;
  alreadyLinked?: boolean;
}

export interface JoinEndpointItem {
  ip: string;
  url: string;
  label: string;
  kind: string;
}

export interface CodingFleetViewItem {
  enabled: boolean;
  hostName: string;
  local: FleetCLIInfoItem[];
  machines: FleetMachineItem[];
  sshHosts: CodingSSHHostItem[];
  joinEndpoints: JoinEndpointItem[];
  doorReady: boolean;
  doorError?: string;
}

export interface SSHDetectedCLIItem {
  id: string;
  label: string;
  path: string;
  version?: string;
  signedIn?: boolean;
  enabled?: boolean;
}

export interface SSHMachineProbeItem {
  host: string;
  hostName: string;
  suggestedName: string;
  os: string;
  arch: string;
  canDirectCopy: boolean;
  hasSuperLeo: boolean;
  alreadyJoined: boolean;
  clis: SSHDetectedCLIItem[];
  suggestedCore: string;
  suggestedRoots: string[];
}

export const termKey = (t: ExternalTermSession) => `term:${t.machine ?? ""}|${t.cli}|${t.session ?? ""}`;

export function partsOf(n: string): { cli: string; host: string } {
  const i = n.indexOf(".");
  return i < 0 ? { cli: n, host: "" } : { cli: n.slice(0, i), host: n.slice(i + 1) };
}

export const whereOf = (n: string) => partsOf(n).host || "core";

export function shortPath(p: string): string {
  const parts = p.split("/").filter(Boolean);
  return parts.length > 2 ? "…/" + parts.slice(-2).join("/") : p;
}

export function baseName(p: string): string {
  const parts = p.replace(/\/+$/, "").split("/").filter(Boolean);
  return parts[parts.length - 1] || p || "Workspace";
}

export function formatCost(n: number): string {
  return n > 0 ? `$${n.toFixed(n < 1 ? 3 : 2)}` : "";
}

export function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(n >= 10_000 ? 0 : 1)}k`;
  return String(n);
}

/** First meaningful line of a run's prompt, stripped of internal handoff boilerplate. */
export function threadTitle(prompt: string): string {
  const s = (prompt ?? "").trim();
  const marker = "New instruction:";
  const idx = s.indexOf(marker);
  const effective = idx >= 0 ? s.slice(idx + marker.length).trim() : s;
  const line = effective.split("\n").map((l) => l.trim()).find(Boolean) ?? effective;
  return line.length > 96 ? line.slice(0, 95) + "…" : line;
}

export function groupThreads(runs: CLIRunItem[], parseTimeFn: (s?: string) => Date | null): CodingThread[] {
  const by = new Map<string, CLIRunItem[]>();
  for (const r of runs) {
    // Skip hidden internal queen turns if any slipped through.
    if (r.queen) continue;
    const list = by.get(r.thread) ?? [];
    list.push(r);
    by.set(r.thread, list);
  }
  const out: CodingThread[] = [];
  for (const [id, list] of by) {
    list.sort((a, b) => +(parseTimeFn(a.started) ?? 0) - +(parseTimeFn(b.started) ?? 0));
    const latest = list[list.length - 1];
    const projectKey = latest.repoRoot || list[0].repoRoot || latest.cwd || list[0].cwd || "";
    out.push({ id, agent: latest.agent, runs: list, latest, projectKey });
  }
  out.sort((a, b) => +(parseTimeFn(b.latest.started) ?? 0) - +(parseTimeFn(a.latest.started) ?? 0));
  return out;
}

// ---- Unified & Split Diff Parser ----

export interface DiffLine {
  kind: "ctx" | "add" | "del" | "hunk" | "meta";
  oldLine?: number;
  newLine?: number;
  text: string;
}

export interface DiffFileSection {
  path: string;
  oldPath?: string;
  isNew?: boolean;
  isDeleted?: boolean;
  isBinary?: boolean;
  add: number;
  del: number;
  lines: DiffLine[];
}

export interface SplitRow {
  kind: "hunk" | "meta" | "pair";
  header?: string;
  left?: DiffLine;
  right?: DiffLine;
}

const HUNK_RE = /^@@\s+-(\d+)(?:,\d+)?\s+\+(\d+)(?:,\d+)?\s+@@/;

export function parseUnifiedDiff(raw: string): DiffFileSection[] {
  if (!raw || !raw.trim()) return [];
  const sections: DiffFileSection[] = [];
  let cur: DiffFileSection | null = null;
  let oldNum = 0;
  let newNum = 0;

  const lines = raw.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.startsWith("diff --git ")) {
      const m = /^diff --git a\/(.+?) b\/(.+)$/.exec(line);
      cur = {
        path: m ? m[2] : line.slice("diff --git ".length).trim(),
        oldPath: m && m[1] !== m[2] ? m[1] : undefined,
        add: 0,
        del: 0,
        lines: [],
      };
      sections.push(cur);
      continue;
    }
    if (!cur) {
      if (!line.trim()) continue;
      cur = { path: "diff", add: 0, del: 0, lines: [] };
      sections.push(cur);
    }
    if (line.startsWith("new file mode")) {
      cur.isNew = true;
      continue;
    }
    if (line.startsWith("deleted file mode")) {
      cur.isDeleted = true;
      continue;
    }
    if (line.startsWith("Binary files ") || line.startsWith("Binary or large ")) {
      cur.isBinary = true;
      cur.lines.push({ kind: "meta", text: line });
      continue;
    }
    if (
      line.startsWith("index ") ||
      line.startsWith("--- ") ||
      line.startsWith("+++ ") ||
      line.startsWith("old mode ") ||
      line.startsWith("new mode ") ||
      line.startsWith("similarity index ") ||
      line.startsWith("rename from ") ||
      line.startsWith("rename to ")
    ) {
      if (line.startsWith("+++ b/")) cur.path = line.slice(6);
      continue;
    }
    const hm = HUNK_RE.exec(line);
    if (hm) {
      oldNum = parseInt(hm[1], 10);
      newNum = parseInt(hm[2], 10);
      cur.lines.push({ kind: "hunk", text: line });
      continue;
    }
    if (line.startsWith("+")) {
      cur.add++;
      cur.lines.push({ kind: "add", newLine: newNum++, text: line.slice(1) });
    } else if (line.startsWith("-")) {
      cur.del++;
      cur.lines.push({ kind: "del", oldLine: oldNum++, text: line.slice(1) });
    } else if (line.startsWith("\\ No newline")) {
      cur.lines.push({ kind: "meta", text: line });
    } else if (line.startsWith(" ")) {
      cur.lines.push({ kind: "ctx", oldLine: oldNum++, newLine: newNum++, text: line.slice(1) });
    } else if (line === "" && i === lines.length - 1) {
      // trailing newline
    } else if (cur.lines.length > 0) {
      cur.lines.push({ kind: "ctx", oldLine: oldNum++, newLine: newNum++, text: line });
    }
  }
  return sections;
}

/** Converts a file's unified DiffLines into aligned side-by-side SplitRows. */
export function buildSplitRows(lines: DiffLine[]): SplitRow[] {
  const rows: SplitRow[] = [];
  let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (l.kind === "hunk" || l.kind === "meta") {
      rows.push({ kind: l.kind, header: l.text });
      i++;
      continue;
    }
    if (l.kind === "ctx") {
      rows.push({ kind: "pair", left: l, right: l });
      i++;
      continue;
    }
    // Pair consecutive deletion + addition runs side-by-side.
    const dels: DiffLine[] = [];
    const adds: DiffLine[] = [];
    while (i < lines.length && lines[i].kind === "del") {
      dels.push(lines[i++]);
    }
    while (i < lines.length && lines[i].kind === "add") {
      adds.push(lines[i++]);
    }
    const maxLen = Math.max(dels.length, adds.length);
    for (let k = 0; k < maxLen; k++) {
      rows.push({ kind: "pair", left: dels[k], right: adds[k] });
    }
  }
  return rows;
}
