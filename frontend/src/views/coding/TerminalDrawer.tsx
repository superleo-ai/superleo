import React, { useCallback, useEffect, useRef, useState } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import {
  MessageSquarePlusIcon,
  PlusIcon,
  TerminalIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import {
  TermClose,
  TermList,
  TermReadBuffer,
  TermResize,
  TermStart,
  TermWrite,
} from "../../../wailsjs/go/app/App";
import { EventsOn } from "../../../wailsjs/runtime";
import { useI18n } from "../../lib/i18n";
import { toast } from "../../lib/toasts";
import type { PTYSessionItem } from "./types";

function decodeBase64Bytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function xtermThemeFor(dark: boolean) {
  if (dark) {
    return {
      background: "#0c1319",
      foreground: "#e7eef3",
      cursor: "#5b8cff",
      cursorAccent: "#0c1319",
      selectionBackground: "rgba(91, 140, 255, 0.30)",
      black: "#1a262e",
      red: "#ff6b78",
      green: "#3fcf98",
      yellow: "#f0b44c",
      blue: "#5b8cff",
      magenta: "#b88cff",
      cyan: "#46c2e0",
      white: "#d2dce4",
      brightBlack: "#556470",
      brightRed: "#ff8c96",
      brightGreen: "#66dfb2",
      brightYellow: "#f6c976",
      brightBlue: "#82a8ff",
      brightMagenta: "#cfaeff",
      brightCyan: "#73d4ea",
      brightWhite: "#ffffff",
    };
  }
  return {
    background: "#f8fafb",
    foreground: "#0e1a22",
    cursor: "#1f5bff",
    cursorAccent: "#ffffff",
    selectionBackground: "rgba(31, 91, 255, 0.18)",
    black: "#1b2832",
    red: "#c92a38",
    green: "#12805c",
    yellow: "#a36300",
    blue: "#1f5bff",
    magenta: "#7e3ff2",
    cyan: "#0e7c92",
    white: "#dbe3ea",
    brightBlack: "#64737e",
    brightRed: "#e04855",
    brightGreen: "#199c72",
    brightYellow: "#c47908",
    brightBlue: "#3f73ff",
    brightMagenta: "#9661f7",
    brightCyan: "#189ab3",
    brightWhite: "#ffffff",
  };
}

function isDarkTheme(): boolean {
  return document.documentElement.dataset.theme === "dark";
}

export function TerminalDrawer({
  cwd,
  open,
  onClose,
  onSendOutputToAgent,
}: {
  cwd: string;
  open: boolean;
  onClose: () => void;
  onSendOutputToAgent?: (snippet: string) => void;
}) {
  const { t } = useI18n();
  const [sessions, setSessions] = useState<PTYSessionItem[]>([]);
  const [activeId, setActiveId] = useState<string>("");
  const [height, setHeight] = useState(250);
  const hostRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const activeIdRef = useRef<string>("");
  activeIdRef.current = activeId;

  const spawnIn = useCallback(async (dir: string) => {
    if (!dir) return;
    try {
      const cols = termRef.current?.cols || 100;
      const rows = termRef.current?.rows || 18;
      const s = (await TermStart(dir, cols, rows)) as unknown as PTYSessionItem;
      setSessions((prev) => [...prev.filter((x) => x.id !== s.id), s]);
      setActiveId(s.id);
    } catch (e) {
      toast.error(String(e instanceof Error ? e.message : e));
    }
  }, []);

  // Load existing PTY sessions and auto-spawn one for cwd when opened.
  useEffect(() => {
    if (!open || !cwd) return;
    let alive = true;
    TermList()
      .then((list) => {
        if (!alive) return;
        const all = ((list ?? []) as unknown as PTYSessionItem[]).filter((x) => x.alive);
        setSessions(all);
        const match = all.find((x) => x.cwd === cwd);
        if (match) {
          setActiveId(match.id);
        } else {
          void spawnIn(cwd);
        }
      })
      .catch(() => {
        if (alive) void spawnIn(cwd);
      });
    return () => {
      alive = false;
    };
  }, [open, cwd, spawnIn]);

  // Mount & wire xterm.js to the active PTY session.
  useEffect(() => {
    if (!open || !activeId || !hostRef.current) return;
    const term = new Terminal({
      cursorBlink: true,
      fontSize: 12.5,
      lineHeight: 1.35,
      fontFamily: '"Geist Mono Variable", "SF Mono", Menlo, ui-monospace, monospace',
      theme: xtermThemeFor(isDarkTheme()),
      scrollback: 3000,
      convertEol: false,
      allowProposedApi: false,
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    hostRef.current.innerHTML = "";
    term.open(hostRef.current);
    termRef.current = term;
    fitRef.current = fit;

    const doFit = () => {
      try {
        fit.fit();
        if (term.cols > 0 && term.rows > 0) {
          void TermResize(activeId, term.cols, term.rows).catch(() => {});
        }
      } catch {
        /* container hidden */
      }
    };
    requestAnimationFrame(() => {
      doFit();
      term.focus();
    });

    // Replay ring buffer so switching threads/tabs restores previous output.
    void TermReadBuffer(activeId)
      .then((b64) => {
        if (b64 && termRef.current === term) {
          term.write(decodeBase64Bytes(b64));
        }
      })
      .catch(() => {});

    const onDataDisp = term.onData((data) => {
      void TermWrite(activeId, data).catch(() => {});
    });

    const offData = EventsOn("term:data", (p: { id?: string; b64?: string }) => {
      if (p?.id === activeId && p.b64) {
        term.write(decodeBase64Bytes(p.b64));
      }
    });
    const offExit = EventsOn("term:exit", (p: { id?: string; exitCode?: number }) => {
      if (!p?.id) return;
      setSessions((prev) =>
        prev.map((s) => (s.id === p.id ? { ...s, alive: false, exitCode: p.exitCode } : s)),
      );
      if (p.id === activeId) {
        term.writeln(`\r\n\x1b[90m[process exited with code ${p.exitCode ?? 0}]\x1b[0m`);
      }
    });

    const ro = new ResizeObserver(() => doFit());
    ro.observe(hostRef.current);

    // Sync light/dark theme flips live.
    const mo = new MutationObserver(() => {
      term.options.theme = xtermThemeFor(isDarkTheme());
    });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

    return () => {
      mo.disconnect();
      ro.disconnect();
      onDataDisp.dispose();
      offData();
      offExit();
      term.dispose();
      if (termRef.current === term) termRef.current = null;
      if (fitRef.current === fit) fitRef.current = null;
    };
  }, [open, activeId]);

  const closeTab = async (id: string) => {
    await TermClose(id).catch(() => {});
    setSessions((prev) => {
      const next = prev.filter((s) => s.id !== id);
      if (activeIdRef.current === id) {
        setActiveId(next[next.length - 1]?.id ?? "");
      }
      return next;
    });
  };

  const runQuick = (cmd: string) => {
    if (!activeId) return;
    void TermWrite(activeId, cmd + "\n").catch(() => {});
    termRef.current?.focus();
  };

  const sendSelectionToAgent = () => {
    if (!onSendOutputToAgent || !termRef.current) return;
    let text = termRef.current.getSelection().trim();
    if (!text) {
      // Grab the last 20 non-empty buffer lines if nothing is highlighted.
      const buf = termRef.current.buffer.active;
      const lines: string[] = [];
      for (let i = Math.max(0, buf.length - 25); i < buf.length; i++) {
        const line = buf.getLine(i)?.translateToString(true) ?? "";
        if (line.trim()) lines.push(line);
      }
      text = lines.slice(-18).join("\n").trim();
    }
    if (!text) {
      toast.error(t("Terminal has no output to attach"));
      return;
    }
    onSendOutputToAgent(`Terminal output:\n\`\`\`\n${text}\n\`\`\`\n`);
  };

  // Drag handle to resize terminal drawer vertically.
  const startResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startY = e.clientY;
    const startH = height;
    const onMove = (ev: MouseEvent) => {
      const next = Math.min(540, Math.max(140, startH + (startY - ev.clientY)));
      setHeight(next);
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      requestAnimationFrame(() => fitRef.current?.fit());
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  if (!open) return null;

  return (
    <section className="cd-term-drawer" style={{ height }} data-testid="coding-terminal-drawer">
      <div className="cd-term-resizer" onMouseDown={startResize} />
      <div className="cd-term-bar">
        <div className="cd-term-tabs">
          <TerminalIcon size={13} className="cd-term-ic" />
          {sessions.map((s) => (
            <div key={s.id} className={`cd-term-tab${s.id === activeId ? " on" : ""}`}>
              <button type="button" onClick={() => setActiveId(s.id)} title={s.cwd}>
                <i className={`cd-dot ${s.alive ? "done" : "failed"}`} />
                <span>{s.title}</span>
                <small>{s.shell}</small>
              </button>
              <button
                type="button"
                className="cd-term-tab-x"
                aria-label={t("Close terminal")}
                onClick={() => void closeTab(s.id)}
              >
                <XIcon size={11} />
              </button>
            </div>
          ))}
          <button
            type="button"
            className="cd-ico-sm"
            onClick={() => void spawnIn(cwd)}
            title={t("New shell tab")}
            aria-label={t("New shell tab")}
          >
            <PlusIcon size={13} />
          </button>
        </div>

        <div className="cd-term-acts">
          <button
            type="button"
            className="cd-mini-btn mono"
            onClick={() => runQuick("git status -sb")}
            title="git status -sb"
          >
            git status
          </button>
          {onSendOutputToAgent && (
            <button
              type="button"
              className="cd-mini-btn"
              onClick={sendSelectionToAgent}
              title={t("Send terminal selection (or recent lines) to agent")}
            >
              <MessageSquarePlusIcon size={12} /> {t("To agent")}
            </button>
          )}
          <button
            type="button"
            className="cd-ico-sm"
            onClick={() => termRef.current?.clear()}
            title={t("Clear terminal")}
            aria-label={t("Clear terminal")}
          >
            <Trash2Icon size={12} />
          </button>
          <button
            type="button"
            className="cd-ico-sm"
            onClick={onClose}
            title={`${t("Hide terminal")} (⌘J)`}
            aria-label={t("Hide terminal")}
          >
            <XIcon size={14} />
          </button>
        </div>
      </div>
      <div className="cd-term-host" ref={hostRef} onClick={() => termRef.current?.focus()} />
    </section>
  );
}
