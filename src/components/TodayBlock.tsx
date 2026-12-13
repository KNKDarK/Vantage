import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { ScheduleDay, WeekBucket } from "../lib/types";
import { mins } from "../lib/format";
import { blockPlatform } from "../lib/schedule";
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

type Props = {
  schedule: ScheduleDay[];
  todayIdx: number;
  week: WeekBucket[];
  onStartBlock: (mins: number, platformId: string | null) => void;
  onUpdateDay: (dayIdx: number, patch: { focusPlan?: string; blockMins?: number }) => void;
};

export default function TodayBlock({ schedule, todayIdx, week, onStartBlock, onUpdateDay }: Props) {
  const [expanded, setExpanded] = useState(false);
  const today = schedule.find((day) => day.dayIdx === todayIdx) ?? schedule[0];

  useEffect(() => {
    if (!expanded) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setExpanded(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [expanded]);

  if (!today) return null;
  const category = meta(today.category);
  const totalActual = week.reduce((sum, bucket) => sum + bucket.actualMins, 0);
  const totalTarget = week.reduce((sum, bucket) => sum + bucket.targetMins, 0);
  const pct = totalTarget > 0 ? Math.min(100, Math.round((totalActual / totalTarget) * 100)) : 0;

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
                {mins(today.blockMins)} · {today.sharePct}% OF WEEK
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
                  ? today.suggestedPlatforms.join(' · ')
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
              className="fixed inset-0 z-40 flex items-start justify-center overflow-auto bg-[#04060a]/80 p-4 backdrop-blur-md sm:p-8"
            >
              <div className="hud-panel hud-cut reticle-box animate-rise w-full max-w-[1500px] p-4">
                <div className="flex items-start justify-between gap-3 border-b border-white/10 pb-3">
                  <div>
                    <h3 className="font-display text-sm font-bold uppercase tracking-widest text-cyan-300">
                      WEEK PLAN {"//"} 7-DAY TACTICAL MATRIX
                    </h3>
                    <p className="mt-0.5 font-mono text-[10.5px] text-slate-500">
                      Edit a day's focus and block minutes — changes save when you leave the field.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setExpanded(false)}
                    className="border border-white/10 bg-white/5 p-1 text-slate-400 transition hover:border-cyan-400/40 hover:text-white"
                    aria-label="Close week plan"
                  >
                    <X />
                  </button>
                </div>

                <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
                  {schedule.map((day) => (
                    <WeekDayCard
                      key={day.dayIdx}
                      day={day}
                      today={day.dayIdx === todayIdx}
                      onUpdateDay={onUpdateDay}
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
  onUpdateDay,
}: {
  day: ScheduleDay;
  today: boolean;
  onUpdateDay: (dayIdx: number, patch: { focusPlan?: string; blockMins?: number }) => void;
}) {
  const [plan, setPlan] = useState(day.focusPlan);
  const [blockMins, setBlockMins] = useState(String(day.blockMins));
  const category = meta(day.category);

  useEffect(() => {
    setPlan(day.focusPlan);
    setBlockMins(String(day.blockMins));
  }, [day.focusPlan, day.blockMins]);

  function savePlan() {
    const next = plan.trim();
    if (next && next !== day.focusPlan) onUpdateDay(day.dayIdx, { focusPlan: next });
  }

  function saveMins() {
    const parsed = Number(blockMins);
    const next = Number.isFinite(parsed) ? Math.max(0, Math.min(1440, Math.round(parsed))) : day.blockMins;
    if (next !== day.blockMins) onUpdateDay(day.dayIdx, { blockMins: next });
    else setBlockMins(String(day.blockMins));
  }

  return (
    <div
      className={`flex flex-col gap-1.5 border bg-black/60 p-2.5 ${
        today ? "border-cyan-400/60 bg-cyan-400/[0.06]" : "border-white/10"
      }`}
    >
      <div className="flex items-center justify-between font-mono">
        <span className={`text-[11px] font-bold uppercase ${today ? "text-cyan-300" : "text-slate-200"}`}>
          {day.dayName}
        </span>
        <span className={`text-[8.5px] ${today ? "font-bold text-amber-300" : "text-slate-600"}`}>
          {today ? "ACTIVE" : `${day.sharePct}%`}
        </span>
      </div>

      <span className={`font-mono text-[8.5px] font-bold uppercase tracking-[0.12em] ${category.text}`}>
        {category.label}
      </span>

      <label className="flex items-center gap-1.5 font-mono text-[9px] text-slate-500">
        <span className="shrink-0">Block</span>
        <input
          type="number"
          min={0}
          max={1440}
          step={5}
          value={blockMins}
          onChange={(e) => setBlockMins(e.target.value)}
          onBlur={saveMins}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") {
              setBlockMins(String(day.blockMins));
              e.currentTarget.blur();
            }
          }}
          className="num w-full border border-white/10 bg-black/60 px-1.5 py-1 font-mono text-[10.5px] text-slate-200 outline-none focus:border-cyan-400/50"
        />
        <span className="shrink-0">m</span>
      </label>

      <textarea
        value={plan}
        rows={4}
        onChange={(e) => setPlan(e.target.value)}
        onBlur={savePlan}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            setPlan(day.focusPlan);
            e.currentTarget.blur();
          }
        }}
        className="w-full resize-none border border-white/10 bg-black/60 px-1.5 py-1 font-mono text-[10.5px] leading-snug text-slate-300 outline-none focus:border-cyan-400/50"
        aria-label={`${day.dayName} focus plan`}
      />
    </div>
  );
}
