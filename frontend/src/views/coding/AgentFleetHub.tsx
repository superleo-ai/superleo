import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2Icon,
  CheckIcon,
  CopyIcon,
  CpuIcon,
  LaptopIcon,
  PlayIcon,
  PlugIcon,
  PlusIcon,
  RadioIcon,
  RefreshCwIcon,
  ServerIcon,
  SparklesIcon,
  TerminalIcon,
  UnplugIcon,
  WrenchIcon,
} from "lucide-react";
import {
  AgentJoinCode,
  DisconnectLinkedMachine,
  InstallRemoteAgentSSH,
  ProbeSSHMachine,
  SaveCodingTool,
  SetCodingToolEnabled,
  TryCodingTool,
  UpdateRemoteMachineCLIs,
} from "../../../wailsjs/go/app/App";
import { app } from "../../../wailsjs/go/models";
import { copyText } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import { toast } from "../../lib/toasts";
import type {
  CodingFleetViewItem,
  FleetCLIInfoItem,
  SSHMachineProbeItem,
} from "./types";

type HubTab = "fleet" | "connect" | "custom";

export function AgentFleetHub({
  fleet,
  initialTab = "fleet",
  onRefresh,
  onStartWithAgent,
}: {
  fleet: CodingFleetViewItem | null;
  initialTab?: HubTab;
  onRefresh: () => void;
  onStartWithAgent: (agentName: string) => void;
}) {
  const { t } = useI18n();
  const [tab, setTab] = useState<HubTab>(initialTab);
  const [busyId, setBusyId] = useState("");
  const [tryingId, setTryingId] = useState("");
  const [copiedKey, setCopiedKey] = useState("");

  // SSH 1-click onboarding state
  const [sshHost, setSshHost] = useState("");
  const [probing, setProbing] = useState(false);
  const [probe, setProbe] = useState<SSHMachineProbeItem | null>(null);
  const [probeErr, setProbeErr] = useState("");
  const [machineName, setMachineName] = useState("");
  const [coreUrl, setCoreUrl] = useState("");
  const [selectedClis, setSelectedClis] = useState<Record<string, boolean>>({});
  const [installing, setInstalling] = useState(false);
  const [installSteps, setInstallSteps] = useState<string[]>([]);

  // Manual join code state
  const [joinCode, setJoinCode] = useState<{ code: string; expiresAt: string; commands?: string[]; error?: string } | null>(null);
  const [joinBusy, setJoinBusy] = useState(false);
  const [now, setNow] = useState(Date.now());

  // Custom CLI form state
  const [customName, setCustomName] = useState("");
  const [customCmd, setCustomCmd] = useState("");
  const [customModel, setCustomModel] = useState("");
  const [customSaving, setCustomSaving] = useState(false);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (!joinCode?.code) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [joinCode?.code]);

  const mintJoinCode = useCallback(async () => {
    setJoinBusy(true);
    try {
      const res = (await AgentJoinCode()) as unknown as {
        code: string;
        expiresAt: string;
        commands?: string[];
        error?: string;
      };
      setJoinCode(res);
    } catch (e) {
      setJoinCode({ code: "", expiresAt: "", error: String(e instanceof Error ? e.message : e) });
    } finally {
      setJoinBusy(false);
    }
  }, []);

  useEffect(() => {
    if (tab === "connect" && !joinCode?.code && fleet?.doorReady) {
      void mintJoinCode();
    }
  }, [tab, joinCode?.code, fleet?.doorReady, mintJoinCode]);

  const localReady = useMemo(() => (fleet?.local ?? []).filter((x) => x.installed && !x.off), [fleet]);
  const localOff = useMemo(() => (fleet?.local ?? []).filter((x) => x.installed && x.off), [fleet]);
  const localUninstalled = useMemo(() => (fleet?.local ?? []).filter((x) => !x.installed), [fleet]);
  const machines = fleet?.machines ?? [];
  const sshHosts = fleet?.sshHosts ?? [];
  const endpoints = fleet?.joinEndpoints ?? [];

  const copy = async (key: string, text: string) => {
    if (await copyText(text)) {
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((c) => (c === key ? "" : c)), 1400);
    }
  };

  const toggleLocalTool = async (item: FleetCLIInfoItem) => {
    setBusyId(item.id);
    try {
      await SetCodingToolEnabled(item.id, Boolean(item.off));
      onRefresh();
      toast.success(
        item.off
          ? t("Enabled {name}", { name: item.name })
          : t("Disabled {name}", { name: item.name }),
      );
    } catch (e) {
      toast.error(String(e instanceof Error ? e.message : e));
    } finally {
      setBusyId("");
    }
  };

  const testLocalTool = async (item: FleetCLIInfoItem) => {
    setTryingId(item.id);
    try {
      const res = await TryCodingTool(
        "",
        new app.CodingToolEdit({
          kind: item.kind === "custom" ? "custom" : "found",
          id: item.id,
          name: item.name,
          command: item.command ?? "",
          model: item.model ?? "",
          path: item.override || item.path || "",
          preset: "",
        }),
      );
      onRefresh();
      if (res.ok) {
        toast.success(`${item.name}: ok (${(res.ms / 1000).toFixed(1)}s)`);
      } else {
        toast.error(`${item.name}: ${res.reason || t("Did not answer")}`);
      }
    } catch (e) {
      toast.error(String(e instanceof Error ? e.message : e));
    } finally {
      setTryingId("");
    }
  };

  const inspectHost = async (targetHost: string) => {
    const clean = targetHost.trim();
    if (!clean) return;
    setSshHost(clean);
    setProbing(true);
    setProbeErr("");
    setProbe(null);
    setInstallSteps([]);
    try {
      const p = (await ProbeSSHMachine(clean)) as unknown as SSHMachineProbeItem;
      setProbe(p);
      setMachineName(p.suggestedName || clean);
      setCoreUrl(p.suggestedCore || endpoints[0]?.url || "");
      const sel: Record<string, boolean> = {};
      for (const c of p.clis ?? []) sel[c.id] = Boolean(c.enabled ?? true);
      setSelectedClis(sel);
    } catch (e) {
      setProbeErr(String(e instanceof Error ? e.message : e));
    } finally {
      setProbing(false);
    }
  };

  const doInstallSSH = async (updateOnly: boolean) => {
    if (!probe || installing) return;
    const enabledList = Object.entries(selectedClis)
      .filter(([, on]) => on)
      .map(([id]) => id);
    if (enabledList.length === 0) {
      toast.error(t("Select at least one coding agent to expose"));
      return;
    }
    setInstalling(true);
    setInstallSteps([
      updateOnly
        ? t("Updating exposed CLIs on {host}…", { host: probe.host })
        : t("Deploying & pairing {host}…", { host: probe.host }),
    ]);
    try {
      if (updateOnly) {
        await UpdateRemoteMachineCLIs(probe.host, enabledList);
        setInstallSteps([t("Updated CLIs on {host} and restarted background agent", { host: probe.host })]);
        toast.success(t("Updated {host} agents", { host: probe.suggestedName }));
        onRefresh();
      } else {
        const res = await InstallRemoteAgentSSH({
          host: probe.host,
          name: machineName.trim() || probe.suggestedName,
          enabledClis: enabledList,
          roots: probe.suggestedRoots ?? [],
          coreUrl: coreUrl.trim(),
        });
        setInstallSteps(res.steps ?? []);
        onRefresh();
        if (res.connected) {
          toast.success(t("{name} is now connected!", { name: res.name }));
          setTab("fleet");
        } else {
          toast.success(t("{name} joined; connecting in background…", { name: res.name }));
        }
      }
    } catch (e) {
      const msg = String(e instanceof Error ? e.message : e);
      setInstallSteps((prev) => [...prev, `Error: ${msg}`]);
      toast.error(msg);
    } finally {
      setInstalling(false);
    }
  };

  const doDisconnect = async (name: string) => {
    setBusyId(`machine:${name}`);
    try {
      await DisconnectLinkedMachine(name);
      onRefresh();
      toast.success(t("Disconnected {name}", { name }));
    } catch (e) {
      toast.error(String(e));
    } finally {
      setBusyId("");
    }
  };

  const doAddCustom = async () => {
    if (!customName.trim() || !customCmd.trim() || customSaving) return;
    setCustomSaving(true);
    try {
      await SaveCodingTool(
        "",
        new app.CodingToolEdit({
          kind: "custom",
          id: "",
          name: customName.trim(),
          command: customCmd.trim(),
          model: customModel.trim(),
          path: "",
          preset: "",
        }),
      );
      setCustomName("");
      setCustomCmd("");
      setCustomModel("");
      onRefresh();
      setTab("fleet");
      toast.success(t("Added custom coding agent"));
    } catch (e) {
      toast.error(String(e instanceof Error ? e.message : e));
    } finally {
      setCustomSaving(false);
    }
  };

  const leftSecs = joinCode?.code
    ? Math.max(0, Math.round((new Date(joinCode.expiresAt).getTime() - now) / 1000))
    : 0;
  const joinExpired = Boolean(joinCode?.code) && leftSecs === 0;

  return (
    <div className="cd-hub" data-testid="coding-agent-hub">
      <header className="cd-hub-head">
        <div className="cd-hub-title">
          <PlugIcon size={18} />
          <div>
            <h2>{t("Coding Agents")}</h2>
            <p>
              {t("{local} active on {host} · {remote} remote machines connected", {
                local: localReady.length,
                host: fleet?.hostName || "This Mac",
                remote: machines.length,
              })}
            </p>
          </div>
        </div>
        <div className="cd-hub-head-acts">
          <button
            type="button"
            className="cd-tb-btn"
            onClick={onRefresh}
            title={t("Refresh fleet")}
          >
            <RefreshCwIcon size={13} /> {t("Refresh")}
          </button>
          <button
            type="button"
            className="cd-pop-pri sm"
            onClick={() => setTab("connect")}
            data-testid="hub-connect-machine-cta"
          >
            <PlusIcon size={13} /> {t("Connect machine")}
          </button>
        </div>
      </header>

      <nav className="cd-hub-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "fleet"}
          className={tab === "fleet" ? "on" : ""}
          onClick={() => setTab("fleet")}
          data-testid="hub-tab-fleet"
        >
          <CpuIcon size={13} /> {t("Connected Fleet")}
          <em>{localReady.length + machines.reduce((n, m) => n + (m.clis?.length ?? 0), 0)}</em>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "connect"}
          className={tab === "connect" ? "on" : ""}
          onClick={() => setTab("connect")}
          data-testid="hub-tab-connect"
        >
          <LaptopIcon size={13} /> {t("Connect Remote Machine")}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "custom"}
          className={tab === "custom" ? "on" : ""}
          onClick={() => setTab("custom")}
          data-testid="hub-tab-custom"
        >
          <WrenchIcon size={13} /> {t("Custom CLI")}
        </button>
      </nav>

      <div className="cd-hub-body">
        {tab === "fleet" && (
          <div className="cd-hub-in">
            {/* Remote Connected Machines */}
            <section className="cd-hub-sec">
              <div className="cd-hub-sec-h">
                <span>{t("Remote machines")}</span>
                <button type="button" className="cd-hub-link" onClick={() => setTab("connect")}>
                  <PlusIcon size={12} /> {t("Add machine via SSH or code")}
                </button>
              </div>
              {machines.length === 0 ? (
                <div className="cd-hub-empty">
                  <div>
                    <b>{t("No remote machines connected yet")}</b>
                    <p>
                      {t("Connect another Mac (like a MacBook Air with Claude Code) or Linux devbox in one click over SSH / Tailscale.")}
                    </p>
                  </div>
                  <button type="button" className="cd-pop-pri sm" onClick={() => setTab("connect")}>
                    <LaptopIcon size={13} /> {t("Connect machine")}
                  </button>
                </div>
              ) : (
                <div className="cd-mach-grid">
                  {machines.map((m) => (
                    <div key={m.name} className="cd-mach-card" data-testid="hub-remote-machine">
                      <div className="cd-mach-top">
                        <span className="cd-mach-id">
                          <i className={`cd-dot ${m.online ? "done" : "failed"}`} />
                          <LaptopIcon size={14} />
                          <b>{m.name}</b>
                          <small>{m.host} · {m.os}/{m.arch}</small>
                        </span>
                        <span className="cd-mach-ops">
                          {(m.working > 0 || m.idle > 0) && (
                            <span className="cd-mach-act">
                              {m.working > 0 ? `${m.working} working` : `${m.idle} idle`}
                            </span>
                          )}
                          <button
                            type="button"
                            className="cd-mini-btn"
                            onClick={() => {
                              setTab("connect");
                              void inspectHost(m.name);
                            }}
                          >
                            {t("Edit CLIs")}
                          </button>
                          <button
                            type="button"
                            className="cd-ico-sm"
                            title={t("Disconnect machine")}
                            disabled={busyId === `machine:${m.name}`}
                            onClick={() => void doDisconnect(m.name)}
                          >
                            <UnplugIcon size={13} />
                          </button>
                        </span>
                      </div>
                      <div className="cd-mach-clis">
                        {m.clis.length === 0 ? (
                          <span className="cd-mach-none">{t("No CLIs enabled on this machine")}</span>
                        ) : (
                          m.clis.map((cli) => (
                            <button
                              key={cli}
                              type="button"
                              className="cd-cli-launch"
                              onClick={() => onStartWithAgent(`${cli}.${m.name}`)}
                              title={t("Start coding thread with {agent}", { agent: `${cli}.${m.name}` })}
                            >
                              <TerminalIcon size={11} />
                              <b>{cli}.{m.name}</b>
                              <PlayIcon size={10} />
                            </button>
                          ))
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* This Mac: Active & Disabled CLIs */}
            <section className="cd-hub-sec">
              <div className="cd-hub-sec-h">
                <span>{t("On this machine ({host})", { host: fleet?.hostName || "This Mac" })}</span>
                <span className="cd-hub-sub">{t("Toggle agents on/off or test live connectivity")}</span>
              </div>
              <div className="cd-cli-list">
                {[...localReady, ...localOff].map((item) => (
                  <div
                    key={item.id}
                    className={`cd-cli-row${item.off ? " off" : ""}`}
                    data-testid={`hub-local-${item.id}`}
                  >
                    <i className={`cd-dot ${item.off ? "" : "done"}`} />
                    <div className="cd-cli-info">
                      <div className="cd-cli-name">
                        <b>{item.name}</b>
                        <code>{item.id}</code>
                        {item.version && <small>{item.version}</small>}
                      </div>
                      <div className="cd-cli-path">{item.path || item.command}</div>
                    </div>

                    {item.tried && (
                      <span className={`cd-try-badge ${item.tried.ok ? "ok" : "bad"}`} title={item.tried.reason || item.tried.text}>
                        {item.tried.ok ? `✓ ${(item.tried.ms / 1000).toFixed(1)}s` : t("Failed")}
                      </span>
                    )}

                    <div className="cd-cli-acts">
                      {!item.off && (
                        <>
                          <button
                            type="button"
                            className="cd-mini-btn"
                            disabled={tryingId === item.id}
                            onClick={() => void testLocalTool(item)}
                          >
                            {tryingId === item.id ? t("Testing…") : t("Test")}
                          </button>
                          <button
                            type="button"
                            className="cd-mini-btn pri"
                            onClick={() => onStartWithAgent(item.id)}
                          >
                            <PlayIcon size={11} /> {t("Use")}
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        role="switch"
                        aria-checked={!item.off}
                        className={`cd-switch${!item.off ? " on" : ""}`}
                        disabled={busyId === item.id}
                        onClick={() => void toggleLocalTool(item)}
                        title={item.off ? t("Enable agent") : t("Disable agent")}
                      >
                        <span />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* Uninstalled CLIs with copyable install commands */}
            {localUninstalled.length > 0 && (
              <section className="cd-hub-sec">
                <div className="cd-hub-sec-h">
                  <span>{t("Install more coding CLIs")}</span>
                </div>
                <div className="cd-install-grid">
                  {localUninstalled.map((item) => (
                    <div key={item.id} className="cd-install-card">
                      <div>
                        <b>{item.name}</b>
                        <code>{item.id}</code>
                      </div>
                      {item.installCmd && (
                        <button
                          type="button"
                          className="cd-copy-cmd"
                          onClick={() => void copy(`inst:${item.id}`, item.installCmd!)}
                          title={item.installCmd}
                        >
                          <span>{item.installCmd}</span>
                          {copiedKey === `inst:${item.id}` ? <CheckIcon size={12} /> : <CopyIcon size={12} />}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}

        {tab === "connect" && (
          <div className="cd-hub-in">
            {/* 1-Click SSH Join Card */}
            <section className="cd-hub-card" data-testid="hub-ssh-card">
              <div className="cd-hub-card-h">
                <ServerIcon size={16} />
                <div>
                  <h3>{t("1-Click Connect via SSH")}</h3>
                  <p>
                    {t("Pick any Mac or Linux host from your ~/.ssh/config (or enter user@host). SuperLeo inspects its CLIs, deploys the agent binary, pairs it over Tailscale/LAN, and starts a background service automatically.")}
                  </p>
                </div>
              </div>

              {sshHosts.length > 0 && (
                <div className="cd-ssh-chips">
                  {sshHosts.slice(0, 14).map((h) => (
                    <button
                      key={h.alias}
                      type="button"
                      className={`cd-ssh-chip${sshHost === h.alias ? " on" : ""}${h.alreadyLinked ? " linked" : ""}`}
                      onClick={() => void inspectHost(h.alias)}
                      data-testid={`hub-ssh-chip-${h.alias}`}
                    >
                      <i className={`cd-dot ${h.alreadyLinked ? "done" : ""}`} />
                      <b>{h.alias}</b>
                      {h.hostName && <small>{h.hostName}</small>}
                    </button>
                  ))}
                </div>
              )}

              <div className="cd-ssh-input-row">
                <input
                  className="cd-pop-in"
                  value={sshHost}
                  onChange={(e) => setSshHost(e.target.value)}
                  placeholder={t("SSH alias or user@host (e.g. air, devbox, ubuntu@100.x.y.z)")}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void inspectHost(sshHost);
                  }}
                />
                <button
                  type="button"
                  className="cd-pop-pri"
                  disabled={!sshHost.trim() || probing}
                  onClick={() => void inspectHost(sshHost)}
                  data-testid="hub-ssh-probe-btn"
                >
                  {probing ? t("Inspecting…") : t("Inspect host")}
                </button>
              </div>

              {probeErr && <div className="cd-hub-err">{probeErr}</div>}

              {probe && (
                <div className="cd-probe-box" data-testid="hub-ssh-probe-result">
                  <div className="cd-probe-meta">
                    <b>{probe.hostName || probe.host}</b>
                    <span>{probe.os}/{probe.arch}</span>
                    {probe.canDirectCopy && <span className="ok">{t("Fast direct binary copy")}</span>}
                    {probe.alreadyJoined && <span className="ok">{t("Already paired")}</span>}
                  </div>

                  <div className="cd-probe-fields">
                    <label>
                      <span>{t("Machine name in SuperLeo")}</span>
                      <input
                        className="cd-pop-in"
                        value={machineName}
                        onChange={(e) => setMachineName(e.target.value)}
                      />
                    </label>
                    <label>
                      <span>{t("Core address to dial back")}</span>
                      <select
                        className="cd-pop-sel"
                        value={coreUrl}
                        onChange={(e) => setCoreUrl(e.target.value)}
                      >
                        {endpoints.map((ep) => (
                          <option key={ep.url} value={ep.url}>
                            {ep.ip} ({ep.label})
                          </option>
                        ))}
                        {coreUrl && !endpoints.some((e) => e.url === coreUrl) && (
                          <option value={coreUrl}>{coreUrl}</option>
                        )}
                      </select>
                    </label>
                  </div>

                  <div className="cd-probe-clis">
                    <div className="cd-probe-clis-h">
                      <span>{t("Select coding agents to expose from {host}", { host: machineName || probe.host })}</span>
                      <small>{t("{n} detected", { n: probe.clis.length })}</small>
                    </div>
                    {probe.clis.length === 0 ? (
                      <div className="cd-hub-sub">{t("No known coding CLIs found on PATH there yet.")}</div>
                    ) : (
                      <div className="cd-probe-cli-grid">
                        {probe.clis.map((c) => (
                          <label key={c.id} className={`cd-probe-cli${selectedClis[c.id] ? " on" : ""}`}>
                            <input
                              type="checkbox"
                              checked={Boolean(selectedClis[c.id])}
                              onChange={(e) => setSelectedClis((prev) => ({ ...prev, [c.id]: e.target.checked }))}
                            />
                            <div>
                              <b>{c.label}</b>
                              <code>{c.id}.{machineName || probe.suggestedName}</code>
                              {c.version && <small>{c.version}</small>}
                            </div>
                          </label>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="cd-probe-foot">
                    {probe.alreadyJoined && (
                      <button
                        type="button"
                        className="cd-pop-sec"
                        disabled={installing}
                        onClick={() => void doInstallSSH(true)}
                      >
                        {installing ? t("Updating…") : t("Update exposed CLIs")}
                      </button>
                    )}
                    <button
                      type="button"
                      className="cd-pop-pri"
                      disabled={installing}
                      onClick={() => void doInstallSSH(false)}
                      data-testid="hub-ssh-install-btn"
                    >
                      <SparklesIcon size={13} />
                      {installing
                        ? t("Connecting…")
                        : probe.alreadyJoined
                          ? t("Re-deploy & Re-pair")
                          : t("Install & Connect")}
                    </button>
                  </div>

                  {installSteps.length > 0 && (
                    <ul className="cd-install-steps">
                      {installSteps.map((s, i) => (
                        <li key={i}>
                          <CheckCircle2Icon size={12} /> {s}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </section>

            {/* Manual Pairing Code Card */}
            <section className="cd-hub-card">
              <div className="cd-hub-card-h">
                <RadioIcon size={16} />
                <div>
                  <h3>{t("Manual Join Command (No SSH needed)")}</h3>
                  <p>
                    {t("Run this command on any other Mac, Linux server, or container that already has the superleo binary installed.")}
                  </p>
                </div>
                <button
                  type="button"
                  className="cd-mini-btn"
                  disabled={joinBusy}
                  onClick={() => void mintJoinCode()}
                >
                  <RefreshCwIcon size={12} className={joinBusy ? "spin" : ""} /> {t("New code")}
                </button>
              </div>

              {!fleet?.doorReady && (
                <div className="cd-hub-err">{fleet?.doorError || t("Agent door is not listening on this instance.")}</div>
              )}

              {joinCode?.error && <div className="cd-hub-err">{joinCode.error}</div>}

              {joinCode?.code && (
                <div className="cd-join-cmds">
                  <div className="cd-join-meta">
                    <span>
                      {t("Pairing code:")} <b>{joinCode.code}</b>
                    </span>
                    <small>
                      {joinExpired
                        ? t("Expired — generate a new code")
                        : t("Expires in {m}:{s}", {
                            m: Math.floor(leftSecs / 60),
                            s: String(leftSecs % 60).padStart(2, "0"),
                          })}
                    </small>
                  </div>
                  {endpoints.map((ep) => {
                    const cmd = `superleo agent join ${ep.url} ${joinCode.code}`;
                    return (
                      <div key={ep.url} className={`cd-join-row${joinExpired ? " off" : ""}`}>
                        <span className={`cd-ep-tag ${ep.kind}`}>{ep.label}</span>
                        <code>{cmd}</code>
                        <button
                          type="button"
                          className="cd-ico-sm"
                          disabled={joinExpired}
                          onClick={() => void copy(ep.url, cmd)}
                          title={t("Copy command")}
                        >
                          {copiedKey === ep.url ? <CheckIcon size={13} /> : <CopyIcon size={13} />}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}

        {tab === "custom" && (
          <div className="cd-hub-in">
            <section className="cd-hub-card">
              <div className="cd-hub-card-h">
                <WrenchIcon size={16} />
                <div>
                  <h3>{t("Add Any Custom Coding CLI")}</h3>
                  <p>
                    {t("Wrap any command-line coding tool or wrapper script. Use {prompt} where the task goes and optional {model}.")}
                  </p>
                </div>
              </div>
              <div className="cd-custom-form">
                <label>
                  <span>{t("Display name")}</span>
                  <input
                    className="cd-pop-in"
                    value={customName}
                    onChange={(e) => setCustomName(e.target.value)}
                    placeholder="e.g. Gemini CLI, My Internal Agent"
                  />
                </label>
                <label>
                  <span>{t("Command template")}</span>
                  <input
                    className="cd-pop-in mono"
                    value={customCmd}
                    onChange={(e) => setCustomCmd(e.target.value)}
                    placeholder="e.g. gemini -m {model} -p {prompt} --yolo"
                  />
                </label>
                <label>
                  <span>{t("Default model (optional)")}</span>
                  <input
                    className="cd-pop-in mono"
                    value={customModel}
                    onChange={(e) => setCustomModel(e.target.value)}
                    placeholder="e.g. gemini-2.5-pro"
                  />
                </label>
                <div className="cd-probe-foot">
                  <button
                    type="button"
                    className="cd-pop-pri"
                    disabled={!customName.trim() || !customCmd.trim() || customSaving}
                    onClick={() => void doAddCustom()}
                  >
                    <PlusIcon size={13} /> {customSaving ? t("Saving…") : t("Add coding agent")}
                  </button>
                </div>
              </div>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
