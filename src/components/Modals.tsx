import { useEffect, useState } from "react";
import type { Dashboard } from "../lib/types";
import { api, errorText } from "../lib/api";
import { formatMinorUnits, parseMinorUnits, usdCentsToXp } from "../lib/money";
import { maskMoneyText } from "../lib/privacy";
import { Chevron, Spinner } from "./icons";

type ShellProps = {
  title: string;
  subtitle: string;
  onClose: () => void;
  children: React.ReactNode;
};

function ModalShell({ title, subtitle, onClose, children }: ShellProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      data-hud-modal="open"
      className="animate-fade fixed inset-0 z-50 grid place-items-center bg-[#04060a]/80 p-6 backdrop-blur-md"
    >
      <div className="hud-panel hud-cut reticle-box animate-rise w-full max-w-md p-5">
        <div className="flex items-start justify-between gap-4 border-b border-white/10 pb-2.5">
          <div>
            <h3 className="font-display text-base font-bold uppercase tracking-wider text-cyan-300">{title}</h3>
            <p className="mt-0.5 font-mono text-[10.5px] text-slate-500">{subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer border border-white/10 bg-white/5 px-2 py-1 font-mono text-[10px] text-slate-400 transition hover:border-cyan-400/40 hover:text-white"
            aria-label="Close"
          >
            ESC
          </button>
        </div>
        <div className="mt-4 space-y-3">{children}</div>
      </div>
    </div>
  );
}

function Label({ children, tone = "text-cyan-300" }: { children: React.ReactNode; tone?: string }) {
  return (
    <span className={`mb-1 block font-mono text-[10px] font-semibold uppercase tracking-[0.14em] ${tone}`}>
      {children}
    </span>
  );
}

function PlatformSelect({
  value,
  onChange,
  platforms,
  allowNone,
}: {
  value: string;
  onChange: (v: string) => void;
  platforms: string[];
  allowNone?: boolean;
}) {
  return (
    <div className="relative">
      <select value={value} onChange={(e) => onChange(e.target.value)} className="field appearance-none pr-8 [&>option]:bg-slate-900">
        {allowNone ? <option value="">— none —</option> : null}
        {platforms.map((p) => (
          <option key={p} value={p}>
            {p}
          </option>
        ))}
      </select>
      <Chevron className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
    </div>
  );
}

type CommonProps = {
  dashboard: Dashboard;
  onClose: () => void;
  onSaved: (d: Dashboard) => void;
  notify: (message: string, tone: "ok" | "err") => void;
  onEarn: (base: number, x?: number, y?: number, color?: string) => void;
};

