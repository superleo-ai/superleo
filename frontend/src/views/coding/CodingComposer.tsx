import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowUpIcon, FileCode2Icon, TerminalIcon } from "lucide-react";
import { CodingListFiles } from "../../../wailsjs/go/app/App";
import { translate } from "../../lib/i18n";
import { useImeGuard } from "@/lib/ime";
import { partsOf, whereOf } from "./types";

/** Detects an active @mention token at the caret (supports both @agent and @path/to/file). */
export function mentionAt(value: string, caret: number): { word: string; at: number } | null {
  const before = value.slice(0, caret);
  const at = before.lastIndexOf("@");
  if (at < 0 || (at > 0 && !/\s/.test(before[at - 1]))) return null;
  const word = before.slice(at + 1);
  return /^[\p{L}\p{N}._\-/]*$/u.test(word) ? { word, at } : null;
}

/** "@codex.mac fix tests" -> ["codex.mac", "fix tests"]. */
export function addressOf(value: string, names: string[]): [string, string] {
  const m = /^\s*@([\p{L}\p{N}._-]+)\s+/u.exec(value);
  if (m && names.includes(m[1])) return [m[1], value.slice(m[0].length)];
  return ["", value];
}

interface MentionOption {
  kind: "agent" | "file";
  value: string;
  label: string;
  detail: string;
}

export function CodingComposer({
  value,
  onChange,
  names = [],
  cwd = "",
  placeholder,
  onSend,
  sendable,
  disabled,
  foot,
  action,
  boxRef,
  onPaste,
  sendLabel = "Send",
}: {
  value: string;
  onChange: (v: string) => void;
  names?: string[];
  cwd?: string;
  placeholder: string;
  onSend: () => void;
  sendable: boolean;
  disabled?: boolean;
  foot?: React.ReactNode;
  action?: React.ReactNode;
  boxRef?: React.RefObject<HTMLTextAreaElement | null>;
  onPaste?: (e: React.ClipboardEvent<HTMLTextAreaElement>) => void;
  sendLabel?: string;
}) {
  const own = useRef<HTMLTextAreaElement>(null);
  const ref = boxRef ?? own;
  const ime = useImeGuard();
  const [q, setQ] = useState<{ word: string; at: number } | null>(null);
  const [files, setFiles] = useState<string[]>([]);
  const [active, setActive] = useState(0);
  const caretTo = useRef<number | null>(null);

  useLayoutEffect(() => {
    if (caretTo.current == null) return;
    ref.current?.focus();
    ref.current?.setSelectionRange(caretTo.current, caretTo.current);
    caretTo.current = null;
  }, [value, ref]);

  // Query project files for @file completion whenever an @mention is open and we have a cwd.
  useEffect(() => {
    if (!q || !cwd) {
      setFiles([]);
      return;
    }
    let alive = true;
    const timer = window.setTimeout(() => {
      CodingListFiles(cwd, q.word)
        .then((res) => {
          if (alive) setFiles((res ?? []).slice(0, 14));
        })
        .catch(() => {
          if (alive) setFiles([]);
        });
    }, 90);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [q?.word, cwd]);

  const options = useMemo<MentionOption[]>(() => {
    if (!q) return [];
    const w = q.word.toLowerCase();
    const out: MentionOption[] = [];
    // Include @agent options when at start or matching name/host.
    if (!w.includes("/")) {
      const agentHits = names.filter(
        (n) => n.toLowerCase().startsWith(w) || whereOf(n).toLowerCase().startsWith(w),
      );
      if (!(agentHits.length === 1 && agentHits[0].toLowerCase() === w && files.length === 0)) {
        for (const n of agentHits) {
          out.push({
            kind: "agent",
            value: n,
            label: `@${n}`,
            detail: `${partsOf(n).cli} · ${whereOf(n)}`,
          });
        }
      }
    }
    for (const f of files) {
      if (f.toLowerCase() === w && out.length === 0) continue;
      out.push({
        kind: "file",
        value: f,
        label: f,
        detail: "file",
      });
    }
    return out.slice(0, 18);
  }, [q, names, files]);

  useEffect(() => {
    if (active >= options.length) setActive(0);
  }, [options.length, active]);

  const syncInput = (input: HTMLTextAreaElement) => {
    onChange(input.value);
    const hasSources = names.length > 0 || !!cwd;
    setQ(hasSources ? mentionAt(input.value, input.selectionStart ?? input.value.length) : null);
    setActive(0);
  };

  const accept = (opt: MentionOption) => {
    if (!q) return;
    const caret = ref.current?.selectionStart ?? value.length;
    const ins = opt.kind === "agent" ? `@${opt.value} ` : `\`${opt.value}\` `;
    const next = value.slice(0, q.at) + ins + value.slice(caret);
    caretTo.current = q.at + ins.length;
    onChange(next);
    setQ(null);
  };

  return (
    <div className={`cd-comp${disabled ? " off" : ""}`}>
      {options.length > 0 && (
        <div className="cd-menu" role="listbox">
          {options.map((opt, i) => (
            <button
              key={`${opt.kind}:${opt.value}`}
              type="button"
              role="option"
              aria-selected={i === active}
              className={i === active ? "on" : ""}
              onMouseDown={(e) => {
                e.preventDefault();
                accept(opt);
              }}
            >
              <span className="cd-menu-ic">
                {opt.kind === "agent" ? <TerminalIcon size={12} /> : <FileCode2Icon size={12} />}
              </span>
              <b className={opt.kind === "file" ? "file" : ""}>{opt.label}</b>
              <span>{opt.detail}</span>
            </button>
          ))}
        </div>
      )}
      <textarea
        ref={ref}
        rows={2}
        value={value}
        placeholder={placeholder}
        disabled={disabled}
        aria-label={translate("Task instructions")}
        onInput={(e) => syncInput(e.currentTarget)}
        onChange={(e) => syncInput(e.currentTarget)}
        onBlur={() => setQ(null)}
        onPaste={onPaste}
        onCompositionStart={ime.handlers.onCompositionStart}
        onCompositionEnd={(e) => {
          ime.handlers.onCompositionEnd(e);
          syncInput(e.currentTarget);
        }}
        onKeyDown={(e) => {
          if (options.length > 0) {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              setActive((i) => (i + (e.key === "ArrowDown" ? 1 : options.length - 1)) % options.length);
              return;
            }
            if ((e.key === "Enter" || e.key === "Tab") && !ime.composing(e)) {
              e.preventDefault();
              accept(options[active]);
              return;
            }
            if (e.key === "Escape") {
              e.preventDefault();
              setQ(null);
              return;
            }
          }
          if (e.key === "Enter" && !e.shiftKey && !ime.composing(e)) {
            e.preventDefault();
            if (sendable) onSend();
          }
        }}
      />
      <div className="cd-comp-f">
        {foot}
        <span className="cd-grow" />
        {action ?? (
          <button
            type="button"
            className="cd-send"
            onClick={onSend}
            disabled={!sendable}
            aria-label={sendLabel}
            title={sendLabel}
          >
            <ArrowUpIcon size={16} />
          </button>
        )}
      </div>
    </div>
  );
}
