import { useEffect, useState } from "react";
import { EmptyState, ResizablePanel } from "./ui";
import { Check, Trash2 } from "./icons";
import { api, errorText } from "../lib/api";
import {
  TODO_STORAGE_KEY,
  type Priority,
  type Todo,
  loadTodos as parseTodos,
  saveTodos,
  addTodo,
  toggleTodo,
  removeTodo,
  filterTodos,
  remainingCount,
} from "../lib/todos";

const STORAGE_KEY = TODO_STORAGE_KEY;

const TIERS: Record<Priority, { label: string; xp: number; badge: string; dot: string }> = {
  high: {
    label: "BOSS FIGHT",
    xp: 250,
    badge: "border-rose-500/45 bg-rose-500/15 text-rose-300",
    dot: "bg-rose-400",
  },
  med: {
    label: "SYSTEM BUILD",
    xp: 120,
    badge: "border-cyan-400/45 bg-cyan-400/15 text-cyan-200",
    dot: "bg-cyan-400",
  },
  low: {
    label: "QUICK STRIKE",
    xp: 50,
    badge: "border-amber-400/45 bg-amber-400/15 text-amber-200",
    dot: "bg-amber-400",
  },
};

type Filter = "all" | "active" | "done";

const DEBRIEF_REASON_KEY = "vantage.debrief.reason";
const DEBRIEF_RESULT_KEY = "vantage.debrief.result";

type DebriefResult = {
  week: string;
  points: number;
  verdict: string;
  breakdown: string[];
};

// Monday-start week key, so one scored debrief is banked per calendar week.
function weekKey(date = new Date()): string {
  const monday = new Date(date);
  monday.setDate(date.getDate() - ((date.getDay() + 6) % 7));
  return `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, "0")}-${String(
    monday.getDate()
  ).padStart(2, "0")}`;
}

function isSunday(date: Date): boolean {
  return date.getDay() === 0;
}

// Next Sunday at local midnight; only meaningful when today is not Sunday.
function nextSunday(from: Date): Date {
  const next = new Date(from);
  next.setHours(0, 0, 0, 0);
  next.setDate(next.getDate() + ((7 - next.getDay()) % 7));
  return next;
}

function unlockLabel(from: Date): string {
  return nextSunday(from)
    .toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })
    .toUpperCase();
}

function readDebriefResult(): DebriefResult | null {
  try {
    const raw = localStorage.getItem(DEBRIEF_RESULT_KEY);
    return raw ? (JSON.parse(raw) as DebriefResult) : null;
  } catch {
    return null;
  }
}

