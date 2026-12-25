import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ScheduleDay, WeekBucket } from "../lib/types";
import { mins } from "../lib/format";
import { weekPlanDrift, type DriftStatus } from "../lib/weekDrift";
import {
  SCHEDULE_CATEGORY_IDS,
  blockPlatform,
  buildDayPatch,
  categoryShares,
  daySharePercentages,
  totalScheduleMins,
  type ScheduleDayDraft,
  type ScheduleDayPatch,
} from "../lib/schedule";
import { Play, X } from "./icons";
import { ResizablePanel } from "./ui";

type CategoryMeta = {
  label: string;
  text: string;
  chip: string;
  hex: string;
};

const CATEGORIES: Record<string, CategoryMeta> = {
  freelancing: {
    label: "Freelancing",
    text: "text-cyan-300",
    chip: "border-cyan-400/25 bg-cyan-400/[0.09]",
    hex: "#00F0FF",
  },
  ai_training: {
    label: "AI Training",
    text: "text-emerald-300",
    chip: "border-emerald-400/25 bg-emerald-400/[0.09]",
    hex: "#00FF9D",
  },
  job_applying: {
    label: "Job Ops",
    text: "text-violet-300",
    chip: "border-violet-400/25 bg-violet-400/[0.09]",
    hex: "#A855F7",
  },
  bug_bounty: {
    label: "Bug Bounty",
    text: "text-amber-300",
    chip: "border-amber-400/25 bg-amber-400/[0.09]",
    hex: "#FFB800",
  },
  review: {
    label: "Weekly Recon",
    text: "text-rose-300",
    chip: "border-rose-400/25 bg-rose-400/[0.09]",
    hex: "#FF2A5F",
  },
  learning: {
    label: "Learning",
    text: "text-sky-300",
    chip: "border-sky-400/25 bg-sky-400/[0.09]",
    hex: "#38BDF8",
  },
  dev: {
    label: "Dev & Tools",
    text: "text-orange-300",
    chip: "border-orange-400/25 bg-orange-400/[0.09]",
    hex: "#FB923C",
  },
  general: {
    label: "General",
    text: "text-slate-300",
    chip: "border-white/10 bg-white/[0.05]",
    hex: "#94A3B8",
  },
};

function meta(category: string): CategoryMeta {
  return (
    CATEGORIES[category] ?? {
      label: category,
      text: "text-slate-300",
      chip: "border-white/10 bg-white/[0.05]",
      hex: "#64748b",
    }
  );
}

const DRIFT_STYLES: Record<DriftStatus, { text: string; bar: string; border: string }> = {
  "on-target": {
    text: "text-emerald-300",
    bar: "bg-emerald-400",
    border: "border-emerald-400/30",
  },
  ahead: { text: "text-amber-300", bar: "bg-amber-400", border: "border-amber-400/30" },
  behind: { text: "text-rose-300", bar: "bg-rose-400", border: "border-rose-400/30" },
  unscheduled: { text: "text-slate-300", bar: "bg-slate-400", border: "border-white/15" },
};

type Props = {
  schedule: ScheduleDay[];
  todayIdx: number;
  week: WeekBucket[];
  weeklyTargetHours?: number | null;
  privacyMode: boolean;
  onStartBlock: (mins: number, platformId: string | null) => void;
  onUpdateDay: (dayIdx: number, patch: ScheduleDayPatch) => Promise<void>;
};

