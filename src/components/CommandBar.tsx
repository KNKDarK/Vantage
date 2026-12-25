import { useCallback, useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import type { Dashboard } from "../lib/types";
import { api, errorText } from "../lib/api";
import { mins, mmss, titleCase } from "../lib/format";
import { formatMinorUnits } from "../lib/money";
import { categoryLabel } from "../lib/schedule";
import { audio } from "../lib/audio";
import { rankName, type Currency } from "../lib/cockpit";
import { Chevron, Eye, EyeOff, Sparkles, Spinner, Timer } from "./icons";

type BlockRequest = { mins: number; platformId: string | null; nonce: number };

type Operator = {
  level: number;
  xp: number;
  xpMax: number;
  streak: number;
  multiplier: number;
};

type Props = {
  data: Dashboard;
  onSaved: (d: Dashboard) => void;
  notify: (message: string, tone: "ok" | "err") => void;
  onModal: (kind: "work" | "payout" | "note") => void;
  onReview: () => void;
  reviewing: boolean;
  blockRequest: BlockRequest | null;
  operator: Operator;
  currency: Currency;
  onToggleCurrency: () => void;
  sound: boolean;
  onToggleSound: () => void;
  onOpenVault: () => void;
  onEarn: (base: number, x?: number, y?: number, color?: string) => void;
  privacyMode: boolean;
  onTogglePrivacy: () => void;
  onWipeLogs: () => void;
  wipingLogs: boolean;
};

const PRESETS = [25, 30, 50, 90] as const;

export default function CommandBar({
  data,
  onSaved,
  notify,
  onModal,
  onReview,
  reviewing,
  blockRequest,
  operator,
  currency,
  onToggleCurrency,
  sound,
  onToggleSound,
  onOpenVault,
  onEarn,
  privacyMode,
  onTogglePrivacy,
  onWipeLogs,
  wipingLogs,
}: Props) {
  const platforms = data.platforms;
  const today = data.schedule.find((day) => day.dayIdx === data.todayIdx) ?? data.schedule[0] ?? null;
  const [confirmWipe, setConfirmWipe] = useState(false);

  const [platformId, setPlatformId] = useState(platforms[0]?.platformId ?? "");
  const [preset, setPreset] = useState<number>(50);
  const [running, setRunning] = useState(false);
  const [spent, setSpent] = useState(0);
  const [bossFight, setBossFight] = useState(false);
  const spentRef = useRef(0);
  const startedAt = useRef<number | null>(null);

  useEffect(() => {
    if (!platformId && platforms[0]) setPlatformId(platforms[0].platformId);
  }, [platforms, platformId]);

  const total = preset * 60;
  const remaining = Math.max(0, Math.round(total - spent));
  const progress = total > 0 ? Math.min(1, spent / total) : 0;
  const ringLen = 153.938;

  const finish = useCallback(
    async (auto: boolean, seconds: number) => {
      startedAt.current = null;
      spentRef.current = 0;
      setRunning(false);
      setSpent(0);

      const secs = Math.min(total, Math.max(0, seconds));
      if (secs < 30) {
        notify("Sprint reset — under 30s is not logged.", "err");
        return;
      }
      if (!platformId) {
        notify("Pick a mission track before claiming.", "err");
        return;
      }

      const minsLogged = Math.max(1, Math.round(secs / 60));
      try {
        const d = await api.logWork(platformId, minsLogged, true, null);
        onSaved(d);
        const bonus = bossFight ? 250 : 150;
        onEarn(minsLogged * 3 + bonus, window.innerWidth * 0.55, 96, "#00FF9D");
        notify(
          auto
            ? `Reactor complete — logged ${minsLogged}m on ${titleCase(platformId)}.`
            : `Sprint claimed — logged ${minsLogged}m on ${titleCase(platformId)}.`,
          "ok"
        );
      } catch (err) {
        notify(errorText(err), "err");
      }
    },
    [bossFight, notify, onEarn, onSaved, platformId, total]
  );

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      if (startedAt.current == null) return;
      const next = spentRef.current + (Date.now() - startedAt.current) / 1000;
      setSpent(next);
      if (next >= total) void finish(true, total);
    }, 250);
    return () => window.clearInterval(id);
  }, [running, total, finish]);

  const resetTimer = useCallback((nextPreset?: number) => {
    startedAt.current = null;
    spentRef.current = 0;
    setRunning(false);
    setSpent(0);
    if (nextPreset !== undefined) setPreset(nextPreset);
  }, []);

  const start = useCallback(() => {
    if (running) {
      if (startedAt.current != null) {
        spentRef.current += (Date.now() - startedAt.current) / 1000;
        startedAt.current = null;
      }
      setSpent(spentRef.current);
      setRunning(false);
      audio.click();
      return;
    }
    if (spentRef.current >= total) resetTimer();
    startedAt.current = Date.now();
    setRunning(true);
    audio.ignite();
  }, [running, total, resetTimer]);

  // Keep the tray tooltip in sync with the focus timer state.
  useEffect(() => {
    const label = running ? `Focus · ${titleCase(platformId || "general")} · ${preset}m` : "";
    void api.syncTrayState(running, label).catch(() => {});
  }, [running, platformId, preset]);

  // Tray menu actions arrive as events. Keep the current handler in a ref so
  // the listener stays registered once and never misses an action.
  const trayHandler = useRef<(action: string) => void>(() => {});
  useEffect(() => {
    trayHandler.current = (action) => {
      if (action === "start") {
        if (!running) start();
      } else if (action === "pause") {
        // `start` is the toggle: it pauses while the timer is running.
        if (running) start();
      } else if (action === "stop") {
        if (!running && spentRef.current <= 0) return;
        const extra =
          running && startedAt.current != null
            ? (Date.now() - startedAt.current) / 1000
            : 0;
        void finish(false, spentRef.current + extra);
      }
    };
  });

  useEffect(() => {
    let unlisten: (() => void) | null = null;
    let cancelled = false;
    void listen<string>("tray-timer", (event) => trayHandler.current(event.payload))
      .then((stop) => {
        if (cancelled) stop();
        else unlisten = stop;
      })
      .catch(() => {
        // Outside the desktop shell, tray events are unavailable.
      });
    return () => {
      cancelled = true;
      if (unlisten) unlisten();
    };
  }, []);

  // A "Start Block" click loads that day's minutes and suggested platform here.
  const handledBlock = useRef<number | null>(null);
  useEffect(() => {
    if (!blockRequest || handledBlock.current === blockRequest.nonce) return;
    handledBlock.current = blockRequest.nonce;
    if (running) {
      notify("Pause or claim the reactor before loading a block.", "err");
      return;
    }
    resetTimer(blockRequest.mins);
    if (blockRequest.platformId && platforms.some((p) => p.platformId === blockRequest.platformId)) {
      setPlatformId(blockRequest.platformId);
    }
  }, [blockRequest, running, platforms, notify, resetTimer]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "Space" || e.repeat) return;
      const tag = (document.activeElement?.tagName ?? "").toUpperCase();
      if (["INPUT", "TEXTAREA", "SELECT", "BUTTON"].includes(tag)) return;
      if (document.querySelector('[data-hud-modal="open"]')) return;
      e.preventDefault();
      start();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [start]);

  const totalMins = data.kpis.totalMins;
  const xpPct = Math.min(100, (operator.xp / operator.xpMax) * 100);

  return (
    <div className="space-y-5">
      {/* 1. TOP TELEMETRY STRIP */}
      <div className="hud-panel hud-cut-sm flex flex-wrap items-center justify-between gap-3 border-cyan-500/20 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-3 sm:gap-5">
          <div className="flex items-center gap-2.5">
            <div className="border border-cyan-400/40 bg-cyan-400/15 px-2 py-0.5 font-display text-xs font-bold uppercase tracking-wider text-cyan-300">
              LVL <span className="num">{operator.level}</span>
            </div>
            <span className="font-display text-xs font-bold uppercase tracking-widest text-white sm:text-sm">
              {rankName(operator.level)}
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <div className="relative h-2.5 w-32 overflow-hidden border border-white/10 bg-black/80 p-0.5 sm:w-44">
              <div
                className="h-full bg-gradient-to-r from-cyan-400 via-violet-500 to-fuchsia-500 shadow-[0_0_12px_#00F0FF] transition-all duration-500"
                style={{ width: `${xpPct}%` }}
              />
            </div>
            <span className="num font-mono text-[11px] font-semibold text-cyan-300">
              {operator.xp.toLocaleString()} / {operator.xpMax.toLocaleString()} XP
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] sm:gap-3">
          <div className="flex items-center gap-1.5 border border-amber-400/35 bg-amber-500/10 px-2.5 py-1 text-amber-300">
            <span>🔥</span>
            <span className="font-bold tracking-wider">
              {operator.streak}D STREAK {"//"} {operator.multiplier.toFixed(1)}x XP
            </span>
          </div>

          <button
            type="button"
            onClick={onToggleCurrency}
            title="Toggle USD / INR yield telemetry"
            className="num flex cursor-pointer items-center gap-1.5 border border-emerald-400/35 bg-emerald-500/10 px-2.5 py-1 text-emerald-300 transition hover:bg-emerald-500/20"
          >
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
            <span>
              YIELD:{" "}
              <span className={privacyMode ? "privacy-mask" : undefined}>
                {currency === "USD"
                  ? formatMinorUnits(data.kpis.totalUsdCents, "USD")
                  : formatMinorUnits(data.kpis.totalInrPaise, "INR")}{" "}
                <span className="text-emerald-200/70">
                  ({currency === "USD"
                    ? formatMinorUnits(data.kpis.usdCentsPerHr, "USD")
                    : formatMinorUnits(data.kpis.blendedInrPaisePerHr, "INR")}/hr)
                </span>
              </span>
            </span>
          </button>

          <div className="hidden items-center gap-2 border border-violet-400/30 bg-violet-500/10 px-2.5 py-1 text-violet-200 lg:flex">
            <span className="h-1.5 w-1.5 animate-ping rounded-full bg-cyan-400" />
            <span>
              LEDGER: <strong className="text-cyan-300">ONLINE</strong>
            </span>
            <span className="text-slate-600">|</span>
            <span className="num text-emerald-300">{mins(totalMins)}</span>
            <span className="text-slate-600">|</span>
            <span className="num text-slate-300">{data.kpis.activePlatforms} ACTIVE</span>
          </div>

          <div
            className="hidden items-center gap-2 border border-cyan-400/25 bg-black/70 px-2.5 py-1 text-slate-300 md:flex"
            title="Local llama-server co-pilot state, taken from the last digest run"
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                data.digest ? "bg-emerald-400" : "animate-pulse bg-amber-400"
              }`}
            />
            <span>
              LLM:{" "}
              <strong className={data.digest ? "text-emerald-300" : "text-amber-300"}>
                {data.digest ? "DIGEST READY" : "STANDBY"}
              </strong>
            </span>
            <span className="text-slate-600">|</span>
            <span className="text-slate-400">LOCAL</span>
          </div>

          <button
            type="button"
            onClick={onToggleSound}
            title="Toggle tactical HUD audio"
            className="flex cursor-pointer items-center gap-1.5 border border-white/15 bg-white/5 px-2.5 py-1 text-slate-200 transition hover:bg-white/10"
          >
            <span>{sound ? "🔊" : "🔇"}</span>
            <span className="hidden sm:inline">{sound ? "SFX ON" : "MUTED"}</span>
          </button>
        </div>
      </div>

      {/* 2. TACTICAL REACTOR DECK */}
      <header className="hud-panel hud-cut reticle-box p-4 sm:p-5">
        <div className="flex flex-col justify-between gap-5 xl:flex-row xl:items-center">
          <div className="flex items-center gap-4">
            <div className="hud-cut-sm relative flex h-12 w-12 items-center justify-center border border-cyan-400/45 bg-cyan-400/10 shadow-[0_0_25px_-4px_rgba(0,240,255,0.45)]">
              <svg className="h-7 w-7 text-cyan-300" viewBox="0 0 24 24" fill="none">
                <path d="M3 5L12 20L21 5" stroke="currentColor" strokeWidth="2.4" strokeLinecap="square" />
                <path d="M8 5L12 12L16 5" stroke="#FF2A5F" strokeWidth="2" strokeLinecap="square" />
              </svg>
            </div>
            <div>
              <div className="flex items-center gap-2.5">
                <h1 className="font-display text-xl font-bold uppercase tracking-wider text-white sm:text-2xl">
                  VANTAGE <span className="text-cyan-400">//</span>{" "}
                  <span className="bg-gradient-to-r from-cyan-300 via-white to-violet-300 bg-clip-text text-transparent">
                    OVERDRIVE
                  </span>
                </h1>
                <span className="border border-rose-500/35 bg-rose-500/15 px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-widest text-rose-300">
                  TACTICAL OS
                </span>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-2 font-mono text-xs text-slate-400">
                <span className="text-cyan-300/90">{data.today}</span>
                <span>{"//"}</span>
                <span>
                  {today?.dayName ?? "DAY"} · {categoryLabel(today?.category).toUpperCase()}
                </span>
                <span className="hidden text-slate-600 sm:inline">{"//"}</span>
                <span className="hidden text-emerald-400 sm:inline">DB SYNCED</span>
              </div>
            </div>
          </div>

          <div
            id="reactor-chassis"
            className={`hud-cut-sm flex flex-wrap items-center justify-between gap-3 border border-cyan-500/25 bg-black/70 px-4 py-3 transition-all duration-300 lg:justify-center sm:gap-4 ${
              running ? "reactor-active border-cyan-400/60 shadow-[0_0_28px_-6px_rgba(0,240,255,0.4)]" : ""
            } ${bossFight ? "boss-mode-active" : ""}`}
          >
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-widest text-cyan-400">
                <span className="h-1.5 w-1.5 bg-cyan-400" />
                <span>MISSION TRACK</span>
              </div>
              <div className="relative">
                <select
                  value={platformId}
                  disabled={running}
                  onChange={(e) => {
                    setPlatformId(e.target.value);
                    audio.click();
                  }}
                  className="cursor-pointer appearance-none border border-cyan-400/30 bg-cyber-elevated px-3 py-1.5 pr-7 font-display text-xs font-bold uppercase tracking-wider text-white outline-none transition hover:bg-slate-800 focus:border-cyan-400 disabled:opacity-60 [&>option]:bg-slate-900"
                >
                  {platforms.map((platform) => (
                    <option key={platform.platformId} value={platform.platformId}>
                      {titleCase(platform.platformId)}
                    </option>
                  ))}
                </select>
                <Chevron className="pointer-events-none absolute right-2 top-1/2 h-3 w-3 -translate-y-1/2 text-slate-500" />
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2 font-mono text-[10px] uppercase tracking-widest text-slate-400">
                <span>SPRINT CELL</span>
                <button
                  type="button"
                  onClick={() => {
                    setBossFight((value) => !value);
                    if (bossFight) audio.click();
                    else audio.ignite();
                  }}
                  className={`cursor-pointer border px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider transition ${
                    bossFight
                      ? "border-rose-500/50 bg-rose-500 text-black"
                      : "border-rose-500/40 bg-rose-500/10 text-rose-300 hover:bg-rose-500/25"
                  }`}
                >
                  ☠ BOSS FIGHT: {bossFight ? "ON" : "OFF"}
                </button>
              </div>
              <div className="flex items-center gap-1 border border-white/10 bg-cyber-panel p-1" id="sprint-presets">
                {PRESETS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    disabled={running}
                    onClick={() => {
                      resetTimer(p);
                      audio.click();
                    }}
                    className={`px-2 py-1 font-mono text-[11px] transition disabled:opacity-50 ${
                      preset === p
                        ? "border border-cyan-400/50 bg-cyan-400/20 font-bold text-cyan-200"
                        : "text-slate-400 hover:text-white"
                    }`}
                  >
                    {p}m{p === 30 ? " POMO" : ""}
                  </button>
                ))}
                {!(PRESETS as readonly number[]).includes(preset) ? (
                  <span className="border border-cyan-400/50 bg-cyan-400/20 px-2 py-1 font-mono text-[11px] font-bold text-cyan-200">
                    {preset}m
                  </span>
                ) : null}
              </div>
            </div>

            <div className="flex items-center gap-3 pl-1">
              <div className="relative flex h-14 w-14 items-center justify-center">
                <svg className="h-14 w-14 -rotate-90" viewBox="0 0 60 60">
                  <circle
                    cx="30"
                    cy="30"
                    r="27"
                    stroke="rgba(0,240,255,0.22)"
                    strokeWidth="1.2"
                    strokeDasharray="4 3"
                    fill="none"
                    className="reactor-spin"
                  />
                  <circle
                    cx="30"
                    cy="30"
                    r="22"
                    stroke="rgba(168,85,247,0.28)"
                    strokeWidth="1"
                    strokeDasharray="2 5"
                    fill="none"
                    className="reactor-spin-rev"
                  />
                  <circle
                    cx="30"
                    cy="30"
                    r="24.5"
                    stroke={bossFight ? "#FF2A5F" : "#00F0FF"}
                    strokeWidth="3"
                    strokeLinecap="butt"
                    fill="none"
                    strokeDasharray={ringLen}
                    strokeDashoffset={ringLen * progress}
                    className="transition-all duration-500"
                  />
                </svg>
                <span className="num absolute font-mono text-xs font-extrabold tracking-tight text-white">
                  {mmss(remaining)}
                </span>
              </div>

              <div className="flex flex-col gap-1.5">
                <button
                  type="button"
                  onClick={start}
                  className="cursor-pointer bg-cyan-400 px-3.5 py-1.5 font-display text-xs font-bold uppercase tracking-wider text-black shadow-[0_0_20px_rgba(0,240,255,0.45)] transition hover:bg-cyan-300 active:scale-95"
                >
                  {running ? "❚❚ PAUSE REACTOR" : spent > 0 ? "▶ RESUME SPRINT" : "▶ IGNITE SPRINT"}
                </button>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void finish(false, spent)}
                    title="Finish sprint and claim XP"
                    className="flex-1 cursor-pointer border border-emerald-400/35 bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-emerald-300 transition hover:bg-emerald-500/30"
                  >
                    CLAIM {bossFight ? "+250" : "+150"} XP
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      resetTimer();
                      audio.click();
                    }}
                    title="Reset reactor"
                    className="cursor-pointer border border-white/10 bg-white/5 px-2 py-0.5 font-mono text-[10px] text-slate-400 transition hover:bg-white/10 hover:text-white"
                  >
                    RST
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                audio.click();
                onModal("work");
              }}
              className="cursor-pointer border border-cyan-500/25 bg-cyber-elevated px-3 py-2 font-display text-xs font-semibold uppercase tracking-wider text-slate-100 transition hover:border-cyan-400 hover:bg-slate-800"
            >
              <span className="inline-flex items-center gap-1.5">
                <Timer className="h-3.5 w-3.5" /> + LOG WORK
              </span>
              <span className="ml-1 font-mono text-[10px] text-cyan-400">[L]</span>
            </button>

            <button
              type="button"
              onClick={() => {
                audio.click();
                onModal("payout");
              }}
              className="cursor-pointer border border-emerald-500/25 bg-cyber-elevated px-3 py-2 font-display text-xs font-semibold uppercase tracking-wider text-emerald-200 transition hover:border-emerald-400 hover:bg-slate-800"
            >
              <span className="font-mono text-[12px] leading-none text-emerald-400">$</span> RECORD PAYOUT
              <span className="ml-1 font-mono text-[10px] text-emerald-400">[P]</span>
            </button>

            <button
              type="button"
              onClick={() => {
                audio.click();
                onModal("note");
              }}
              className="cursor-pointer border border-violet-500/25 bg-cyber-elevated px-3 py-2 font-display text-xs font-semibold uppercase tracking-wider text-violet-200 transition hover:border-violet-400 hover:bg-slate-800"
            >
              + QUICK NOTE <span className="ml-1 font-mono text-[10px] text-violet-400">[N]</span>
            </button>

            <button
              type="button"
              onClick={onReview}
              disabled={reviewing}
              className="overdrive-btn flex cursor-pointer items-center gap-2 px-4 py-2 font-display text-xs font-bold uppercase tracking-wider text-white transition disabled:opacity-60"
            >
              {reviewing ? <Spinner className="h-3.5 w-3.5" /> : <Sparkles className="h-3.5 w-3.5" />}
              <span>{reviewing ? "SYNTHESIZING…" : "CO-PILOT LLM DEBRIEF"}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                audio.click();
                onTogglePrivacy();
              }}
              aria-pressed={privacyMode}
              aria-label={privacyMode ? "Disable privacy mode" : "Enable privacy mode"}
              aria-keyshortcuts="Control+Shift+P"
              className={`flex cursor-pointer items-center gap-1.5 border px-3 py-2 font-mono text-xs font-bold uppercase tracking-wider transition ${
                privacyMode
                  ? "border-amber-400/60 bg-amber-500/20 text-amber-200 hover:bg-amber-500/30"
                  : "border-white/15 bg-cyber-elevated text-slate-300 hover:border-cyan-400/50 hover:text-white"
              }`}
              title={
                privacyMode
                  ? "Privacy mode on (Ctrl+Shift+P). Click to reveal amounts, notes and rig names."
                  : "Privacy mode off (Ctrl+Shift+P). Click to blur amounts, notes and rig names."
              }
            >
              {privacyMode ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              <span>{privacyMode ? "PRIVACY ON" : "PRIVACY OFF"}</span>
            </button>

            {confirmWipe ? (
              <div className="flex items-center gap-1.5 border border-rose-500/50 bg-rose-950/50 px-2 py-1">
                <span className="font-mono text-[10px] font-bold uppercase text-rose-200">
                  WIPE LOGS?
                </span>
                <button
                  type="button"
                  disabled={wipingLogs}
                  onClick={() => {
                    audio.click();
                    setConfirmWipe(false);
                    onWipeLogs();
                  }}
                  className="cursor-pointer border border-rose-400/60 bg-rose-500/30 px-2 py-1 font-mono text-[10px] font-bold uppercase text-rose-100 transition hover:bg-rose-500/50 disabled:opacity-50"
                >
                  {wipingLogs ? "WIPING…" : "CONFIRM"}
                </button>
                <button
                  type="button"
                  disabled={wipingLogs}
                  onClick={() => {
                    audio.click();
                    setConfirmWipe(false);
                  }}
                  className="cursor-pointer border border-white/15 bg-white/5 px-2 py-1 font-mono text-[10px] uppercase text-slate-300 transition hover:bg-white/10"
                >
                  CANCEL
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={wipingLogs}
                onClick={() => {
                  audio.click();
                  setConfirmWipe(true);
                }}
                className="cursor-pointer border border-rose-500/30 bg-cyber-elevated px-3 py-2 font-mono text-xs font-bold uppercase tracking-wider text-rose-300 transition hover:border-rose-400 hover:bg-rose-950/40 disabled:opacity-50"
                title="Wipe personal logs, payouts, and digests while keeping rigs"
              >
                WIPE LOGS
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                audio.click();
                onOpenVault();
              }}
              className="cursor-pointer border border-cyan-400/35 bg-cyber-elevated px-3 py-2 font-mono text-xs font-bold uppercase tracking-wider text-cyan-200 transition hover:border-cyan-400 hover:bg-slate-800"
              title="Backups, Integrity, CSV/JSON Exports, Currency & Timezone"
            >
              VAULT &amp; PREFS
            </button>
          </div>
        </div>
      </header>
    </div>
  );
}
