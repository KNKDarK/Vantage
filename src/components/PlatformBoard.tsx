import { useState } from "react";
import type { Dashboard, PlatformRate } from "../lib/types";
import { mins, relTime, titleCase } from "../lib/format";
import { formatMinorUnits } from "../lib/money";
import { EmptyState, ResizablePanel } from "./ui";

type Props = {
  data: Dashboard;
  onUpdate: (
    platformId: string,
    patch: { status?: string; nextAction?: string }
  ) => Promise<boolean>;
  onEarn: (base: number, x?: number, y?: number, color?: string) => void;
  notify: (message: string, tone: "ok" | "err") => void;
  privacyMode: boolean;
  rigLabel: (id: string) => string;
};

const HEAT: Record<string, { label: string; cls: string; bar: string }> = {
  dormant: {
    label: "COLD",
    cls: "border-slate-600 bg-slate-800/60 text-slate-400",
    bar: "bg-slate-500",
  },
  pending: {
    label: "WARMING",
    cls: "border-amber-400/45 bg-amber-500/15 text-amber-300",
    bar: "bg-amber-400",
  },
  assessment: {
    label: "LOCKED IN",
    cls: "border-cyan-400/55 bg-cyan-500/20 text-cyan-200",
    bar: "bg-cyan-400",
  },
  active: {
    label: "CLEARED",
    cls: "border-emerald-400/55 bg-emerald-500/20 text-emerald-200",
    bar: "bg-emerald-400",
  },
};

const CYCLE = ["dormant", "pending", "assessment", "active"];

function nextStatus(status: string): string {
  const index = CYCLE.indexOf(status);
  return CYCLE[(index + 1) % CYCLE.length] ?? "pending";
}

type Filter = "open" | "earners" | "all";