export default function TodayBlock({
  schedule,
  todayIdx,
  week,
  weeklyTargetHours,
  privacyMode,
  onStartBlock,
  onUpdateDay,
}: Props) {
  const [expanded, setExpanded] = useState(false);
  const [closing, setClosing] = useState(false);
  const closingRef = useRef(false);
  const flushHandlers = useRef(new Map<number, () => Promise<boolean>>());

  const registerFlush = useCallback((dayIdx: number, handler: (() => Promise<boolean>) | null) => {
    if (handler) flushHandlers.current.set(dayIdx, handler);
    else flushHandlers.current.delete(dayIdx);
  }, []);

  const closeModal = useCallback(async () => {
    if (closingRef.current) return;
    closingRef.current = true;
    setClosing(true);
    try {
      let allSaved = true;
      for (const handler of Array.from(flushHandlers.current.values())) {
        const saved = await handler();
        if (!saved) allSaved = false;
      }
      if (allSaved) setExpanded(false);
    } finally {
      closingRef.current = false;
      setClosing(false);
    }
  }, []);

  const today = schedule.find((day) => day.dayIdx === todayIdx) ?? schedule[0];

  useEffect(() => {
    if (!expanded) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        void closeModal();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [expanded, closeModal]);

  if (!today) return null;
  const category = meta(today.category);
  const totalActual = week.reduce((sum, bucket) => sum + bucket.actualMins, 0);
  const totalTarget = week.reduce((sum, bucket) => sum + bucket.targetMins, 0);
  const pct = totalTarget > 0 ? Math.min(100, Math.round((totalActual / totalTarget) * 100)) : 0;
  const totalPlanned = totalScheduleMins(schedule);
  const plannedShares = categoryShares(schedule);
  const driftRows = weekPlanDrift(schedule, week);
  const dayPercents = daySharePercentages(schedule);
  const todayDayPct = dayPercents[today.dayIdx] ?? 0;
  const targetMins =
    typeof weeklyTargetHours === "number" &&
    Number.isFinite(weeklyTargetHours) &&
    weeklyTargetHours > 0
      ? Math.round(weeklyTargetHours * 60)
      : null;

  return (
    <ResizablePanel id="today" className="hud-cut-sm space-y-4 p-4 sm:p-5">
      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
        <div className="flex items-start gap-4 sm:items-center">
          <div className="flex shrink-0 flex-col items-center border border-cyan-400/40 bg-gradient-to-b from-cyan-500/20 to-black px-3.5 py-2 text-center">
            <div className="font-mono text-[9px] uppercase tracking-widest text-cyan-300">
              DAY {String(todayIdx + 1).padStart(2, "0")}
            </div>
            <div className="font-display text-lg font-bold uppercase leading-tight text-white">
              {today.dayName}
            </div>
          </div>

          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`border px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-widest ${category.chip} ${category.text}`}
              >
                {category.label.toUpperCase()} CAMPAIGN
              </span>
              <span className="font-mono text-xs font-semibold text-slate-300">
                {mins(today.blockMins)} · {todayDayPct}% OF WEEK
              </span>
            </div>
            <p className="mt-1 max-w-[58rem] text-xs leading-relaxed text-slate-300 sm:text-sm">
              {today.focusPlan}
            </p>
            <div className="mt-1.5 flex flex-wrap items-center gap-2 font-mono text-[10px]">
              {today.appTarget > 0 ? (
                <span className="border border-cyan-400/25 bg-cyan-400/10 px-1.5 py-0.5 text-cyan-200">
                  {today.appTarget} applications
                </span>
              ) : null}
              {today.proposalTarget > 0 ? (
                <span className="border border-cyan-400/25 bg-cyan-400/10 px-1.5 py-0.5 text-cyan-200">
                  {today.proposalTarget} proposals
                </span>
              ) : null}
              <span className="text-slate-500">
                {today.suggestedPlatforms.length > 0
                  ? today.suggestedPlatforms.join(" · ")
                  : "No platform lock — free recon"}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5 self-end lg:self-center">
          <button
            type="button"
            onClick={() => onStartBlock(today.blockMins, blockPlatform(today))}
            className="cursor-pointer bg-amber-400 px-4 py-2 font-display text-xs font-bold uppercase tracking-wider text-black shadow-[0_0_20px_rgba(255,184,0,0.35)] transition hover:bg-amber-300 active:scale-95"
          >
            <span className="inline-flex items-center gap-1.5">
              <Play className="h-3 w-3" /> START RECON BLOCK
            </span>
          </button>
          <button
            type="button"
            onClick={() => setExpanded((value) => !value)}
            className="cursor-pointer border border-white/15 bg-cyber-elevated px-3.5 py-2 font-display text-xs font-semibold uppercase tracking-wider text-slate-200 transition hover:border-cyan-400/40 hover:bg-slate-800"
          >
            {expanded ? "COLLAPSE 7D MATRIX ▾" : "EXPAND 7D MATRIX ▸"}
          </button>
        </div>
      </div>

      <div className="border-t border-white/10 pt-3">
        <div className="mb-2 flex items-center justify-between font-mono text-[11px]">
          <span className="font-semibold uppercase tracking-widest text-cyan-300/90">
            WEEKLY ENERGY ALLOCATION {"//"} LOGGED VS TARGET
          </span>
          <span className="num font-bold text-white">
            {mins(totalActual)} / {mins(totalTarget)} ({pct}%)
          </span>
        </div>

        <div className="flex h-3.5 w-full gap-1 border border-white/10 bg-black/90 p-0.5">
          {week.map((bucket) => {
            const bucketMeta = meta(bucket.category);
            const fill =
              bucket.targetMins > 0 ? Math.min(100, (bucket.actualMins / bucket.targetMins) * 100) : 0;
            return (
              <div
                key={bucket.category}
                style={{ flexGrow: Math.max(1, bucket.targetPct) }}
                className="relative h-full overflow-hidden bg-white/[0.05]"
                title={`${bucketMeta.label}: ${mins(bucket.actualMins)} / ${mins(bucket.targetMins)}`}
              >
                <div
                  className="h-full transition-all duration-500"
                  style={{
                    width: `${fill}%`,
                    backgroundColor: bucketMeta.hex,
                    boxShadow: `0 0 12px ${bucketMeta.hex}`,
                  }}
                />
              </div>
            );
          })}
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          {week.map((bucket) => {
            const bucketMeta = meta(bucket.category);
            return (
              <div
                key={bucket.category}
                className="flex items-center gap-1.5 border border-white/10 bg-black/75 px-2.5 py-1 font-mono text-[11px]"
                title={`Target ${bucket.targetPct}%`}
              >
                <span className="h-2 w-2" style={{ backgroundColor: bucketMeta.hex }} />
                <span className="uppercase text-slate-300">{bucketMeta.label}</span>
                <span className={`${bucketMeta.text} font-bold`}>{mins(bucket.actualMins)}</span>
                <span className="text-slate-600">/</span>
                <span className="text-slate-400">{mins(bucket.targetMins)}</span>
              </div>
            );
          })}
        </div>
      </div>

      {expanded
        ? createPortal(
            <div
              data-hud-modal="open"
              className="fixed inset-0 z-40 flex items-start justify-center overflow-auto bg-[#04060a]/80 p-3 backdrop-blur-md sm:p-5"
            >
              <div className="hud-panel hud-cut reticle-box animate-rise w-full max-w-[1440px] min-w-0 p-3 sm:p-4">
                <div className="border-b border-white/10 pb-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="font-display text-sm font-bold uppercase tracking-widest text-cyan-300">
                        WEEK PLAN {"//"} 7-DAY TACTICAL MATRIX
                      </h3>
                      <p className="mt-0.5 font-mono text-[10.5px] text-slate-500">
                        Edit a day&apos;s category, focus, or block minutes — changes save when you leave
                        the field or close with Esc.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void closeModal()}
                      disabled={closing}
                      className="shrink-0 border border-white/10 bg-white/5 p-1 text-slate-400 transition hover:border-cyan-400/40 hover:text-white disabled:cursor-wait disabled:opacity-50"
                      aria-label="Save and close week plan"
                      title="Save and close"
                    >
                      <X />
                    </button>
                  </div>

                  <div className="mt-2.5 flex flex-col gap-1.5 border border-white/10 bg-[#0b1220]/85 px-2.5 py-2 font-mono text-[10px] lg:flex-row lg:items-center lg:justify-between">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="uppercase tracking-widest text-cyan-300/75">Planned</span>
                      <span className="num font-bold text-white">
                        {mins(totalPlanned)} / {totalPlanned.toLocaleString("en-US")} min
                      </span>
                      {targetMins !== null ? (
                        <span className="num text-slate-400">
                          / target {mins(targetMins)} · {targetMins.toLocaleString("en-US")} min
                        </span>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                      {plannedShares.map((share) => {
                        const shareMeta = meta(share.category);
                        return (
                          <span key={share.category} className="inline-flex items-center gap-1">
                            <span
                              className="h-1.5 w-1.5 shrink-0"
                              style={{ backgroundColor: shareMeta.hex }}
                            />
                            <span className={`font-bold uppercase ${shareMeta.text}`}>
                              {shareMeta.label} {share.sharePct}%
                            </span>
                          </span>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div className="mt-2.5 space-y-2 border border-white/10 bg-[#0b1220]/85 px-2.5 py-2">
                  <div className="flex items-center justify-between font-mono text-[10px]">
                    <span className="font-semibold uppercase tracking-widest text-cyan-300/75">
                      Week plan drift {"//"} logged vs planned
                    </span>
                    <span className="text-slate-500">Current week</span>
                  </div>
                  {driftRows.length === 0 ? (
                    <p className="font-mono text-[10px] text-slate-500">
                      No planned focus topics yet.
                    </p>
                  ) : (
                    <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
                      {driftRows.map((row) => {
                        const rowMeta = meta(row.topic);
                        const style = DRIFT_STYLES[row.status];
                        const ariaMax = Math.max(row.plannedMins, row.actualMins, 1);
                        return (
                          <div
                            key={row.topic}
                            className={`min-w-0 border bg-black/40 px-2 py-1.5 ${style.border}`}
                          >
                            <div className="font-mono text-[10px] font-bold uppercase tracking-wider">
                              <span className={rowMeta.text}>{rowMeta.label}</span>
                            </div>
                            {row.focusPlan.length > 0 ? (
                              <p
                                className={`mt-0.5 truncate font-mono text-[10px] text-slate-400 ${
                                  privacyMode ? "privacy-mask" : ""
                                }`}
                                title={privacyMode ? undefined : row.focusPlan}
                              >
                                {row.focusPlan}
                              </p>
                            ) : null}
                            <div
                              role="progressbar"
                              aria-valuemin={0}
                              aria-valuemax={ariaMax}
                              aria-valuenow={row.actualMins}
                              aria-label={`${rowMeta.label}: ${row.actualMins} / ${row.plannedMins} min logged, ${row.deltaLabel}`}
                              className="mt-1.5 h-2 w-full overflow-hidden border border-white/10 bg-white/[0.05]"
                            >
                              <div
                                className={`h-full transition-all duration-500 ${style.bar}`}
                                style={{ width: `${row.percent}%` }}
                              />
                            </div>
                            <div className="mt-1 flex items-center justify-between gap-2 font-mono text-[10px]">
                              <span className="num text-slate-200">
                                {row.actualMins} / {row.plannedMins} min
                              </span>
                              <span className={`num shrink-0 font-bold ${style.text}`}>
                                {row.deltaLabel}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="mt-3 grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
                  {schedule.map((day) => (
                    <WeekDayCard
                      key={day.dayIdx}
                      day={day}
                      today={day.dayIdx === todayIdx}
                      daySharePct={dayPercents[day.dayIdx] ?? 0}
                      onUpdateDay={onUpdateDay}
                      registerFlush={registerFlush}
                    />
                  ))}
                </div>
              </div>
            </div>,
            document.body
          )
        : null}
    </ResizablePanel>
  );
}

function WeekDayCard({
  day,
  today,
  daySharePct,
  onUpdateDay,
  registerFlush,
}: {
  day: ScheduleDay;
  today: boolean;
  daySharePct: number;
  onUpdateDay: (dayIdx: number, patch: ScheduleDayPatch) => Promise<void>;
  registerFlush: (dayIdx: number, handler: (() => Promise<boolean>) | null) => void;
}) {
  const [plan, setPlan] = useState(day.focusPlan);
  const [blockMins, setBlockMins] = useState(String(day.blockMins));
  const [selectedCategory, setSelectedCategory] = useState(day.category);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const savedRef = useRef({
    category: day.category,
    focusPlan: day.focusPlan,
    blockMins: day.blockMins,
  });
  const draftRef = useRef<ScheduleDayDraft>({
    category: day.category,
    plan: day.focusPlan,
    blockMins: String(day.blockMins),
  });
  const prevDayRef = useRef({
    category: day.category,
    plan: day.focusPlan,
    blockMins: day.blockMins,
  });
  const saveChainRef = useRef<Promise<boolean>>(Promise.resolve(true));

  // Sync external/server updates without clobbering a locally edited field.
  useEffect(() => {
    const previous = prevDayRef.current;
    if (day.category !== previous.category) {
      savedRef.current.category = day.category;
      setSelectedCategory((current) => {
        if (current !== previous.category) return current;
        draftRef.current = { ...draftRef.current, category: day.category };
        return day.category;
      });
    }
    if (day.focusPlan !== previous.plan) {
      savedRef.current.focusPlan = day.focusPlan;
      setPlan((current) => {
        if (current !== previous.plan) return current;
        draftRef.current = { ...draftRef.current, plan: day.focusPlan };
        return day.focusPlan;
      });
    }
    if (day.blockMins !== previous.blockMins) {
      savedRef.current.blockMins = day.blockMins;
      setBlockMins((current) => {
        if (current !== String(previous.blockMins)) return current;
        const nextText = String(day.blockMins);
        draftRef.current = { ...draftRef.current, blockMins: nextText };
        return nextText;
      });
    }
    prevDayRef.current = {
      category: day.category,
      plan: day.focusPlan,
      blockMins: day.blockMins,
    };
  }, [day.category, day.focusPlan, day.blockMins]);

  // One serialized chain per card: a flush waits for earlier saves, then
  // compares the draft with the last saved values, so blur + close never send
  // the same patch twice.
  const flushDraft = useCallback((): Promise<boolean> => {
    const run = async (): Promise<boolean> => {
      const result = buildDayPatch(savedRef.current, draftRef.current);
      if (result.error) {
        setError(result.error);
        setStatus("error");
        return false;
      }
      if (!result.patch) {
        // Keep a "saved" status from an earlier queued flush; clear only errors.
        setError(null);
        setStatus((current) => (current === "error" ? "idle" : current));
        return true;
      }
      const patch = result.patch;
      setStatus("saving");
      setError(null);
      try {
        await onUpdateDay(day.dayIdx, patch);
        Object.assign(savedRef.current, patch);
        setStatus("saved");
        return true;
      } catch (err) {
        const message =
          err instanceof Error && err.message
            ? err.message
            : typeof err === "string" && err
              ? err
              : "Could not save changes.";
        setError(message);
        setStatus("error");
        return false;
      }
    };
    const next = saveChainRef.current.then(run, run);
    saveChainRef.current = next;
    return next;
  }, [day.dayIdx, onUpdateDay]);

  useEffect(() => {
    registerFlush(day.dayIdx, flushDraft);
    return () => registerFlush(day.dayIdx, null);
  }, [day.dayIdx, flushDraft, registerFlush]);

  function markEditing() {
    setError(null);
    setStatus("idle");
  }

  function changeCategory(next: string) {
    draftRef.current = { ...draftRef.current, category: next };
    setSelectedCategory(next);
    markEditing();
  }

  const category = meta(selectedCategory);
  const categoryIds = (SCHEDULE_CATEGORY_IDS as readonly string[]).includes(selectedCategory)
    ? SCHEDULE_CATEGORY_IDS
    : [selectedCategory, ...SCHEDULE_CATEGORY_IDS];

  return (
    <div
      className={`flex min-w-0 flex-col gap-1.5 border p-2.5 ${
        today ? "border-cyan-400/60 bg-[#0c1b2a]" : "border-white/10 bg-[#0d1320]/90"
      }`}
    >
      <div className="flex items-center justify-between gap-1.5 font-mono">
        <span className={`text-[11px] font-bold uppercase ${today ? "text-cyan-300" : "text-slate-200"}`}>
          {day.dayName}
        </span>
        <div className="flex shrink-0 items-center gap-1">
          {today ? (
            <span className="border border-amber-300/40 bg-amber-300/10 px-1 py-0.5 text-[7.5px] font-bold uppercase tracking-wide text-amber-300">
              ACTIVE
            </span>
          ) : null}
          <span
            className="num text-[9px] font-semibold text-slate-400"
            title="Share of total planned weekly minutes"
          >
            {daySharePct}%
          </span>
        </div>
      </div>

      <select
        value={selectedCategory}
        onChange={(e) => changeCategory(e.target.value)}
        onBlur={() => void flushDraft()}
        aria-label={`${day.dayName} category`}
        className={`week-plan-select h-7 w-full min-w-0 cursor-pointer border border-white/10 bg-[#131c2e]/75 px-1.5 font-mono text-[10px] font-bold uppercase tracking-wider outline-none transition focus:border-cyan-400/50 ${category.text}`}
      >
        {categoryIds.map((id) => (
          <option key={id} value={id} className="bg-[#0d1320] text-slate-200">
            {meta(id).label}
          </option>
        ))}
      </select>

      <label className="grid grid-cols-[2.1rem_minmax(0,1fr)_0.75rem] items-center gap-1 font-mono text-[9px] text-slate-500">
        <span className="leading-none">Block</span>
        <input
          type="number"
          inputMode="numeric"
          min={0}
          max={1440}
          step={5}
          value={blockMins}
          onChange={(e) => {
            draftRef.current = { ...draftRef.current, blockMins: e.target.value };
            setBlockMins(e.target.value);
            markEditing();
          }}
          onBlur={() => void flushDraft()}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              e.currentTarget.blur();
            }
          }}
          aria-label={`${day.dayName} block minutes`}
          aria-invalid={error ? true : undefined}
          className="week-plan-input num h-7 w-full min-w-0 border border-white/10 bg-[#131c2e]/75 px-1.5 text-center font-mono text-[10.5px] text-slate-100 outline-none transition focus:border-cyan-400/50"
        />
        <span className="leading-none">m</span>
      </label>

      <textarea
        value={plan}
        rows={4}
        onChange={(e) => {
          draftRef.current = { ...draftRef.current, plan: e.target.value };
          setPlan(e.target.value);
          markEditing();
        }}
        onBlur={() => void flushDraft()}
        className="week-plan-input week-plan-textarea w-full min-w-0 resize-none border border-white/10 bg-[#131c2e]/75 px-1.5 py-1 font-mono text-[10.5px] leading-snug text-slate-300 outline-none transition focus:border-cyan-400/50"
        aria-label={`${day.dayName} focus plan`}
      />

      <div className="min-h-[12px] font-mono text-[8.5px] leading-tight" aria-live="polite">
        {status === "error" && error ? (
          <span className="break-words text-rose-300" role="alert">
            {error}
          </span>
        ) : status === "saving" ? (
          <span className="text-cyan-300">Saving…</span>
        ) : status === "saved" ? (
          <span className="text-emerald-300">Saved</span>
        ) : (
          <span className="text-slate-600">Saves on blur</span>
        )}
      </div>
    </div>
  );
}
