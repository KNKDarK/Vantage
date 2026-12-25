import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import type { Dashboard, Note, NoteFilter } from "../lib/types";
import { mins, relTime, titleCase } from "../lib/format";
import { formatMinorUnits } from "../lib/money";
import { EmptyState, ResizablePanel } from "./ui";
import Markdown from "./Markdown";
import { Sparkles, Spinner, X } from "./icons";

const FILTERS: { key: NoteFilter; label: string }[] = [
  { key: "all", label: "ALL" },
  { key: "auto_session", label: "AUTO-SESSION" },
  { key: "auto_digest", label: "CO-PILOT" },
  { key: "auto_milestone", label: "MILESTONES" },
  { key: "manual", label: "MANUAL" },
];

const TYPE_LABEL: Record<string, string> = {
  auto_session: "AUTO-SESSION",
  auto_digest: "CO-PILOT",
  auto_milestone: "MILESTONES",
  manual: "MANUAL",
};

const TYPE_STYLE: Record<string, string> = {
  auto_session: "border-cyan-400/40 bg-cyan-500/15 text-cyan-200",
  auto_digest: "border-violet-400/40 bg-violet-500/15 text-violet-200",
  auto_milestone: "border-emerald-400/40 bg-emerald-500/15 text-emerald-200",
  manual: "border-white/25 bg-white/10 text-slate-200",
};

// Reveals the co-pilot debrief character by character, capped at roughly two
// seconds no matter how long the digest is.
function useTypedText(text: string, enabled: boolean): { shown: string; done: boolean } {
  const [count, setCount] = useState(enabled && text.length > 0 ? 0 : text.length);

  useEffect(() => {
    if (!enabled || text.length === 0) {
      setCount(text.length);
      return;
    }
    setCount(0);
    const step = Math.max(4, Math.ceil(text.length / 140));
    let shown = 0;
    const timer = window.setInterval(() => {
      shown = Math.min(text.length, shown + step);
      setCount(shown);
      if (shown >= text.length) window.clearInterval(timer);
    }, 16);
    return () => window.clearInterval(timer);
  }, [text, enabled]);

  return { shown: text.slice(0, count), done: count >= text.length };
}

type Props = {
  notes: Note[];
  digest: Note | null;
  dashboard: Dashboard;
  query: string;
  setQuery: Dispatch<SetStateAction<string>>;
  filter: NoteFilter;
  setFilter: Dispatch<SetStateAction<NoteFilter>>;
  loading: boolean;
  onReview: () => void;
  reviewing: boolean;
  privacyMode: boolean;
  rigLabel: (id: string) => string;
};