export default function PlatformBoard({
  data,
  onUpdate,
  onEarn,
  notify,
  privacyMode,
  rigLabel,
}: Props) {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("open");

  const openRows = data.platforms.filter((row) => row.status === "pending" || row.status === "assessment");
  const earnerRows = data.platforms.filter((row) => row.status === "active");
  const rows = data.platforms.filter((row) => {
    if (filter === "open") return row.status === "pending" || row.status === "assessment";
    if (filter === "earners") return row.status === "active";
    return true;
  });

  async function saveAction(row: PlatformRate) {
    const draft = drafts[row.platformId];
    if (draft === undefined) return;
    const next = draft.trim();
    if (next === (row.nextAction ?? "")) {
      setDrafts((current) => {
        const copy = { ...current };
        delete copy[row.platformId];
        return copy;
      });
      return;
    }
    setSavingId(row.platformId);
    try {
      await onUpdate(row.platformId, { nextAction: next });
    } finally {
      setSavingId(null);
    }
  }

  async function cycleHeat(row: PlatformRate) {
    const status = nextStatus(row.status);
    await onUpdate(row.platformId, { status });
  }

  async function clearRig(row: PlatformRate, e: React.MouseEvent<HTMLButtonElement>) {
    if (row.status === "active") {
      notify(`${titleCase(row.platformId).toUpperCase()} ALREADY ONLINE`, "ok");
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const ok = await onUpdate(row.platformId, { status: "active" });
    if (!ok) return;
    onEarn(100, rect.left, rect.top, "#00FF9D");
    notify(`${titleCase(row.platformId).toUpperCase()} GATE BREACHED // +100 XP`, "ok");
  }

  const filterButton = (key: Filter, label: string, count: number) => (
    <button
      key={key}
      type="button"
      onClick={() => setFilter(key)}
      className={`cursor-pointer px-2.5 py-1 font-display text-xs font-bold uppercase tracking-wider transition ${
        filter === key
          ? "border border-amber-400/45 bg-amber-400/20 text-amber-200"
          : "text-slate-400 hover:text-white"
      }`}
    >
      {label} <span className="num">({count})</span>
    </button>
  );

  return (
    <ResizablePanel id="board" className="hud-cut-sm space-y-4 p-4 sm:p-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="font-display text-base font-bold uppercase tracking-wider text-white sm:text-lg">
              ACTIVE BOUNTIES &amp; PLATFORM RIGS
            </h2>
            <span className="border border-emerald-400/35 bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-300">
              {earnerRows.length} ONLINE EARNERS
            </span>
          </div>
          <p className="mt-0.5 font-mono text-xs text-slate-400">
            Cycle momentum heat or deploy directly into assessment &amp; bounty tracks (+100 XP per clear)
          </p>
        </div>

        <div className="flex items-center self-start border border-white/10 bg-black/80 p-1 sm:self-auto">
          {filterButton("open", "OPEN TARGETS", openRows.length)}
          {filterButton("earners", "EARNERS", earnerRows.length)}
          {filterButton("all", "ALL", data.platforms.length)}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {rows.map((row, index) => {
          const heat = HEAT[row.status] ?? HEAT.pending;
          const isCleared = row.status === "active";
          const draft = drafts[row.platformId] ?? row.nextAction ?? "";
          const dirty = drafts[row.platformId] !== undefined && draft.trim() !== (row.nextAction ?? "");
          const code = `RG-${String(index + 1).padStart(2, "0")}`;

          return (
            <div
              key={row.platformId}
              className={`group flex flex-col justify-between gap-3 border bg-black/80 p-3.5 transition ${
                isCleared
                  ? "border-emerald-400/35 hover:bg-cyber-elevated/90"
                  : "border-white/12 hover:border-cyan-400/45 hover:bg-cyber-elevated/90"
              }`}
            >
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] font-bold tracking-widest text-cyan-400">
                    {code} {"//"} {row.status.toUpperCase()}
                  </span>
                  <button
                    type="button"
                    onClick={() => void cycleHeat(row)}
                    title="Click to cycle momentum heat"
                    className={`cursor-pointer border px-2 py-0.5 font-mono text-[9px] font-bold uppercase transition ${heat.cls}`}
                  >
                    {heat.label}
                  </button>
                </div>

                <div>
                  <h3 className="font-display text-base font-bold tracking-wide text-white">
                    {privacyMode ? rigLabel(row.platformId) : titleCase(row.platformId)}
                  </h3>
                  <p className="mt-0.5 font-mono text-[10px] text-slate-500">
                    checked {relTime(row.lastCheckedAt)} · {privacyMode ? "0m" : row.totalMins > 0 ? mins(row.totalMins) : "0m"} tracked
                  </p>
                </div>

                <div className="relative">
                  <input
                    value={privacyMode ? "••••••••••••" : draft}
                    readOnly={privacyMode}
                    placeholder="+ set next move or intel…"
                    onChange={(e) =>
                      setDrafts((current) => ({ ...current, [row.platformId]: e.target.value }))
                    }
                    onBlur={() => void saveAction(row)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") e.currentTarget.blur();
                      if (e.key === "Escape") {
                        setDrafts((current) => {
                          const copy = { ...current };
                          delete copy[row.platformId];
                          return copy;
                        });
                        e.currentTarget.blur();
                      }
                    }}
                    className={`w-full border bg-cyber-panel px-2.5 py-1.5 font-mono text-[11px] text-slate-200 outline-none transition placeholder:text-slate-600 ${
                      dirty
                        ? "border-cyan-400/45 bg-cyan-400/[0.05] text-cyan-100"
                        : "border-white/10 focus:border-cyan-400"
                    }`}
                  />
                  {savingId === row.platformId ? (
                    <span className="absolute right-2 top-1/2 h-2.5 w-2.5 -translate-y-1/2 animate-pulse rounded-full bg-cyan-400/70" />
                  ) : null}
                </div>

                {row.blocker ? (
                  <p className="truncate border-l-2 border-amber-400/70 bg-black/60 px-2 py-1 font-mono text-[10px] text-amber-200/90">
                    ⚠ {row.blocker}
                  </p>
                ) : null}
              </div>

              <div className="flex items-center justify-between border-t border-white/10 pt-2">
                <div className="font-mono text-[10px] text-slate-500">
                  {privacyMode ? (
                    <span>no yield yet</span>
                  ) : (
                    <span className="flex flex-wrap items-center gap-1.5">
                      {row.unbilledMins > 0 ? (
                        <span className="text-amber-300">{mins(row.unbilledMins)} unbilled</span>
                      ) : null}
                      {row.usdCentsPerHr > 0 ? (
                        <span>{formatMinorUnits(row.usdCentsPerHr, "USD")}/hr</span>
                      ) : null}
                      {row.effectiveInrPaisePerHr > 0 ? (
                        <span
                          title="Effective hourly rate: net payouts in INR divided by tracked session hours"
                          className="border border-emerald-400/40 bg-emerald-500/10 px-1.5 py-0.5 text-emerald-300"
                        >
                          EFF {formatMinorUnits(row.effectiveInrPaisePerHr, "INR")}/hr
                        </span>
                      ) : null}
                      {row.unbilledMins <= 0 &&
                      row.usdCentsPerHr <= 0 &&
                      row.effectiveInrPaisePerHr <= 0 ? (
                        <span>no yield yet</span>
                      ) : null}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <span
                    className={`font-mono text-[11px] font-bold ${
                      isCleared ? "text-emerald-300" : "text-amber-300"
                    }`}
                  >
                    {isCleared ? "CLEARED" : "+100 XP"}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => void clearRig(row, e)}
                    className={`cursor-pointer border px-2.5 py-1 font-display text-[11px] font-bold uppercase tracking-wider transition ${
                      isCleared
                        ? "border-emerald-400/35 bg-emerald-500/15 text-emerald-300"
                        : "border-cyan-400/45 bg-cyan-400/15 text-cyan-200 hover:bg-cyan-400 hover:text-black"
                    }`}
                  >
                    {isCleared ? "✓ CLEARED" : "CLEAR +100 XP"}
                  </button>
                </div>
              </div>
            </div>
          );
        })}

        {rows.length === 0 ? (
          <div className="col-span-full">
            <EmptyState>
              <span className="text-slate-400">
                {data.platforms.length === 0
                  ? "No rigs yet. Add the platforms you use during workspace setup."
                  : filter === "open"
                    ? "No open assessment targets — every rig is online."
                    : filter === "earners"
                      ? "No active earners yet. Clear a bounty to bring one online."
                      : "No platform rigs mapped yet."}
              </span>
              <span className="text-[11px]">
                Use the momentum button to cycle a rig, or clear it to bank +100 XP.
              </span>
            </EmptyState>
          </div>
        ) : null}
      </div>
    </ResizablePanel>
  );
}
