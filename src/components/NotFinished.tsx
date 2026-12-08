import { useEffect, useState } from "react";
import type { PlatformRate } from "../lib/types";
import { blockerToSend, blockerUnchanged } from "../lib/blocker";
import { mins, relTime, titleCase } from "../lib/format";
import { DOT_STYLE, STATUS_STYLE } from "../lib/platformStatus";
import { EmptyState, ResizablePanel } from "./ui";
import { api, errorText } from "../lib/api";

type Props = {
  platforms: PlatformRate[];
  onUpdate?: (
    platformId: string,
    patch: { status?: string | null; nextAction?: string | null; blocker?: string | null }
  ) => void | Promise<unknown>;
  notify?: (message: string, tone: "ok" | "err") => void;
};

export default function NotFinished({ platforms, onUpdate, notify }: Props) {
  return (
    <ResizablePanel id="unfinished" vertical={false} className="hud-cut-sm flex w-full flex-col p-3">
      <div className="flex items-baseline gap-2">
        <h2 className="font-display text-[13px] font-bold uppercase tracking-wider text-slate-100">
          <span className="bg-gradient-to-r from-rose-300 via-amber-200 to-cyan-200 bg-clip-text text-transparent">
            BLOCKER LEDGER
          </span>
        </h2>
        <span className="num border border-rose-400/25 bg-rose-400/[0.08] px-1.5 font-mono text-[9.5px] text-rose-200">
          {platforms.length}
        </span>
        <p className="ml-auto hidden truncate font-mono text-[10px] text-slate-500 sm:block">
          Unfinished work from other days · reason required
        </p>
      </div>

      <div className="mt-2 flex min-h-0 gap-2 overflow-x-auto pb-0.5">
        {platforms.length === 0 ? (
          <div className="w-full">
            <EmptyState>
              <span className="text-emerald-300">Nothing left unfinished.</span>
              <span className="text-[11px]">All caught up — nice work.</span>
            </EmptyState>
          </div>
        ) : (
          platforms.map((row) => (
            <NotFinishedCard key={row.platformId} row={row} onUpdate={onUpdate} notify={notify} />
          ))
        )}
      </div>
    </ResizablePanel>
  );
}

function NotFinishedCard({
  row,
  onUpdate,
  notify,
}: {
  row: PlatformRate;
  onUpdate?: (
    platformId: string,
    patch: { status?: string | null; nextAction?: string | null; blocker?: string | null }
  ) => void | Promise<unknown>;
  notify?: (message: string, tone: "ok" | "err") => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(row.blocker ?? "");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!editing) setDraft(row.blocker ?? "");
  }, [row.blocker, editing]);

  async function save() {
    const next = blockerToSend(draft);
    if (blockerUnchanged(draft, row.blocker)) {
      setEditing(false);
      return;
    }
    setSaving(true);
    try {
      if (onUpdate) {
        await onUpdate(row.platformId, { blocker: next });
      } else {
        await api.updatePlatform(row.platformId, null, null, next);
      }
      notify?.("Reason saved", "ok");
    } catch (err) {
      notify?.(errorText(err), "err");
    } finally {
      setSaving(false);
      setEditing(false);
    }
  }

  return (
    <div
      title={`${titleCase(row.platformId)} · ${row.nextAction || "no next move set"} · checked ${relTime(row.lastCheckedAt)}`}
      className="group relative flex w-[16rem] shrink-0 flex-col gap-1.5 overflow-hidden border border-white/10 bg-black/70 px-2.5 py-2 transition-all duration-300 hover:-translate-y-0.5 hover:border-rose-400/30 hover:shadow-[0_0_18px_rgba(251,113,133,0.12)]"
    >
      <div className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-rose-400/60 via-amber-300/40 to-transparent" />
      <div className="flex items-center gap-1.5">
        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${DOT_STYLE[row.status] ?? "bg-slate-600"}`} />
        <span className="truncate text-[11.5px] font-medium text-slate-200">{titleCase(row.platformId)}</span>
        <span
          className={`ml-auto shrink-0 border px-1 py-[1px] text-[9px] font-medium capitalize ${
            STATUS_STYLE[row.status] ?? "border-white/10 bg-white/[0.03] text-slate-300"
          }`}
        >
          {row.status}
        </span>
      </div>

      {row.nextAction ? (
        <p className="truncate font-mono text-[10px] text-slate-400">
          <span className="text-slate-600">next:</span> {row.nextAction}
        </p>
      ) : null}

      <div className="min-h-[1.6rem]">
        {editing ? (
          <textarea
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => void save()}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setDraft(row.blocker ?? "");
                setEditing(false);
              }
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) e.currentTarget.blur();
            }}
            rows={2}
            placeholder="Why not done? (blocker, missing info, waiting on…)"
            className="w-full resize-none border border-amber-400/30 bg-black/70 px-1.5 py-1 font-mono text-[10px] text-slate-200 outline-none focus:border-amber-400/50"
          />
        ) : (
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="w-full cursor-pointer border border-dashed border-white/10 px-1.5 py-1 text-left font-mono text-[10px] transition hover:border-amber-400/30"
          >
            {row.blocker ? (
              <span className="text-amber-200/90">⚠ {row.blocker}</span>
            ) : (
              <span className="text-slate-600">+ add reason…</span>
            )}
          </button>
        )}
      </div>

      <div className="flex items-center justify-between font-mono text-[9px] text-slate-500">
        <span>checked {relTime(row.lastCheckedAt)}</span>
        {row.unbilledMins > 0 ? <span className="text-amber-300">{mins(row.unbilledMins)} unbilled</span> : null}
      </div>
      {saving ? (
        <span className="absolute bottom-1 right-1 h-1.5 w-1.5 animate-pulse rounded-full bg-cyan-400" />
      ) : null}
    </div>
  );
}
