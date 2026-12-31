import type React from "react";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeftIcon, ArrowRightLeftIcon, ArrowUpIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { AskIn, CLIRunDetail, ConversationThread, DeleteChatSession, FollowUpCLIRun, ReplyToCodingSession, SendChat, StartCLIRun } from "../../wailsjs/go/app/App";
import { app, backend } from "../../wailsjs/go/models";
import { EventsOn } from "../../wailsjs/runtime";
import { Response } from "@/components/ai-elements/response";
import { SentMessage } from "../components/SentFiles";
import HandoffPanel from "../components/HandoffPanel";
import { useI18n } from "../lib/i18n";
import { useImeGuard } from "../lib/ime";
import { visibleAnswer, withoutCallNotes } from "../lib/format";
import { queenSession } from "../lib/queenConsole";
import { useStickToBottom } from "../lib/useStickToBottom";
import { unpin } from "../lib/pinnedConvs";
import { SkeletonLines } from "../components/Skeleton";
import { bare, useWho } from "./ConversationList";
import "./conversations.css";

/** The day a message was said on, for the line between days. */
function dayKey(iso?: string): string {
  const d = iso ? new Date(iso) : null;
  return d && !isNaN(d.getTime()) ? d.toDateString() : "";
}
function dayLabel(iso: string, t: (k: string) => string): string {
  const d = new Date(iso);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return t("Today");
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return t("Yesterday");
  return d.getFullYear() === now.getFullYear() ? d.toLocaleDateString([], { month: "long", day: "numeric" }) : d.toLocaleDateString();
}


