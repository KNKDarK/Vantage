import { useCallback, useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { api, errorText } from "./lib/api";
import OperatorLogin from "./components/OperatorLogin";
import WorkspaceSetup from "./components/WorkspaceSetup";
import type {
  ClientState,
  Dashboard,
  DebriefResult,
  Note,
  NoteFilter,
  OperatorState,
  Toast,
  TodoItem,
  UserPreferences,
  OperatorGate,
  WorkspaceState,
} from "./lib/types";
import { clientLoadPlan, type ClientLoadMode } from "./lib/sessionLoad";
import { longDate } from "./lib/format";
import { dayPlatforms, type ScheduleDayPatch } from "./lib/schedule";
import { audio } from "./lib/audio";
import {
  CURRENCY_KEY,
  SOUND_KEY,
  STREAK_KEY,
  XP_KEY,
  XP_PER_LEVEL,
  isoDay,
  multiplierFor,
  readNumber,
  registerVisit,
  seedXp,
  streakFromDays,
  type Currency,
} from "./lib/cockpit";
import { loadTodos as parseTodos, TODO_STORAGE_KEY } from "./lib/todos";
import { buildRigLabels, maskRigName, readPrivacyMask, writePrivacyMask } from "./lib/privacy";
import Ambient from "./components/Ambient";
import CommandBar from "./components/CommandBar";
import GoalsPanel from "./components/GoalsPanel";
import EarningsLedger from "./components/EarningsLedger";
import TodayBlock from "./components/TodayBlock";
import PipelineStrip from "./components/PipelineStrip";
import PlatformBoard from "./components/PlatformBoard";
import NotFinished from "./components/NotFinished";
import TodoList from "./components/TodoList";
import NotesTimeline from "./components/NotesTimeline";
import DataVaultModal from "./components/DataVaultModal";
import { LogWorkModal, PayoutModal, QuickNoteModal } from "./components/Modals";
import QuickCapture from "./components/QuickCapture";
import { Floaters, Toasts, type Floater } from "./components/ui";
import { Spinner } from "./components/icons";

type ModalKind = "work" | "payout" | "note" | "vault" | "capture" | null;

const UNFINISHED_STATUSES = new Set(["pending", "assessment"]);

function readCurrency(): Currency {
  return localStorage.getItem(CURRENCY_KEY) === "INR" ? "INR" : "USD";
}

function readSound(): boolean {
  return localStorage.getItem(SOUND_KEY) !== "0";
}

export default function App() {
  const [data, setData] = useState<Dashboard | null>(null);
  const [notes, setNotes] = useState<Note[]>([]);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<NoteFilter>("all");
  const [notesLoading, setNotesLoading] = useState(false);
  const [modal, setModal] = useState<ModalKind>(null);
  const [reviewing, setReviewing] = useState(false);
  const [wipingLogs, setWipingLogs] = useState(false);
  const [busyMetric, setBusyMetric] = useState<string | null>(null);
  const [blockRequest, setBlockRequest] = useState<{
    mins: number;
    platformId: string | null;
    nonce: number;
  } | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [fatal, setFatal] = useState<string | null>(null);
  const [gate, setGate] = useState<OperatorGate | null>(null);
  const [gateError, setGateError] = useState<string | null>(null);
  const [gateLoaded, setGateLoaded] = useState(false);
  const [sessionActive, setSessionActive] = useState(false);

  const [currency, setCurrency] = useState<Currency>(readCurrency);
  const [timezone, setTimezone] = useState<string>("local");
  const [sound, setSound] = useState(readSound);
  const [privacyMode, setPrivacyMode] = useState(readPrivacyMask);
  const [prefs, setPrefs] = useState<UserPreferences | null>(null);
  const [workspace, setWorkspace] = useState<WorkspaceState | null>(null);
  const [xp, setXp] = useState(() => readNumber(XP_KEY, 0));
  const [streak, setStreak] = useState(1);
  const [combo, setCombo] = useState(1);
  const [floaters, setFloaters] = useState<Floater[]>([]);
  const [todos, setTodos] = useState<TodoItem[] | undefined>(undefined);
  const [debriefReason, setDebriefReason] = useState<string | undefined>(undefined);
  const [debriefResult, setDebriefResult] = useState<DebriefResult | null | undefined>(undefined);

  const hadStoredXp = useRef(localStorage.getItem(XP_KEY) !== null);
  const seeded = useRef(false);
  const lastLevel = useRef<number | null>(null);
  const sqlHydrated = useRef(false);

  const notify = useCallback((message: string, tone: "ok" | "err") => {
    const id = Date.now() + Math.random();
    setToasts((current) => [...current.slice(-2), { id, message, tone }]);
    window.setTimeout(() => setToasts((current) => current.filter((item) => item.id !== id)), 3800);
  }, []);

  const absorb = useCallback((dashboard: Dashboard) => {
    setData(dashboard);
    setNotes(dashboard.notes);
    setFatal(null);
  }, []);

  const loadGate = useCallback(async () => {
    setGateError(null);
    try {
      setGate(await api.getOperatorGate());
    } catch (err) {
      setGateError(errorText(err));
    } finally {
      setGateLoaded(true);
    }
  }, []);

  useEffect(() => { void loadGate(); }, [loadGate]);

  const refresh = useCallback(async () => {
    try {
      absorb(await api.getDashboard());
    } catch (err) {
      setFatal(errorText(err));
    }
  }, [absorb]);

  useEffect(() => {
    if (sessionActive) void refresh();
  }, [refresh, sessionActive]);

  // Global quick-capture hotkey (registered in Rust) opens the capture modal.
  useEffect(() => {
    let unlisten: (() => void) | null = null;
    let cancelled = false;
    void listen("quick-capture", () => setModal("capture"))
      .then((stop) => {
        if (cancelled) stop();
        else unlisten = stop;
      })
      .catch(() => {
        // Outside the desktop shell, global hotkey events are unavailable.
      });
    return () => {
      cancelled = true;
      if (unlisten) unlisten();
    };
  }, []);

  // Report a legacy `%LOCALAPPDATA%\me` database that was left alone because
  // both locations exist. Informational only; the dashboard still loads.
  useEffect(() => {
    void (async () => {
      if (!sessionActive) return;
      try {
        const status = await api.startupStatus();
        if (status.legacyStatus === "conflict" || status.legacyStatus === "failed") {
          notify(status.legacyMessage ?? "Existing Vantage data needs attention.", "err");
        }
      } catch {
        // Outside the desktop shell: the dashboard call reports real errors.
      }
    })();
  }, [notify, sessionActive]);

  // One-time idempotent migration of localStorage todos/rewards/prefs into SQLite.
  // Restore reloads SQLite directly and skips migration and visit registration.
  const hydrateClientState = useCallback(async (mode: ClientLoadMode = "startup") => {
    const plan = clientLoadPlan(mode);
    try {
      let state: ClientState;
      if (plan.migrateLocalStorage) {
        const legacyTodos = parseTodos(localStorage.getItem(TODO_STORAGE_KEY));
        const rawDays = localStorage.getItem(STREAK_KEY);
        let visitDays: string[] = [];
        try {
          const parsed = rawDays ? (JSON.parse(rawDays) as unknown) : [];
          if (Array.isArray(parsed)) visitDays = parsed.filter((d): d is string => typeof d === "string");
        } catch {
          visitDays = [];
        }
        const rawDebriefResult = localStorage.getItem("vantage.debrief.result");
        let debriefRes: DebriefResult | null = null;
        try {
          debriefRes = rawDebriefResult ? (JSON.parse(rawDebriefResult) as DebriefResult) : null;
        } catch {
          debriefRes = null;
        }
        const rawXp = localStorage.getItem(XP_KEY);
        state = await api.migrateLocalStorage({
          todos: legacyTodos,
          xp: rawXp !== null ? readNumber(XP_KEY, 0) : undefined,
          visitDays,
          currency: localStorage.getItem(CURRENCY_KEY) === "INR" ? "INR" : localStorage.getItem(CURRENCY_KEY) === "USD" ? "USD" : undefined,
          soundEnabled: localStorage.getItem(SOUND_KEY) !== null ? localStorage.getItem(SOUND_KEY) !== "0" : undefined,
          debriefReason: localStorage.getItem("vantage.debrief.reason") ?? undefined,
          debriefResult: debriefRes ?? undefined,
        });
      } else {
        state = await api.getClientState();
      }
      const visited: OperatorState = plan.registerVisit
        ? await api.registerVisit(isoDay(new Date(), state.preferences.timezone))
        : state.operator;
      sqlHydrated.current = true;
      setTodos(state.todos);
      setXp(visited.xp);
      setStreak(streakFromDays(visited.visitDays, new Date(), state.preferences.timezone));
      setDebriefReason(visited.debriefReason);
      setDebriefResult(visited.debriefResult);
      setCurrency(state.preferences.currency);
      setTimezone(state.preferences.timezone);
      setSound(state.preferences.soundEnabled);
      setPrefs(state.preferences);
      try {
        const ws = await api.getWorkspace();
        setWorkspace(ws);
      } catch {
        // get_workspace is registered; failure here should not strand the UI.
        setWorkspace({ onboarded: false, focusAreas: [], sites: [], currency: "USD", weeklyTargetHours: 22, energyMatrix: {} });
        notify("Could not load workspace setup. Showing Get Started.", "err");
      }
    } catch (err) {
      if (plan.registerVisit) setStreak(registerVisit());
      // Never strand the UI on the loading screen: fall back to a clean start.
      setPrefs((prev) => prev ?? {
        currency: readCurrency(),
        timezone: "local",
        soundEnabled: readSound(),
        theme: "tactical-dark",
        weekStartDay: "mon",
        productivityGoalHours: 4,
        preferredCategories: [],
        preferredPlatforms: [],
        onboardingCompleted: false,
        displayName: "",
        language: "en",
        country: "",
        dateFormat: "auto",
        notificationEnabled: false,
        focusSessionMins: 25,
        monthlyEarningsTargetMinor: 0,
      });
      setWorkspace((prev) => prev ?? { onboarded: false, focusAreas: [], sites: [], currency: "USD", weeklyTargetHours: 22, energyMatrix: {} });
      notify(`Startup state could not be loaded. ${errorText(err)}`, "err");
    }
  }, [notify]);

  useEffect(() => {
    if (sessionActive) void hydrateClientState("startup");
  }, [hydrateClientState, sessionActive]);

  useEffect(() => {
    audio.enabled = sound;
    localStorage.setItem(SOUND_KEY, sound ? "1" : "0");
  }, [sound]);

  useEffect(() => {
    writePrivacyMask(privacyMode);
  }, [privacyMode]);

  useEffect(() => {
    localStorage.setItem(CURRENCY_KEY, currency);
  }, [currency]);

  useEffect(() => {
    localStorage.setItem(XP_KEY, String(xp));
  }, [xp]);

  // Seed the operator score once from the ledger that already exists.
  useEffect(() => {
    if (!data || seeded.current) return;
    seeded.current = true;
    if (!hadStoredXp.current && xp === 0) {
      const initial = seedXp(data);
      if (initial > 0) {
        setXp(initial);
        if (sqlHydrated.current) {
          void api.addXp(initial).catch(() => {});
        }
      }
    }
  }, [data, xp]);

  const multiplier = multiplierFor(streak);
  const level = Math.floor(xp / XP_PER_LEVEL) + 1;
  const xpInLevel = xp % XP_PER_LEVEL;

  useEffect(() => {
    if (lastLevel.current === null) {
      lastLevel.current = level;
      return;
    }
    if (level > lastLevel.current) {
      notify(`RANK UP! OPERATOR LVL ${level} UNLOCKED`, "ok");
      audio.synthSweep();
    }
    lastLevel.current = level;
  }, [level, notify]);

  const award = useCallback(
    (base: number, x?: number, y?: number, color = "#00F0FF") => {
      if (!Number.isFinite(base) || base <= 0) return;
      const amount = Math.max(1, Math.round(base * multiplier));
      setXp((current) => current + amount);
      if (sqlHydrated.current) {
        void api.addXp(amount).then((op) => setXp(op.xp)).catch(() => {});
      }
      const id = Date.now() + Math.random();
      setFloaters((current) => [
        ...current.slice(-6),
        {
          id,
          amount,
          x: x ?? window.innerWidth / 2,
          y: y ?? 140,
          color,
        },
      ]);
      window.setTimeout(() => {
        setFloaters((current) => current.filter((item) => item.id !== id));
      }, 1200);
      audio.comboHit();
    },
    [multiplier]
  );

  const triggerShake = useCallback(() => {
    const shell = document.getElementById("cockpit-shell");
    if (!shell) return;
    shell.classList.remove("shake-hit");
    void shell.offsetWidth;
    shell.classList.add("shake-hit");
  }, []);

  useEffect(() => {
    if (!data) return;
    const pristine = query.trim() === "" && filter === "all";
    if (pristine) {
      setNotes(data.notes);
      setNotesLoading(false);
      return;
    }
    let cancelled = false;
    setNotesLoading(true);
    const handle = window.setTimeout(async () => {
      try {
        const result = await api.listNotes(
          query.trim() === "" ? null : query.trim(),
          filter === "all" ? null : filter
        );
        if (!cancelled) setNotes(result);
      } catch (err) {
        if (!cancelled) notify(errorText(err), "err");
      } finally {
        if (!cancelled) setNotesLoading(false);
      }
    }, 220);
    return () => {
      cancelled = true;
      window.clearTimeout(handle);
    };
  }, [query, filter, data, notify]);

  const step = useCallback(
    async (metric: string, delta: number) => {
      if (busyMetric) return;
      setBusyMetric(`${metric}:${delta}`);
      try {
        absorb(await api.bumpPipeline(metric, delta));
        if (delta > 0) {
          setCombo((current) => Math.min(3, Number((current + 0.1 * delta).toFixed(1))));
          triggerShake();
          award(delta * 25, undefined, undefined, "#00F0FF");
        } else {
          audio.click();
        }
      } catch (err) {
        notify(errorText(err), "err");
      } finally {
        setBusyMetric(null);
      }
    },
    [absorb, award, busyMetric, notify, triggerShake]
  );

  const updatePlatform = useCallback(
    async (
      platformId: string,
      patch: {
        status?: string | null;
        nextAction?: string | null;
        blocker?: string | null;
        agreedRateCurrency?: string | null;
        agreedRateAmount?: string | null;
        agreedRateUnit?: string | null;
        rateCardNotes?: string | null;
      }
    ): Promise<boolean> => {
      try {
        absorb(
          await api.updatePlatform(
            platformId,
            patch.status ?? null,
            patch.nextAction ?? null,
            patch.blocker ?? null,
            {
              agreedRateCurrency: patch.agreedRateCurrency ?? null,
              agreedRateAmount: patch.agreedRateAmount ?? null,
              agreedRateUnit: patch.agreedRateUnit ?? null,
              rateCardNotes: patch.rateCardNotes ?? null,
            }
          )
        );
        return true;
      } catch (err) {
        notify(errorText(err), "err");
        return false;
      }
    },
    [absorb, notify]
  );

  const updateDay = useCallback(
    async (dayIdx: number, patch: ScheduleDayPatch) => {
      try {
        absorb(
          await api.updateSchedule(
            dayIdx,
            patch.category ?? null,
            patch.focusPlan ?? null,
            patch.blockMins ?? null
          )
        );
      } catch (err) {
        notify(errorText(err), "err");
        throw err;
      }
    },
    [absorb, notify]
  );

  const startBlock = useCallback((mins: number, platformId: string | null) => {
    setBlockRequest({ mins, platformId, nonce: Date.now() });
  }, []);

  const wipeLogs = useCallback(async () => {
    setWipingLogs(true);
    try {
      const confirmation = await api.issueDestructiveConfirmation("reset_workspace_data");
      const next = await api.resetWorkspaceData(true, confirmation.token);
      absorb(next);
      setTodos([]);
      setModal(null);
      notify("Personal logs wiped. Rigs preserved.", "ok");
    } catch (err) {
      notify(errorText(err), "err");
    } finally {
      setWipingLogs(false);
    }
  }, [absorb, notify]);

  const rigLabels = buildRigLabels((data?.platforms ?? []).map((p) => p.platformId));
  const rigLabel = (id: string) => (privacyMode ? maskRigName(id, rigLabels, true) : id);

  const runReview = useCallback(async () => {
    setReviewing(true);
    try {
      const outcome = await api.runReview();
      absorb(await api.getDashboard());
      audio.synthSweep();
      award(75, window.innerWidth * 0.78, 120, "#A855F7");
      notify(
        outcome.startedServer
          ? "Digest ready — llama-server was started on demand."
          : "Evening digest ready.",
        "ok"
      );
    } catch (err) {
      notify(errorText(err), "err");
    } finally {
      setReviewing(false);
    }
  }, [absorb, award, notify]);

  const toggleCurrency = useCallback(() => {
    audio.click();
    setCurrency((current) => {
      const next: Currency = current === "USD" ? "INR" : "USD";
      if (sqlHydrated.current) {
        void api.updatePreferences({ currency: next }).catch(() => {});
      }
      return next;
    });
  }, []);

  const toggleSound = useCallback(() => {
    const next = !sound;
    setSound(next);
    audio.enabled = next;
    if (next) audio.click();
    if (sqlHydrated.current) {
      void api.updatePreferences({ soundEnabled: next }).catch(() => {});
    }
  }, [sound]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && key === "p") {
        e.preventDefault();
        if (!e.repeat) setPrivacyMode((value) => !value);
        return;
      }
      const tag = (document.activeElement?.tagName ?? "").toUpperCase();
      if (["INPUT", "TEXTAREA", "SELECT"].includes(tag)) return;
      if (e.key === "Escape") {
        setModal(null);
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (modal || document.querySelector('[data-hud-modal="open"]')) return;
      if (key === "l") setModal("work");
      if (key === "p") setModal("payout");
      if (key === "n") setModal("note");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [modal]);

  if (fatal && !data) {
    return (
      <div className="relative grid h-full place-items-center p-8">
        <Ambient />
        <div className="hud-panel hud-cut reticle-box animate-rise relative z-20 max-w-lg p-6 text-center">
          <h1 className="font-display text-lg font-bold uppercase tracking-wider text-slate-50">
            Vantage could not read the local database
          </h1>
          <p className="mt-2 text-[12px] leading-relaxed text-slate-400">
            The desktop shell provides the SQLite bridge. Launch it with{" "}
            <span className="font-mono text-cyan-300">npm run tauri dev</span>. Vantage stores its data in the local app data folder.
          </p>
          <pre className="mt-3 max-h-32 overflow-auto border border-white/10 bg-black/60 p-2.5 text-left font-mono text-[10.5px] leading-relaxed text-rose-300">
            {fatal}
          </pre>
          <button type="button" className="btn btn-accent mt-4" onClick={() => void refresh()}>
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (!gateLoaded) {
    return <div className="relative grid h-full place-items-center bg-[#070B12] font-mono text-xs text-slate-400"><Ambient /><span className="relative z-10">OPENING LOCAL VAULT…</span></div>;
  }

  if (!sessionActive) {
    return <OperatorLogin
      profile={gate}
      loadError={gateError}
      onRetry={() => void loadGate()}
      onContinue={async (profile, intent, currentPin) => {
        const saved = await api.saveOperatorGate(profile, currentPin);
        if (intent === "setup") await api.beginWorkspaceSetup();
        setGate(saved);
        setSessionActive(true);
      }}
      onRestore={async (path) => {
        await api.restoreBackup(path);
        setGate(await api.getOperatorGate());
        setGateError(null);
        setSessionActive(false);
      }}
    />;
  }

  if (!data || !prefs || !workspace) {
    return (
      <div className="relative grid h-full place-items-center">
        <Ambient />
        <div className="relative z-20 flex items-center gap-2 font-mono text-[12px] text-slate-400">
          <Spinner className="h-4 w-4 text-cyan-300" />
          Loading workspace...
        </div>
      </div>
    );
  }

  if (!prefs.onboardingCompleted && !workspace.onboarded) {
    return (
      <div className="relative h-full">
        <Ambient />
        <WorkspaceSetup
          initial={workspace}
          operatorName={gate?.displayName ?? prefs.displayName ?? ""}
          initialTimezone={timezone === "local" ? Intl.DateTimeFormat().resolvedOptions().timeZone : timezone}
          onDone={async (ws, operatorName, setupTimezone) => {
            const state = await api.completeOnboarding({
              currency: prefs.currency,
              timezone: setupTimezone === "local" ? timezone : setupTimezone,
              displayName: operatorName,
              preferredCategories: prefs.preferredCategories,
              preferredPlatforms: prefs.preferredPlatforms,
              theme: prefs.theme,
              weekStartDay: prefs.weekStartDay,
              productivityGoalHours: prefs.productivityGoalHours,
              soundEnabled: prefs.soundEnabled,
              onboardingCompleted: true,
              focusAreas: ws.focusAreas,
              sites: ws.sites,
              workspaceCurrency: ws.currency,
              weeklyTargetHours: ws.weeklyTargetHours,
              energyMatrix: ws.energyMatrix,
            });
            setPrefs(state.preferences);
            setWorkspace(await api.getWorkspace());
            absorb(await api.getDashboard());
            const savedGate = await api.saveOperatorGate({ displayName: operatorName, pinSalt: gate?.pinSalt ?? null, pinVerifier: gate?.pinVerifier ?? null });
            setGate(savedGate);
            setCurrency(state.preferences.currency);
            setTimezone(state.preferences.timezone);
            setSound(state.preferences.soundEnabled);
            setTodos(state.todos);
            notify("Workspace ready.", "ok");
          }}
        />
      </div>
    );
  }

  if (!prefs.onboardingCompleted && workspace.onboarded) {
    void api.updatePreferences({ onboardingCompleted: true }).then((p) => setPrefs(p)).catch(() => {});
  }

  const todayDay = data.schedule.find((day) => day.dayIdx === data.todayIdx) ?? null;
  const todayIds = new Set(dayPlatforms(todayDay));
  const unfinished = data.platforms.filter(
    (platform) => UNFINISHED_STATUSES.has(platform.status) && !todayIds.has(platform.platformId)
  );
  const emphasis =
    todayDay && todayDay.appTarget > 0
      ? "applications"
      : todayDay && todayDay.proposalTarget > 0
        ? "proposals"
        : null;

  const operator = {
    level,
    xp: xpInLevel,
    xpMax: XP_PER_LEVEL,
    streak,
    multiplier,
  };

  return (
    <div className={`relative h-full ${modal ? "overflow-hidden" : "overflow-y-auto"}`}>
      <Ambient />

      <div
        id="cockpit-shell"
        className="relative z-20 mx-auto max-w-[1640px] space-y-5 px-3 py-4 sm:px-6"
      >
        <CommandBar
          data={data}
          onSaved={absorb}
          notify={notify}
          onModal={setModal}
          onReview={() => void runReview()}
          reviewing={reviewing}
          blockRequest={blockRequest}
          operator={operator}
          currency={currency}
          onToggleCurrency={toggleCurrency}
          sound={sound}
          onToggleSound={toggleSound}
          onOpenVault={() => setModal("vault")}
          onEarn={award}
          privacyMode={privacyMode}
          onTogglePrivacy={() => setPrivacyMode((v) => !v)}
          onWipeLogs={() => void wipeLogs()}
          wipingLogs={wipingLogs}
        />

        <GoalsPanel
          data={data}
          onSaved={absorb}
          notify={notify}
          privacyMode={privacyMode}
        />

        <EarningsLedger
          payouts={data.payouts}
          notify={notify}
          privacyMode={privacyMode}
          rigLabel={rigLabel}
        />

        <TodayBlock
          schedule={data.schedule}
          todayIdx={data.todayIdx}
          week={data.week}
          weeklyTargetHours={data.weeklyTargetHours ?? null}
          privacyMode={privacyMode}
          onStartBlock={startBlock}
          onUpdateDay={updateDay}
        />

        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-2">
              <span className="h-2 w-2 rotate-45 bg-cyan-400" />
              <h2 className="font-display text-xs font-bold uppercase tracking-widest text-cyan-300 sm:text-sm">
                HIGH-VELOCITY OUTPUT ENGINES {"//"} {longDate(data.today, timezone).toUpperCase()}
              </h2>
            </div>
            <div className="num flex items-center gap-3 font-mono text-xs text-slate-400">
              <span className="font-bold text-amber-300">COMBO: {combo.toFixed(1)}x</span>
              <span>{"//"}</span>
              <span>{data.kpis.totalMins} mins logged</span>
              <span>{"//"}</span>
              <span>{data.platforms.length} RIGS ONLINE</span>
            </div>
          </div>

          <PipelineStrip
            rows={data.pipeline}
            onStep={step}
            busyKey={busyMetric}
            emphasis={emphasis}
          />
        </section>

        <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-12">
          <div className="space-y-5 xl:col-span-7">
            <PlatformBoard
              data={data}
              onUpdate={updatePlatform}
              onEarn={award}
              notify={notify}
              privacyMode={privacyMode}
              rigLabel={rigLabel}
            />
            <NotFinished platforms={unfinished} onUpdate={updatePlatform} notify={notify} />
            <TodoList
              onComplete={(amount) => award(amount, window.innerWidth * 0.38, 220, "#00F0FF")}
              notify={notify}
              externalTodos={todos}
              onAddTodo={async (id, text, priority, createdAt) => {
                setTodos(await api.addTodo(id, text, priority, createdAt));
              }}
              onToggleTodo={async (id) => {
                setTodos(await api.toggleTodo(id));
              }}
              onDeleteTodo={async (id) => {
                setTodos(await api.deleteTodo(id));
              }}
              externalDebriefReason={debriefReason}
              externalDebriefResult={debriefResult}
              onSaveDebrief={async (reason, res) => {
                const op = await api.saveDebrief(reason, res);
                setDebriefReason(op.debriefReason);
                setDebriefResult(op.debriefResult);
              }}
            />
          </div>

          <aside className="xl:col-span-5">
            <NotesTimeline
              notes={notes}
              digest={data.digest}
              dashboard={data}
              query={query}
              setQuery={setQuery}
              filter={filter}
              setFilter={setFilter}
              loading={notesLoading}
              onReview={() => void runReview()}
              reviewing={reviewing}
              privacyMode={privacyMode}
              rigLabel={rigLabel}
            />
          </aside>
        </div>
      </div>

      {modal === "work" ? (
        <LogWorkModal
          dashboard={data}
          onClose={() => setModal(null)}
          onSaved={absorb}
          notify={notify}
          onEarn={award}
        />
      ) : null}
      {modal === "payout" ? (
        <PayoutModal
          dashboard={data}
          onClose={() => setModal(null)}
          onSaved={absorb}
          notify={notify}
          onEarn={award}
          privacyMode={privacyMode}
        />
      ) : null}
      {modal === "note" ? (
        <QuickNoteModal
          dashboard={data}
          onClose={() => setModal(null)}
          onSaved={absorb}
          notify={notify}
          onEarn={award}
        />
      ) : null}
      {modal === "capture" ? (
        <QuickCapture
          onClose={() => setModal(null)}
          notify={notify}
          onTodoSaved={(next) => setTodos(next)}
          onNoteSaved={absorb}
        />
      ) : null}
      <DataVaultModal
        open={modal === "vault"}
        onClose={() => setModal(null)}
        preferences={{ currency, timezone, soundEnabled: sound } as UserPreferences}
        onSavePreferences={async (patch) => {
          const updated = await api.updatePreferences(patch);
          setCurrency(updated.currency);
          setTimezone(updated.timezone);
          setSound(updated.soundEnabled);
        }}
        onRestored={async () => {
          await refresh();
          await hydrateClientState("restore");
        }}
        notify={notify}
      />

      <Floaters items={floaters} />
      <Toasts toasts={toasts} />
    </div>
  );
}