export function LogWorkModal({ dashboard, onClose, onSaved, notify, onEarn }: CommonProps) {
  const platformIds = dashboard.platforms.map((p) => p.platformId);
  const [platformId, setPlatformId] = useState(platformIds[0] ?? "");
  const [duration, setDuration] = useState("50");
  const [focusMode, setFocusMode] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const mins = Number(duration);
    if (!platformId || !Number.isFinite(mins) || mins <= 0) {
      notify("Pick a platform and a positive duration.", "err");
      return;
    }
    setBusy(true);
    try {
      const d = await api.logWork(platformId, Math.round(mins), focusMode, note.trim() || null);
      onSaved(d);
      onEarn(Math.round(mins * 3), window.innerWidth / 2, 140, "#00F0FF");
      notify(`Logged ${Math.round(mins)}m on ${platformId}.`, "ok");
      onClose();
    } catch (err) {
      notify(errorText(err), "err");
    } finally {
      setBusy(false);
    }
  }

  return (
    <ModalShell title="Log Work" subtitle="Writes a work_session row plus an auto_session note." onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <div>
          <Label>Platform</Label>
          <PlatformSelect value={platformId} onChange={setPlatformId} platforms={platformIds} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label>Minutes</Label>
            <input
              type="number"
              min={1}
              value={duration}
              onChange={(e) => setDuration(e.target.value)}
              className="field num font-mono"
            />
          </div>
          <div>
            <Label>Focus Mode</Label>
            <button
              type="button"
              onClick={() => setFocusMode((v) => !v)}
              className={`flex h-[34px] w-full items-center justify-between rounded-[0.6rem] border px-2.5 text-[12px] transition ${
                focusMode
                  ? "border-cyan-400/40 bg-cyan-400/[0.1] text-cyan-200"
                  : "border-white/10 bg-slate-950/55 text-slate-400"
              }`}
            >
              {focusMode ? "Enabled" : "Off"}
              <span
                className={`relative h-4 w-7 rounded-full transition ${focusMode ? "bg-cyan-400/70" : "bg-slate-700"}`}
              >
                <span
                  className={`absolute top-[2px] h-3 w-3 rounded-full bg-white transition-all ${
                    focusMode ? "left-[14px]" : "left-[2px]"
                  }`}
                />
              </span>
            </button>
          </div>
        </div>
        <div>
          <Label>What did you finish?</Label>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
            placeholder="Optional summary, stored on the session and in the note."
            className="field resize-none"
          />
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-accent" disabled={busy}>
            {busy ? <Spinner /> : null}
            Save Session
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

export function PayoutModal({
  dashboard,
  onClose,
  onSaved,
  notify,
  onEarn,
  privacyMode,
}: CommonProps & { privacyMode: boolean }) {
  const platformIds = dashboard.platforms.map((p) => p.platformId);
  const [platformId, setPlatformId] = useState(platformIds[0] ?? "");
  const [amount, setAmount] = useState("");
  const [gross, setGross] = useState("");
  const [fee, setFee] = useState("");
  const [fxRate, setFxRate] = useState("");
  const [settled, setSettled] = useState("");
  const [busy, setBusy] = useState(false);

  const parsedUsd = parseMinorUnits(amount);
  const parsedGross = gross === "" ? parsedUsd : parseMinorUnits(gross);
  const parsedFee = fee === "" ? 0 : parseMinorUnits(fee);
  const rateValid = /^[0-9]+(?:\.[0-9]+)?$/.test(fxRate.trim()) && Number(fxRate) > 0;
  const previewNetPaise =
    parsedGross !== null &&
    parsedFee !== null &&
    parsedGross > parsedFee &&
    fxRate.trim() !== "" &&
    rateValid
      ? Math.round((parsedGross - parsedFee) * Number(fxRate))
      : null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const usdCents = parseMinorUnits(amount);
    if (!platformId || usdCents === null || usdCents <= 0) {
      notify("Enter a platform and a USD amount above zero.", "err");
      return;
    }
    const grossCents = gross === "" ? null : parseMinorUnits(gross);
    if (gross !== "" && (grossCents === null || grossCents <= 0)) {
      notify("Gross amount must be a valid USD amount above zero.", "err");
      return;
    }
    const feeCents = fee === "" ? null : parseMinorUnits(fee);
    if (fee !== "" && feeCents === null) {
      notify("Fee must be a valid USD amount.", "err");
      return;
    }
    if (feeCents !== null && feeCents > (grossCents ?? usdCents)) {
      notify("Fee cannot be greater than the payout amount.", "err");
      return;
    }
    if (fxRate.trim() !== "" && !rateValid) {
      notify("Enter a plain positive FX rate (for example 83.25).", "err");
      return;
    }
    const inrPaise = settled === "" ? null : parseMinorUnits(settled);
    if (inrPaise === null && settled !== "") {
      notify("Settled INR must be a valid number.", "err");
      return;
    }
    setBusy(true);
    try {
      const d = await api.recordPayout(platformId, amount, settled === "" ? null : settled, {
        gross: gross === "" ? null : gross,
        fee: fee === "" ? null : fee,
        fxRate: fxRate.trim() === "" ? null : fxRate.trim(),
      });
      onSaved(d);
      onEarn(usdCentsToXp(usdCents), window.innerWidth / 2, 140, "#00FF9D");
      notify(
        `Recorded ${maskMoneyText(formatMinorUnits(usdCents, "USD"), privacyMode)} from ${platformId}.`,
        "ok"
      );
      onClose();
    } catch (err) {
      notify(errorText(err), "err");
    } finally {
      setBusy(false);
    }
  }

  return (
    <ModalShell title="Record Payout" subtitle="Settled payouts drive the ledger and the ₹/hr rates." onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <div>
          <Label>Platform</Label>
          <PlatformSelect value={platformId} onChange={setPlatformId} platforms={platformIds} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label>Amount (USD)</Label>
            <input
              type="number"
              step="0.01"
              min={0}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0.00"
              className={`field num font-mono ${privacyMode ? "privacy-mask" : ""}`}
            />
          </div>
          <div>
            <Label>Gross (USD)</Label>
            <input
              type="number"
              step="0.01"
              min={0}
              value={gross}
              onChange={(e) => setGross(e.target.value)}
              placeholder="optional"
              className={`field num font-mono ${privacyMode ? "privacy-mask" : ""}`}
            />
          </div>
          <div>
            <Label>Fee (USD)</Label>
            <input
              type="number"
              step="0.01"
              min={0}
              value={fee}
              onChange={(e) => setFee(e.target.value)}
              placeholder="optional"
              className={`field num font-mono ${privacyMode ? "privacy-mask" : ""}`}
            />
          </div>
          <div>
            <Label>FX Rate (INR per USD)</Label>
            <input
              type="number"
              step="0.0001"
              min={0}
              value={fxRate}
              onChange={(e) => setFxRate(e.target.value)}
              placeholder="optional"
              className={`field num font-mono ${privacyMode ? "privacy-mask" : ""}`}
            />
          </div>
        </div>
        <div>
          <Label>Settled (INR)</Label>
          <input
            type="number"
            step="0.01"
            min={0}
            value={settled}
            onChange={(e) => setSettled(e.target.value)}
            placeholder="optional, auto-calculated from gross, fee and FX rate"
            className={`field num font-mono ${privacyMode ? "privacy-mask" : ""}`}
          />
        </div>
        {previewNetPaise !== null ? (
          <p className="border border-emerald-400/30 bg-emerald-500/10 px-2.5 py-1.5 font-mono text-[11px] text-emerald-200">
            Net INR preview:{" "}
            <span className={privacyMode ? "privacy-mask" : undefined}>
              {formatMinorUnits(previewNetPaise, "INR")}
            </span>
          </p>
        ) : null}
        <p className="text-[10.5px] leading-relaxed text-slate-500">
          A payout resets unbilled minutes for that platform, since unbilled work counts only after the last payment date.
        </p>
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-accent" disabled={busy}>
            {busy ? <Spinner /> : null}
            Record Payout
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

export function QuickNoteModal({ dashboard, onClose, onSaved, notify, onEarn }: CommonProps) {
  const platformIds = dashboard.platforms.map((p) => p.platformId);
  const [platformId, setPlatformId] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!body.trim()) {
      notify("Write something before saving.", "err");
      return;
    }
    const finalTitle = title.trim() || `Note (${platformId || "general"})`;
    setBusy(true);
    try {
      const d = await api.addNote(finalTitle, body, platformId || null);
      onSaved(d);
      onEarn(30, window.innerWidth / 2, 140, "#A855F7");
      notify("Note saved.", "ok");
      onClose();
    } catch (err) {
      notify(errorText(err), "err");
    } finally {
      setBusy(false);
    }
  }

  return (
    <ModalShell title="Quick Note" subtitle="Markdown supported · indexed in notes_fts." onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <div className="grid grid-cols-[1fr_9rem] gap-3">
          <div>
            <Label>Title</Label>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Note title"
              className="field"
            />
          </div>
          <div>
            <Label>Platform</Label>
            <PlatformSelect value={platformId} onChange={setPlatformId} platforms={platformIds} allowNone />
          </div>
        </div>
        <div>
          <Label>Body</Label>
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={6}
            placeholder={"**What happened?**\n- blocker or win\n- next step"}
            className="field resize-none font-mono text-[11.5px] leading-relaxed"
          />
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-accent" disabled={busy}>
            {busy ? <Spinner /> : null}
            Save Note
          </button>
        </div>
      </form>
    </ModalShell>
  );
}
