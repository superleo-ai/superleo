import { useCallback, useEffect, useMemo, useState } from "react";
import { PlugIcon, PlusIcon, RefreshCwIcon, SearchIcon, Trash2Icon, XIcon } from "lucide-react";
import { InstallMCPServer, MCP, RemoveMCPServer, SearchMCPServers } from "../../wailsjs/go/app/App";
import { mcp } from "../../wailsjs/go/models";
import { useI18n } from "../lib/i18n";
import { useImeGuard } from "@/lib/ime";
import { toast } from "../lib/toasts";
import { SkeletonRows } from "../components/Skeleton";
import "./extensions.css";

interface Candidate {
  name: string;
  title?: string;
  description: string;
  command?: string;
  args?: string[];
  required_env?: string[];
  remote_url?: string;
}

function shortName(full: string): string {
  const tail = full.split("/").pop() || full;
  return tail.replace(/[^A-Za-z0-9._-]/g, "-");
}

export default function MCPView() {
  const { t } = useI18n();
  const ime = useImeGuard();
  const [servers, setServers] = useState<mcp.ServerStatus[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [selected, setSelected] = useState("");
  const [toolFilter, setToolFilter] = useState("");
  const [openTool, setOpenTool] = useState<Record<string, boolean>>({});
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Candidate[]>([]);
  const [searching, setSearching] = useState(false);
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");
  const [confirmRemove, setConfirmRemove] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setErr("");
    try {
      const res = await MCP();
      const list = Array.isArray(res) ? res : [];
      setServers(list);
      setSelected((cur) => (cur && list.some((s) => s.name === cur) ? cur : list[0]?.name ?? ""));
    } catch (e: unknown) {
      setErr(String((e as Error)?.message || e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const search = useCallback(async (q: string) => {
    setSearching(true);
    setNote("");
    try {
      const res = (await SearchMCPServers(q)) as { error?: string; servers?: Candidate[] };
      if (res?.error) setNote(res.error);
      setResults(Array.isArray(res?.servers) ? res.servers : []);
    } catch (e: unknown) {
      setNote(String((e as Error)?.message || e));
      setResults([]);
    } finally {
      setSearching(false);
    }
  }, []);

  const current = useMemo(
    () => servers.find((s) => s.name === selected) ?? servers[0] ?? null,
    [servers, selected],
  );

  const tools = useMemo(() => {
    const raw = Array.isArray(current?.tools) ? current.tools : [];
    const q = toolFilter.trim().toLowerCase();
    if (!q) return raw;
    return raw.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        (item.description || "").toLowerCase().includes(q),
    );
  }, [current, toolFilter]);

  const openAdd = () => {
    setAdding(true);
    if (results.length === 0) void search(query);
  };

  return (
    <div className="mcp-split">
      <aside className="mcp-roster">
        <div className="ext-bar">
          <span className="ext-count">{servers.length}</span>
          <span className="ext-sp" />
          <button
            type="button"
            className={`ext-btn${adding ? " pri" : ""}`}
            onClick={() => (adding ? setAdding(false) : openAdd())}
          >
            {adding ? <XIcon size={13.5} /> : <PlusIcon size={13.5} />}
            {t(adding ? "Close" : "Add")}
          </button>
          <button
            type="button"
            className="ext-btn ico"
            onClick={load}
            disabled={loading}
            title={t("Refresh")}
            aria-label={t("Refresh")}
          >
            <RefreshCwIcon size={13.5} className={loading ? "ext-spin" : ""} />
          </button>
        </div>

        <div className="mcp-list">
          {loading && servers.length === 0 && <SkeletonRows n={5} />}
          {!loading && servers.length === 0 && (
            <div className="ext-empty">
              <PlugIcon size={20} strokeWidth={1.6} />
              <span>{t("No MCP servers.")}</span>
            </div>
          )}
          {servers.map((s) => {
            const active = !adding && current?.name === s.name;
            return (
              <button
                key={s.name}
                type="button"
                className={`mcp-item${active ? " on" : ""}`}
                onClick={() => {
                  setAdding(false);
                  setSelected(s.name);
                  setToolFilter("");
                  setConfirmRemove("");
                }}
              >
                <span className={`mcp-dot${s.running ? "" : " off"}`} />
                <span className="mcp-name" title={s.name}>{s.name}</span>
                <span className="mcp-badge">{s.tool_count}</span>
              </button>
            );
          })}
        </div>
      </aside>

      <section className="mcp-detail">
        {err && <div className="ext-err">{err}</div>}
        {adding ? (
          <div className="ext-add-pane">
            <div className="ext-add-head">
              <label className="ext-search">
                <SearchIcon size={14} />
                <input
                  value={query}
                  autoFocus
                  placeholder={t("Search")}
                  onChange={(e) => setQuery(e.target.value)}
                  onCompositionStart={ime.handlers.onCompositionStart}
                  onCompositionEnd={ime.handlers.onCompositionEnd}
                  onKeyDown={(e) => e.key === "Enter" && !ime.composing(e) && void search(query)}
                />
                {query && (
                  <button type="button" onClick={() => setQuery("")} aria-label={t("Clear")}>
                    <XIcon size={13} />
                  </button>
                )}
              </label>
              <button type="button" className="ext-btn pri" onClick={() => void search(query)} disabled={searching}>
                {t(searching ? "Searching…" : "Search")}
              </button>
            </div>
            {note && <div className="ext-err">{note}</div>}
            <div className="ext-add-body">
              {results.length === 0 && !searching && (
                <div className="ext-empty">{t("No servers matched.")}</div>
              )}
              <div className="ext-cand-grid">
                {results.map((c) => {
                  const name = shortName(c.name);
                  const installed = servers.some((s) => s.name === name);
                  return (
                    <div key={c.name} className="ext-cand">
                      <div className="ext-cand-top">
                        <span className="ext-cand-title" title={c.name}>{c.title || name}</span>
                        <span className="ext-sp" />
                        <button
                          type="button"
                          className="ext-btn"
                          disabled={!c.command || installed || busy === c.name}
                          onClick={async () => {
                            setBusy(c.name);
                            const res = await InstallMCPServer(name, c.command || "", c.args || [], {});
                            setBusy("");
                            if (res === "ok") toast.success(`Installed ${name}.`);
                            else toast.error(res);
                            void load();
                          }}
                        >
                          {t(installed ? "Installed" : busy === c.name ? "Installing…" : "Install")}
                        </button>
                      </div>
                      {c.description && <div className="ext-cand-desc">{c.description}</div>}
                      {c.command && (
                        <div className="ext-cand-cmd" title={`${c.command} ${(c.args || []).join(" ")}`}>
                          {c.command} {(c.args || []).join(" ")}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        ) : current ? (
          <>
            <header className="mcp-dhead">
              <div className="mcp-dhead-main">
                <div className="mcp-dhead-top">
                  <span className={`mcp-dot${current.running ? "" : " off"}`} />
                  <h2>{current.name}</h2>
                  <span className={`mcp-state${current.running ? "" : " off"}`}>
                    {t(current.running ? "Online" : "Offline")}
                  </span>
                </div>
                {current.command && (
                  <div className="mcp-cmd" title={current.command}>{current.command}</div>
                )}
              </div>
              <button
                type="button"
                className={`ext-btn danger${confirmRemove === current.name ? " arm" : ""}`}
                onClick={() => {
                  if (confirmRemove !== current.name) {
                    setConfirmRemove(current.name);
                    return;
                  }
                  setConfirmRemove("");
                  RemoveMCPServer(current.name).then((res) => {
                    if (res === "ok") toast.success(`Removed ${current.name}.`);
                    else toast.error(res);
                    void load();
                  });
                }}
              >
                <Trash2Icon size={13} />
                {t(confirmRemove === current.name ? "Confirm" : "Remove")}
              </button>
            </header>

            <div className="mcp-tools-bar">
              <span className="ext-count">
                {tools.length}/{current.tool_count}
              </span>
              <span className="ext-sp" />
              {current.tool_count > 4 && (
                <label className="ext-search">
                  <SearchIcon size={13.5} />
                  <input
                    value={toolFilter}
                    onChange={(e) => setToolFilter(e.target.value)}
                    placeholder={t("Search")}
                    aria-label={t("Search")}
                  />
                  {toolFilter && (
                    <button type="button" onClick={() => setToolFilter("")} aria-label={t("Clear")}>
                      <XIcon size={12.5} />
                    </button>
                  )}
                </label>
              )}
            </div>

            <div className="mcp-tools-scroll">
              {tools.length === 0 ? (
                <div className="ext-empty">{t("No results")}</div>
              ) : (
                <div className="mcp-tools-grid">
                  {tools.map((item) => {
                    const key = `${current.name}:${item.name}`;
                    const open = !!openTool[key];
                    return (
                      <button
                        key={item.name}
                        type="button"
                        className={`mcp-tool${open ? " open" : ""}`}
                        onClick={() => setOpenTool((prev) => ({ ...prev, [key]: !prev[key] }))}
                      >
                        <span className="mcp-tool-name">{item.name}</span>
                        {item.description && <span className="mcp-tool-desc">{item.description}</span>}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="ext-empty">
            <PlugIcon size={22} strokeWidth={1.6} />
            <span>{t("No MCP servers.")}</span>
          </div>
        )}
      </section>
    </div>
  );
}