export function Thread({ id, onBack, onOpen, onChanged, embedded, lead }: {
  id: string; onBack: () => void; onOpen: (id: string) => void; onChanged: () => void;
  /** Shown inside the chat page, where the list is beside it: no way back. */
  embedded?: boolean;
  /** Buttons at the head's start, for the page that holds it. */
  lead?: React.ReactNode;
}) {
  const { t } = useI18n();
  const who = useWho();
  const ime = useImeGuard();
  const [th, setTh] = useState<app.ConversationThread | null>(null);
  const [error, setError] = useState("");
  const [statusNote, setStatusNote] = useState("");
  const [text, setText] = useState("");
  // What was just said, until the saved thread has it.
  const [pending, setPending] = useState("");
  const [busy, setBusy] = useState(false);
  const [streamed, setStreamed] = useState("");
  const [liveThought, setLiveThought] = useState("");
  const [liveTools, setLiveTools] = useState<string[]>([]);
  const [fresh, setFresh] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [handoffOpen, setHandoffOpen] = useState(false);
  const live = useRef("");
  const liveRun = useRef("");
  const raw = useRef("");
  const inFlight = useRef(false);
  const stick = useStickToBottom<HTMLDivElement>();
  const c = th?.conversation;

  const load = useCallback(() => {
    if (inFlight.current) return Promise.resolve(null);
    inFlight.current = true;
    return ConversationThread(id)
      .then((x) => { setTh(x); setError(""); return x; })
      .catch((e) => { setError(String(e?.message ?? e)); return null; })
      .finally(() => { inFlight.current = false; });
  }, [id]);
  useEffect(() => {
    liveRun.current = "";
    raw.current = "";
    setStreamed("");
    setLiveThought("");
    setLiveTools([]);
    setStatusNote("");
    void load();
  }, [load]);

  const settle = useCallback(() => {
    live.current = "";
    liveRun.current = "";
    raw.current = "";
    setStreamed("");
    setLiveThought("");
    setLiveTools([]);
    setPending("");
    setBusy(false);
  }, []);

  const applyCLIEvent = useCallback((e: any) => {
    if (!e) return;
    const kind = String(e.kind ?? "");
    if (kind === "delta" && e.text) {
      raw.current += String(e.text);
      setStreamed(raw.current);
    } else if (kind === "text" && e.text) {
      const txt = String(e.text);
      if (txt && txt !== raw.current) {
        raw.current = txt;
        setStreamed(txt);
      }
    } else if (kind === "thought" && e.text) {
      const thText = String(e.text);
      setLiveThought((cur) => (cur ? cur + thText : thText));
    } else if (kind === "tool" && e.tool) {
      const detail = e.detail ? " " + String(e.detail).replace(/\s+/g, " ").trim().slice(0, 80) : "";
      const line = `${String(e.tool)}${detail}`;
      setLiveTools((cur) => [...cur.slice(-30), line]);
    }
  }, []);

  // The queen answers on the chat events of the request; coding runs stream
  // live cli:event payloads word-by-word and tool-by-tool.
  useEffect(() => {
    const offs = [
      EventsOn("chat:event", (p: any) => {
        if (!live.current || p?.requestId !== live.current) return;
        if (p.type === "partial" && p.content) { raw.current += p.content; setStreamed(visibleAnswer(raw.current)); }
        else if (p.type === "tombstone" && p.debugType === "retry") { raw.current = ""; setStreamed(""); }
      }),
      EventsOn("chat:done", (p: any) => { if (live.current && p?.requestId === live.current) load().then(settle); else if (c?.kind === "queen") void load(); }),
      EventsOn("chat:error", (p: any) => { if (live.current && p?.requestId === live.current) { setError(String(p.error ?? "")); settle(); } }),
      EventsOn("chat:cancelled", (p: any) => { if (live.current && p?.requestId === live.current) settle(); }),
      EventsOn("cli:event", (p: any) => {
        if (c?.kind !== "coding" || c?.source !== "superleo" || !p?.event) return;
        const matchRun = liveRun.current && p.run === liveRun.current;
        const matchThread = c.session && p.thread === c.session;
        if (!matchRun && !matchThread) return;
        if (p.run && !liveRun.current) liveRun.current = String(p.run);
        applyCLIEvent(p.event);
      }),
      EventsOn("cli:run", (r: any) => {
        if (c?.kind !== "coding" || c?.source !== "superleo" || !r) return;
        const matchRun = liveRun.current && r.id === liveRun.current;
        const matchThread = c.session && r.thread === c.session;
        if (!matchRun && !matchThread) return;
        if (r.state === "running") {
          if (r.id) liveRun.current = String(r.id);
          return;
        }
        void load().then(() => { settle(); onChanged(); });
      }),
    ];
    return () => offs.forEach((f) => typeof f === "function" && f());
  }, [load, settle, applyCLIEvent, onChanged, c?.kind, c?.source, c?.session]);

  // If we opened an already-running SuperLeo coding run, seed live tools/text
  // emitted before this view mounted.
  useEffect(() => {
    if (c?.kind !== "coding" || c?.source !== "superleo" || c?.state !== "running" || !c?.run) return;
    liveRun.current = c.run;
    CLIRunDetail(c.run).then((d: any) => {
      if (!d || !Array.isArray(d.events)) return;
      if (raw.current || liveTools.length > 0) return;
      d.events.forEach(applyCLIEvent);
    }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c?.kind, c?.source, c?.state, c?.run]);

  // A terminal coding session streams its live JSONL transcript on disk: poll
  // every 1.5s while open so you can watch Air's Claude work in real time and
  // immediately see replies appear. SuperLeo runs also keep a light fallback
  // poll while running.
  const waiting = busy && (c?.kind === "coding");
  const running = c?.state === "running";
  const isTerminal = c?.kind === "coding" && c?.source === "terminal";
  useEffect(() => {
    if (!waiting && !running && !isTerminal) return;
    let polls = 0;
    const intervalMs = isTerminal ? 1500 : 3000;
    const h = window.setInterval(async () => {
      polls++;
      const x = await load();
      if (!x) return;
      if (isTerminal) {
        if (waiting && (x.turns?.length ?? 0) > (th?.turns?.length ?? 0)) {
          setPending("");
          setBusy(false);
          setStatusNote("");
          onChanged();
        } else if (waiting && polls >= 30) {
          setBusy(false);
        }
        return;
      }
      const done = x.conversation.state !== "running";
      if (done) { settle(); onChanged(); }
      else if (polls >= 80) settle();
    }, intervalMs);
    return () => window.clearInterval(h);
  }, [waiting, running, isTerminal, load, settle, onChanged, th?.turns?.length]);

  const send = async () => {
    const s = text.trim();
    if (!s || busy || !c) return;
    setText("");
    setPending(s);
    setBusy(true);
    setError("");
    setStatusNote("");
    try {
      if (fresh || (c.kind === "coding" && !c.replyable && c.source !== "terminal")) {
        const baseAgent = c.agent ?? c.name ?? "";
        const agent = c.machine && baseAgent && !baseAgent.endsWith("." + c.machine) ? `${baseAgent}.${c.machine}` : baseAgent;
        const run = await StartCLIRun(agent, s, c.cwd ?? "", "", true);
        settle();
        onChanged();
        onOpen("cli:" + run.thread);
        return;
      }
      switch (c.kind) {
        case "queen":
          raw.current = ""; setStreamed("");
          live.current = await SendChat(c.session, s, []);
          return; // the chat events finish it
        case "worker": case "agent": {
          const r = await AskIn(c.session, c.kind, c.name ?? "", s);
          await load();
          if (r.failed) setError(r.text);
          break;
        }
        case "coding":
          if (c.source === "terminal") {
            const d: any = await ReplyToCodingSession(c.machine ?? "", c.agent ?? c.name ?? "", c.session, s);
            if (d?.note) setStatusNote(String(d.note));
            else if (d?.via === "queued") setStatusNote(t("Queued for next turn"));
            await load();
            return; // terminal poll watches for the reply in the live log
          }
          raw.current = "";
          setStreamed("");
          setLiveThought("");
          setLiveTools([]);
          const nextRun: any = await FollowUpCLIRun(c.run!, s);
          if (nextRun?.id) liveRun.current = String(nextRun.id);
          await load();
          return; // cli:event streams it live until cli:run finishes
      }
      settle();
      onChanged();
    } catch (e: any) {
      setError(String(e?.message ?? e));
      settle();
    }
  };

  const del = async () => {
    if (!confirm) { setConfirm(true); window.setTimeout(() => setConfirm(false), 4000); return; }
    await DeleteChatSession(c!.session).catch((e) => setError(String(e?.message ?? e)));
    unpin(c!.id);
    onChanged();
    onBack();
  };

  if (!th && error) return <div className="cv2-none">{error}</div>;
  if (!th) return <div className="cv2-none" style={{ alignItems: "stretch", justifyContent: "flex-start", padding: 24 }}><SkeletonLines n={5} /></div>;
  const turns = (th.turns ?? []).filter((m: backend.ChatTurn) => m.kind !== "context");
  const canReply = !!c && (c.replyable || fresh) ;
  const startNew = !!c && c.kind === "coding" && !c.replyable;
  const canDelete = c?.kind === "queen" && c.session !== queenSession();
  return (
    <div className="cv2-pane" data-testid="conv-thread">
      <header className="cv2-phead">
        {lead}
        {!embedded && <button className="cv2-back" onClick={onBack} title={t("Back")} aria-label={t("Back")}><ArrowLeftIcon size={17} /></button>}
        <div>
          <b>{who.name(c!)}{c!.machine ? <i> · {bare(c!.machine)}</i> : null}</b>
          <small>
            {who.kind(c!)}{(() => {
              if (!c!.title || c!.session === queenSession()) return "";
              const cleaned = withoutCallNotes(c!.title).trim();
              const ho = cleaned.match(/^You are taking over a coding session handed off from\s+([^\s.,]+)/i);
              return ` · ${ho ? t("Handed off from {agent}", { agent: ho[1] }) : cleaned}`;
            })()}
            {(isTerminal || running) && (
              <span className={`cv2-live-badge${running ? " work" : ""}`}>
                <i />{running ? t("Working…") : t("Watching live")}
              </span>
            )}
          </small>
        </div>
        {c?.kind === "coding" && (
          <button
            type="button"
            className="cv2-handoff-btn"
            onClick={() => setHandoffOpen((v) => !v)}
            title={t("Hand off session")}
            data-testid="conv-handoff-btn"
          >
            <ArrowRightLeftIcon size={12} />
            <span>{t("Hand off")}</span>
          </button>
        )}
        {canDelete && (
          <button className={`cv2-del${confirm ? " arm" : ""}`} onClick={del} title={confirm ? t("Delete this conversation?") : t("Delete")} aria-label={t("Delete")}>
            <Trash2Icon size={15} />{confirm && <span>{t("Delete")}</span>}
          </button>
        )}
      </header>
      {handoffOpen && c?.kind === "coding" && (
        <HandoffPanel
          sourceId={c.id}
          sourceAgent={c.machine && c.agent && !c.agent.endsWith("." + c.machine) ? `${c.agent}.${c.machine}` : (c.agent ?? c.name ?? "")}
          onClose={() => setHandoffOpen(false)}
          onDone={(res) => {
            setHandoffOpen(false);
            onChanged();
            if (res.conversationId) onOpen(res.conversationId);
          }}
        />
      )}
      <div className="cv2-msgs" ref={stick.ref} onScroll={stick.onScroll}>
        {turns.length === 0 && !pending && <div className="dk-empty">{t("No messages")}</div>}
        {turns.map((m: backend.ChatTurn, i: number) => {
          const day = dayKey(m.at) && dayKey(m.at) !== dayKey(turns[i - 1]?.at) ? <div className="cv2-day">{dayLabel(m.at!, t)}</div> : null;
          return m.role === "user" ? (
            <Fragment key={i}>{day}<div className="dk-u"><SentMessage content={withoutCallNotes(m.content)} /></div></Fragment>
          ) : (
            <Fragment key={i}>{day}
              <div className={m.kind === "error" ? "dk-q bad" : "dk-q"}>
                {m.steps && m.steps.length > 0 && (
                  <details className="cv2-steps" open={!m.content && i === turns.length - 1}>
                    <summary>{t("Steps")} · {m.steps.length}</summary>
                    {m.steps.map((s, n) => <div key={n}>{s}</div>)}
                  </details>
                )}
                {m.content ? (m.kind === "error" ? <span>{m.content}</span> : <Response>{withoutCallNotes(m.content)}</Response>) : null}
              </div>
            </Fragment>
          );
        })}
        {pending && !turns.slice(-2).some((m: backend.ChatTurn) => m.role === "user" && m.content.trim() === pending) && (
          <div className="dk-u"><SentMessage content={pending} /></div>
        )}
        {(liveTools.length > 0 || liveThought || streamed) && (
          <div className="dk-q cv2-streaming">
            {liveTools.length > 0 && (
              <details className="cv2-steps" open>
                <summary>{t("Steps")} · {liveTools.length}</summary>
                {liveTools.map((s, n) => <div key={n}>{s}</div>)}
              </details>
            )}
            {liveThought && (
              <details className="cv2-steps">
                <summary>{t("Thinking…")}</summary>
                <div className="cv2-thought">{liveThought.slice(-1600)}</div>
              </details>
            )}
            {streamed && <Response>{streamed}</Response>}
          </div>
        )}
        {(busy || running) && !streamed && liveTools.length === 0 && <div className="dk-q"><span className="dk-thinking">{c!.kind === "coding" ? t("Working…") : t("Thinking…")}</span></div>}
        {statusNote && <div className="cv2-status-note">{statusNote}</div>}
        {error && <div className="dk-err" role="alert">{error}</div>}
      </div>
      {startNew && !fresh && (
        <div className="cv2-readonly">
          <span className={running ? "cv2-ro-live" : ""}>
            {running && <i />}
            {c!.why === "the last turn is still running" ? t("Working on current turn…") : (c!.why || t("Read only"))}
          </span>
          <button onClick={() => setFresh(true)} data-testid="conv-start-new"><PlusIcon size={13} /> {t("Start new")}</button>
        </div>
      )}
      {(canReply || (startNew && fresh)) && (
        <form className="dk-comp" onClick={(e) => { if (!(e.target as HTMLElement).closest("button")) (e.currentTarget.querySelector("textarea") as HTMLTextAreaElement | null)?.focus(); }} onSubmit={(e) => { e.preventDefault(); void send(); }}>
          <textarea rows={1} value={text} onChange={(e) => setText(e.target.value)} data-testid="conv-input" autoFocus
            placeholder={fresh ? t("New conversation with {name}", { name: who.name(c!) }) : t("Message {name}", { name: who.name(c!) })}
            onCompositionStart={ime.handlers.onCompositionStart} onCompositionEnd={ime.handlers.onCompositionEnd}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); if (!ime.composing(e)) void send(); } }} />
          <button type="submit" className="dk-send" disabled={!text.trim() || busy} title={t("Send")} aria-label={t("Send")} data-testid="conv-send"><ArrowUpIcon size={18} /></button>
        </form>
      )}
    </div>
  );
}