export default function NotesTimeline({
  notes,
  digest,
  dashboard,
  query,
  setQuery,
  filter,
  setFilter,
  loading,
  onReview,
  reviewing,
  privacyMode,
  rigLabel,
}: Props) {
  const openRigs = dashboard.platforms.filter(
    (platform) => platform.status === "pending" || platform.status === "assessment"
  );
  const strikeVector = [...openRigs]
    .sort((a, b) => {
      const weight = (status: string) => (status === "assessment" ? 0 : 1);
      return weight(a.status) - weight(b.status) || b.unbilledMins - a.unbilledMins;
    })
    .slice(0, 3);
  const typedDigest = useTypedText(digest?.bodyMd ?? "", Boolean(digest));

  return (
    <ResizablePanel id="notes" className="hud-cut reticle-box flex h-full min-h-0 w-full flex-col space-y-4 p-4 sm:p-5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-base font-bold uppercase tracking-wider text-white sm:text-lg">
              NEURAL CO-PILOT &amp; MEMORY CORE
            </h2>
            <span className="border border-violet-400/40 bg-violet-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-violet-300">
              notes_fts
            </span>
          </div>
          <p className="mt-0.5 font-mono text-xs text-slate-400">
            Local tactical synthesis + instant full-text telemetry index
          </p>
        </div>
        <span className="num border border-cyan-400/30 bg-black/80 px-2.5 py-1 font-mono text-xs font-bold text-cyan-300">
          {notes.length} LOGS
        </span>
      </div>

      <div className="space-y-3 border border-violet-400/40 bg-gradient-to-br from-violet-950/40 via-black/90 to-cyan-950/30 p-4">
        <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2">
          <div className="flex items-center gap-2">
            <span className="h-2 w-2 animate-ping rounded-full bg-violet-400" />
            <span className="font-display text-xs font-bold uppercase tracking-widest text-violet-200">
              CO-PILOT {"//"} TACTICAL SYNTHESIS
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="font-mono text-[11px] text-slate-400">
              {digest ? relTime(digest.createdAt) : "live state"}
            </span>
            <button
              type="button"
              onClick={onReview}
              disabled={reviewing}
              className="cursor-pointer border border-violet-400/40 bg-violet-500/15 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase tracking-wider text-violet-200 transition hover:bg-violet-500/30 disabled:opacity-50"
            >
              {reviewing ? "RUNNING…" : "RUN"}
            </button>
          </div>
        </div>

        <div className="space-y-2.5 text-xs leading-relaxed">
          <div className="border-l-2 border-emerald-400 bg-black/60 p-2.5">
            <span className="font-mono font-bold uppercase text-emerald-300">LOOT CONFIRMED:</span>{" "}
            <span className="text-slate-200">
              <span className={privacyMode ? "privacy-mask" : undefined}>
                {formatMinorUnits(dashboard.kpis.totalUsdCents, "USD")} ({formatMinorUnits(dashboard.kpis.totalInrPaise, "INR")})
              </span>{" "}settled across{" "}
              {dashboard.kpis.activePlatforms} active rigs. {mins(dashboard.kpis.totalMins)} tracked,{" "}
              {mins(dashboard.kpis.unbilledMins)} unbilled.
            </span>
          </div>

          <div className="border-l-2 border-amber-400 bg-black/60 p-2.5">
            <span className="font-mono font-bold uppercase text-amber-300">BOTTLENECK SCAN:</span>{" "}
            <span className="text-slate-200">
              {openRigs.length > 0
                ? `${openRigs.length} assessment gate${openRigs.length === 1 ? "" : "s"} still locked (${openRigs
                    .slice(0, 3)
                    .map((platform) => (privacyMode ? rigLabel(platform.platformId) : titleCase(platform.platformId)))
                    .join(", ")}). Clear two to open a steady hourly queue.`
                : "Zero open assessment bottlenecks. Every platform rig is online and primed for yield."}
            </span>
          </div>

          <div className="border-l-2 border-cyan-400 bg-black/60 p-2.5">
            <div className="mb-1 font-mono font-bold uppercase text-cyan-300">
              HIGHEST-LEVERAGE STRIKE VECTOR:
            </div>
            <ul className="space-y-1 font-mono text-[11px] text-slate-200">
              {strikeVector.length > 0 ? (
                strikeVector.map((platform, index) => (
                  <li key={platform.platformId}>
                    &gt; [{String(index + 1).padStart(2, "0")}]{" "}
                    <strong className="text-white">
                      {privacyMode ? rigLabel(platform.platformId) : titleCase(platform.platformId)}
                    </strong>
                    {platform.nextAction ? (
                      <span className={`text-slate-400 ${privacyMode ? "privacy-mask" : ""}`}>
                        {" "}— {platform.nextAction}
                      </span>
                    ) : (
                      <span className="text-slate-400">
                        {" "}
                        — clear {platform.status === "assessment" ? "the assessment" : "the pending gate"}
                      </span>
                    )}
                  </li>
                ))
              ) : (
                <li>&gt; [00] All gates clear — deploy the loadout into new outbound work.</li>
              )}
            </ul>
          </div>

          {digest ? (
            <div className="border border-cyan-400/25 bg-black/60 p-2.5">
              <div className="mb-1 flex items-center gap-1.5">
                <Sparkles className="h-3 w-3 text-cyan-300" />
                <span className="font-mono text-[9.5px] font-bold uppercase tracking-[0.16em] text-cyan-300">
                  LATEST EVENING DIGEST
                </span>
                {typedDigest.done ? null : (
                  <span className="animate-pulse font-mono text-[10px] text-cyan-300">▍</span>
                )}
                <span className="ml-auto font-mono text-[9.5px] text-slate-500">
                  {relTime(digest.createdAt)}
                </span>
              </div>
              <div className="max-h-36 overflow-auto pr-1">
                <div className={privacyMode ? "privacy-mask" : undefined}>
                  <Markdown>{typedDigest.shown}</Markdown>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </div>

      <div className="relative">
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-xs text-cyan-400">
          &gt;_
        </span>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Query notes_fts index (e.g., payout, blocker, debrief)…"
          className="w-full border border-white/15 bg-black/85 py-2 pl-9 pr-8 font-mono text-xs text-white placeholder-slate-500 outline-none focus:border-cyan-400"
        />
        {loading ? (
          <Spinner className="absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-cyan-300" />
        ) : query ? (
          <button
            type="button"
            onClick={() => setQuery("")}
            className="absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer p-0.5 text-slate-500 transition hover:text-slate-200"
            aria-label="Clear search"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {FILTERS.map((entry) => (
          <button
            key={entry.key}
            type="button"
            onClick={() => setFilter(entry.key)}
            className={`cursor-pointer border px-2.5 py-1 font-mono text-[11px] font-bold transition ${
              filter === entry.key
                ? "border-cyan-400/45 bg-cyan-400/20 text-cyan-200"
                : "border-white/10 bg-black/70 text-slate-400 hover:text-white"
            }`}
          >
            {entry.label}
          </button>
        ))}
      </div>

      <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto pr-1">
        {notes.length === 0 ? (
          <EmptyState>
            <span className="text-slate-400">{query ? "0 records matching query in notes_fts." : "No notes yet."}</span>
            <span className="text-[11px]">Log work or run the evening review to build a timeline.</span>
          </EmptyState>
        ) : (
          notes.map((note, index) => (
            <article
              key={note.id}
              className="animate-rise space-y-1.5 border border-white/10 bg-black/80 p-3 transition hover:border-violet-400/35 hover:bg-cyber-elevated/80"
              style={{ animationDelay: `${Math.min(index, 8) * 30}ms` }}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`border px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase ${
                    TYPE_STYLE[note.noteType] ?? "border-white/25 bg-white/10 text-slate-200"
                  }`}
                >
                  {TYPE_LABEL[note.noteType] ?? note.noteType}
                </span>
                <span className="ml-auto shrink-0 font-mono text-[10px] text-slate-500">
                  {relTime(note.createdAt)}
                </span>
              </div>
              <h4
                className={`font-display text-xs font-bold text-white sm:text-sm ${
                  privacyMode ? "privacy-mask" : ""
                }`}
              >
                {note.title}
              </h4>
              {note.platformId ? (
                <span className="inline-block border border-white/10 bg-black/50 px-1.5 py-0.5 font-mono text-[9.5px] text-slate-400">
                  {privacyMode ? rigLabel(note.platformId) : titleCase(note.platformId)}
                </span>
              ) : null}
              <div className={`text-slate-400 ${privacyMode ? "privacy-mask" : ""}`}>
                <Markdown>{note.bodyMd}</Markdown>
              </div>
            </article>
          ))
        )}
      </div>
    </ResizablePanel>
  );
}
