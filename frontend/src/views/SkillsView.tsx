import { useCallback, useEffect, useMemo, useState } from "react";
import { PlusIcon, PuzzleIcon, RefreshCwIcon, SearchIcon, Trash2Icon, XIcon } from "lucide-react";
import { InstallSkill, RemoveSkill, SearchSkills, Skills } from "../../wailsjs/go/app/App";
import { backend } from "../../wailsjs/go/models";
import { useI18n } from "../lib/i18n";
import { toast } from "../lib/toasts";
import { SkeletonRows } from "../components/Skeleton";
import "./extensions.css";

export default function SkillsView() {
  const { t } = useI18n();
  const [skills, setSkills] = useState<backend.SkillInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [filter, setFilter] = useState("");
  const [query, setQuery] = useState("");
  const [available, setAvailable] = useState<backend.SkillCandidate[] | null>(null);
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");
  const [confirmRemove, setConfirmRemove] = useState("");

  const browse = useCallback(async (q: string) => {
    setNote("");
    try {
      setAvailable(await SearchSkills(q));
    } catch (e: unknown) {
      setNote(String((e as Error)?.message || e));
      setAvailable([]);
    }
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setErr("");
    try {
      const res = await Skills();
      setSkills(Array.isArray(res) ? res : []);
    } catch (e: unknown) {
      setErr(String((e as Error)?.message || e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return skills;
    return skills.filter((s) =>
      `${s.name || ""} ${s.id || ""} ${s.collection || ""} ${s.description || ""}`.toLowerCase().includes(q),
    );
  }, [skills, filter]);

  return (
    <div className="sk-root">
      <div className="sk-bar">
        <span className="ext-count">{shown.length}</span>
        {available === null && (
          <label className="ext-search">
            <SearchIcon size={13.5} />
            <input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder={t("Search")}
              aria-label={t("Search")}
            />
            {filter && (
              <button type="button" onClick={() => setFilter("")} aria-label={t("Clear")}>
                <XIcon size={12.5} />
              </button>
            )}
          </label>
        )}
        <span className="ext-sp" />
        <button
          type="button"
          className={`ext-btn${available !== null ? " pri" : ""}`}
          onClick={() => (available ? setAvailable(null) : void browse(query))}
        >
          {available ? <XIcon size={13.5} /> : <PlusIcon size={13.5} />}
          {t(available ? "Close" : "Add")}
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

      {err && <div className="ext-err">{err}</div>}

      {available !== null ? (
        <div className="ext-add-pane">
          <div className="ext-add-head">
            <label className="ext-search">
              <SearchIcon size={14} />
              <input
                value={query}
                autoFocus
                placeholder={t("Search")}
                onChange={(e) => {
                  setQuery(e.target.value);
                  void browse(e.target.value);
                }}
              />
              {query && (
                <button type="button" onClick={() => { setQuery(""); void browse(""); }} aria-label={t("Clear")}>
                  <XIcon size={13} />
                </button>
              )}
            </label>
          </div>
          {note && <div className="ext-err">{note}</div>}
          <div className="ext-add-body">
            {available.length === 0 ? (
              <div className="ext-empty">{t("Nothing found on this machine.")}</div>
            ) : (
              <div className="ext-cand-grid">
                {available.map((c) => (
                  <div key={c.name} className="ext-cand">
                    <div className="ext-cand-top">
                      <span className="ext-cand-title">{c.name}</span>
                      <span className="ext-sp" />
                      <button
                        type="button"
                        className="ext-btn"
                        disabled={c.installed || busy === c.name}
                        onClick={async () => {
                          setBusy(c.name);
                          const res = await InstallSkill(c.name, c.path);
                          setBusy("");
                          if (res === "ok") toast.success(`Installed ${c.name}.`);
                          else toast.error(res);
                          void load();
                          void browse(query);
                        }}
                      >
                        {t(c.installed ? "Installed" : busy === c.name ? "Installing…" : "Install")}
                      </button>
                    </div>
                    {c.description && <div className="ext-cand-desc">{c.description}</div>}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="sk-scroll">
          {loading && skills.length === 0 && <SkeletonRows n={5} />}
          {!loading && shown.length === 0 && (
            <div className="ext-empty">
              <PuzzleIcon size={22} strokeWidth={1.6} />
              <span>{t("No skills installed.")}</span>
            </div>
          )}
          {shown.length > 0 && (
            <div className="sk-grid">
              {shown.map((s) => {
                const id = s.id || s.name;
                return (
                  <div className="sk-card" key={id}>
                    <div className="sk-card-top">
                      <span className="sk-card-name" title={s.name || id}>{s.name || id}</span>
                      {s.collection && <span className="sk-chip">{s.collection}</span>}
                      <span className="ext-sp" />
                      <button
                        type="button"
                        className={`ext-btn danger${confirmRemove === id ? " arm" : ""}`}
                        onClick={() => {
                          if (confirmRemove !== id) {
                            setConfirmRemove(id);
                            return;
                          }
                          setConfirmRemove("");
                          RemoveSkill(id).then((res) => {
                            if (res === "ok") toast.success(`Removed ${id}.`);
                            else toast.error(res);
                            void load();
                          });
                        }}
                      >
                        <Trash2Icon size={12.5} />
                        {t(confirmRemove === id ? "Confirm" : "Remove")}
                      </button>
                    </div>
                    {s.description && <div className="sk-card-desc">{s.description}</div>}
                    {s.id && s.id !== s.name && <div className="sk-card-meta">{s.id}</div>}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