export default function TodoList({
  onComplete,
  notify,
  externalTodos,
  onAddTodo,
  onToggleTodo,
  onDeleteTodo,
  externalDebriefReason,
  externalDebriefResult,
  onSaveDebrief,
}: {
  onComplete: (xp: number) => void;
  notify?: (message: string, tone: "ok" | "err") => void;
  externalTodos?: Todo[];
  onAddTodo?: (id: string, text: string, priority: Priority, createdAt: number) => Promise<void>;
  onToggleTodo?: (id: string) => Promise<void>;
  onDeleteTodo?: (id: string) => Promise<void>;
  externalDebriefReason?: string;
  externalDebriefResult?: DebriefResult | null;
  onSaveDebrief?: (reason: string, result: DebriefResult | null) => Promise<void>;
}) {
  const [localTodos, setLocalTodos] = useState<Todo[]>(() =>
    parseTodos(localStorage.getItem(STORAGE_KEY))
  );
  const todos = externalTodos ?? localTodos;
  const [draft, setDraft] = useState("");
  const [priority, setPriority] = useState<Priority>("med");
  const [filter, setFilter] = useState<Filter>("all");
  const [debrief, setDebrief] = useState(
    () => externalDebriefReason ?? localStorage.getItem(DEBRIEF_REASON_KEY) ?? ""
  );
  const [localResult, setLocalResult] = useState<DebriefResult | null>(readDebriefResult);
  const result = externalDebriefResult !== undefined ? externalDebriefResult : localResult;
  const [scoring, setScoring] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const sunday = isSunday(now);

  useEffect(() => {
    if (externalDebriefReason !== undefined) {
      setDebrief(externalDebriefReason);
    }
  }, [externalDebriefReason]);

  // Re-read the clock so the Sunday lock flips over midnight without a restart.
  useEffect(() => {
    const tick = () => setNow(new Date());
    const handle = window.setInterval(tick, 30_000);
    const onVisible = () => {
      if (document.visibilityState === "visible") tick();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", tick);
    return () => {
      window.clearInterval(handle);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", tick);
    };
  }, []);

  useEffect(() => {
    localStorage.setItem(DEBRIEF_REASON_KEY, debrief);
  }, [debrief]);

  useEffect(() => {
    if (!externalTodos) {
      localStorage.setItem(STORAGE_KEY, saveTodos(localTodos));
    }
  }, [externalTodos, localTodos]);

  function add() {
    const trimmed = draft.trim();
    if (!trimmed) return;
    const id = crypto.randomUUID();
    const createdAt = Date.now();
    setDraft("");
    if (onAddTodo) {
      void onAddTodo(id, trimmed, priority, createdAt);
    } else {
      setLocalTodos((prev) => addTodo(prev, trimmed, priority, id, createdAt));
    }
  }

  function toggle(id: string) {
    const target = todos.find((todo) => todo.id === id);
    if (!target) return;
    if (!target.done) onComplete(TIERS[target.priority].xp);
    if (onToggleTodo) {
      void onToggleTodo(id);
    } else {
      setLocalTodos((prev) => toggleTodo(prev, id));
    }
  }

  function remove(id: string) {
    if (onDeleteTodo) {
      void onDeleteTodo(id);
    } else {
      setLocalTodos((prev) => removeTodo(prev, id));
    }
  }

  async function scoreWeek() {
    const reason = debrief.trim();
    if (!sunday || scoring || reason.length < 40) return;
    setScoring(true);
    try {
      const week = weekKey();
      const graded = await api.evaluateWeek(reason);
      const alreadyBanked = result?.week === week;
      const scored: DebriefResult = {
        week,
        points: graded.points,
        verdict: graded.verdict,
        breakdown: graded.breakdown,
      };
      if (onSaveDebrief) {
        await onSaveDebrief(debrief, scored);
      } else {
        setLocalResult(scored);
      }
      localStorage.setItem(DEBRIEF_RESULT_KEY, JSON.stringify(scored));
      if (alreadyBanked) {
        notify?.(`Debrief re-scored at ${graded.points} XP (already banked this week).`, "ok");
      } else {
        onComplete(graded.points);
        notify?.(`Debrief scored ${graded.points} XP.`, "ok");
      }
    } catch (err) {
      notify?.(errorText(err), "err");
    } finally {
      setScoring(false);
    }
  }

  const visible = filterTodos(todos, filter);
  const remaining = remainingCount(todos);

  return (
    <ResizablePanel id="todos" className="hud-cut-sm flex h-full min-h-0 w-full flex-col space-y-4 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <h2 className="font-display text-base font-bold uppercase tracking-wider text-white sm:text-lg">
            SPRINT LOADOUT &amp; BOSS QUESTS
          </h2>
          <span className="num border border-cyan-400/35 bg-cyan-400/15 px-2 py-0.5 font-mono text-[11px] font-bold text-cyan-300">
            {remaining} QUEUED
          </span>
        </div>

        <div className="flex items-center border border-white/10 bg-black/80 p-0.5">
          {(["all", "active", "done"] as const).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`cursor-pointer px-2.5 py-1 font-mono text-xs font-bold uppercase transition ${
                filter === key
                  ? "border border-cyan-400/40 bg-cyan-400/20 text-cyan-200"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              {key === "done" ? "CLEARED" : key}
            </button>
          ))}
        </div>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
        className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-center"
      >
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Deploy new mission objective (e.g., Benchmark the local MoE on llama-server)…"
          className="flex-1 border border-white/15 bg-black/80 px-3.5 py-2 text-xs text-white placeholder-slate-500 outline-none focus:border-cyan-400 sm:text-sm"
        />
        <div className="flex items-center gap-2">
          <select
            value={priority}
            onChange={(e) => setPriority(e.target.value as Priority)}
            className="cursor-pointer border border-white/15 bg-cyber-elevated px-2.5 py-2 font-mono text-xs text-amber-300 outline-none"
          >
            <option value="low">QUICK STRIKE (+50 XP)</option>
            <option value="med">SYSTEM BUILD (+120 XP)</option>
            <option value="high">BOSS FIGHT (+250 XP)</option>
          </select>
          <button
            type="submit"
            disabled={!draft.trim()}
            className="cursor-pointer bg-cyan-400 px-4 py-2 font-display text-xs font-bold uppercase tracking-wider text-black transition hover:bg-cyan-300 active:scale-95 disabled:opacity-40"
          >
            + QUEUE
          </button>
        </div>
      </form>

      <section className="border border-violet-400/25 bg-violet-400/[0.05] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h3 className="font-display text-[11px] font-bold uppercase tracking-widest text-violet-300">
              WEEK DEBRIEF {"//"} SUNDAY AI SCORING
            </h3>
            {result ? (
              <span className="border border-violet-400/40 bg-violet-400/15 px-2 py-0.5 font-mono text-[10px] font-bold text-violet-200">
                {result.points} XP BANKED
              </span>
            ) : null}
          </div>
          <span
            className={`border px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${
              sunday
                ? "border-emerald-400/40 bg-emerald-400/15 text-emerald-300"
                : "border-amber-400/40 bg-amber-400/15 text-amber-200"
            }`}
          >
            {sunday ? "UNLOCKED — SCORING TODAY" : `NEXT UNLOCK: ${unlockLabel(now)}`}
          </span>
        </div>
        <p className="mt-1 font-mono text-[10px] text-slate-500">
          Explain what you actually did this week — the AI scores the reason 0–1000 XP, Sundays only.
        </p>

        <textarea
          value={debrief}
          onChange={(e) => setDebrief(e.target.value)}
          rows={3}
          placeholder="What did you ship this week? Concrete outcomes, numbers, blockers you cleared…"
          aria-label="Weekly reason"
          className="mt-2 w-full resize-y border border-white/15 bg-black/80 px-3 py-2 text-xs leading-relaxed text-white placeholder-slate-500 outline-none focus:border-violet-400 sm:text-sm"
        />

        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <span className="font-mono text-[10px] text-slate-500">
            {debrief.trim().length} chars {debrief.trim().length < 40 ? "// 40 MINIMUM" : "// READY"}
          </span>
          <button
            type="button"
            onClick={() => void scoreWeek()}
            disabled={!sunday || scoring || debrief.trim().length < 40}
            title={sunday ? undefined : `Weekly scoring unlocks ${unlockLabel(now)}`}
            className="cursor-pointer bg-violet-500 px-4 py-2 font-display text-xs font-bold uppercase tracking-wider text-white transition hover:bg-violet-400 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {scoring ? "SCORING…" : sunday ? "EVALUATE WEEK" : "LOCKED — SUNDAY ONLY"}
          </button>
        </div>

        {result ? (
          <div className="mt-2 space-y-1 border border-violet-400/20 bg-black/60 p-2.5">
            <div className="font-mono text-[11px] font-bold text-violet-200">
              SCORE {result.points}/1000
              {result.week === weekKey() ? "" : ` // WEEK OF ${result.week}`}
            </div>
            {result.verdict ? <p className="text-xs text-slate-200">{result.verdict}</p> : null}
            {result.breakdown.length > 0 ? (
              <ul className="list-inside list-disc space-y-0.5 font-mono text-[10.5px] text-slate-400">
                {result.breakdown.map((line, index) => (
                  <li key={index}>{line}</li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
      </section>

      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-0.5">
        {visible.length === 0 ? (
          <EmptyState>
            {filter === "done"
              ? "No cleared missions in this filter."
              : "No missions in this filter // queue a new objective above"}
          </EmptyState>
        ) : (
          visible.map((todo) => {
            const tier = TIERS[todo.priority];
            return (
              <div
                key={todo.id}
                className={`flex items-center justify-between gap-3 border px-3.5 py-2.5 transition ${
                  todo.done
                    ? "border-emerald-500/25 bg-black/50 opacity-65"
                    : "border-white/12 bg-black/75 hover:border-cyan-400/40"
                }`}
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <button
                    type="button"
                    onClick={() => toggle(todo.id)}
                    className={`flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center border text-xs transition ${
                      todo.done
                        ? "border-emerald-400 bg-emerald-400 font-bold text-black"
                        : "border-cyan-400/50 text-transparent hover:border-cyan-300"
                    }`}
                    aria-label={todo.done ? "Mark incomplete" : "Mark complete"}
                  >
                    {todo.done ? <Check /> : null}
                  </button>
                  <span
                    className={`truncate text-xs sm:text-sm ${
                      todo.done ? "text-slate-500 line-through" : "text-slate-100"
                    }`}
                  >
                    {todo.text}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span
                    className={`hidden border px-2 py-0.5 font-mono text-[10px] font-bold sm:inline-block ${tier.badge}`}
                  >
                    <span className={`mr-1 inline-block h-1.5 w-1.5 rounded-full ${tier.dot}`} />
                    {tier.label}
                  </span>
                  <span className="font-mono text-[11px] font-bold text-emerald-300">+{tier.xp} XP</span>
                  <button
                    type="button"
                    onClick={() => remove(todo.id)}
                    className="cursor-pointer px-1 font-mono text-xs text-slate-500 transition hover:text-rose-400"
                    aria-label="Delete task"
                  >
                    <Trash2 />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </ResizablePanel>
  );
}
