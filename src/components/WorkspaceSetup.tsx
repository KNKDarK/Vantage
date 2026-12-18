import { useEffect, useMemo, useState } from "react";
import { balanceMatrix, setTrackShare } from "../lib/workspaceSetup";
import { CATEGORIES, normalizeUrl, siteIdFromUrl, siteNameFromUrl } from "../lib/sites";
import { isValidTimezone } from "../lib/format";
import { formatMinorDecimal, parseMinorUnits } from "../lib/money";
import type { EnergyMatrix, SiteCategory, WorkspaceCurrency, WorkspaceSite, WorkspaceState } from "../lib/types";
import Ambient from "./Ambient";

type Props = {
  initial: WorkspaceState;
  operatorName: string;
  initialTimezone: string;
  onDone: (state: WorkspaceState, operatorName: string, timezone: string) => Promise<void>;
};

const STEPS = ["IDENTITY", "TRACKS & RIGS", "WEEKLY MATRIX"] as const;
const CURRENCY: WorkspaceCurrency[] = ["USD", "INR", "EUR"];
const HOURS = [15, 22, 30];
const TIMEZONES = ["UTC", "Asia/Kolkata", "Asia/Dubai", "Asia/Singapore", "Asia/Tokyo", "Australia/Sydney", "Europe/London", "Europe/Berlin", "America/New_York", "America/Chicago", "America/Los_Angeles"];

function timeZoneOptions(current: string): string[] {
  const values = ["local", ...TIMEZONES];
  return current && !values.includes(current) ? ["local", current, ...TIMEZONES] : values;
}

export default function WorkspaceSetup({ initial, operatorName, initialTimezone, onDone }: Props) {
  const [step, setStep] = useState(0);
  const [name, setName] = useState(operatorName);
  const [currency, setCurrency] = useState<WorkspaceCurrency>(initial.currency ?? "USD");
  const [timezone, setTimezone] = useState(initialTimezone || "local");
  const [weeklyHours, setWeeklyHours] = useState(initial.weeklyTargetHours ?? 22);
  const [focus, setFocus] = useState<Set<SiteCategory>>(() => new Set(initial.focusAreas));
  const [sites, setSites] = useState<WorkspaceSite[]>(initial.sites);
  const [matrix, setMatrix] = useState<EnergyMatrix>(() => balanceMatrix(initial.focusAreas, initial.energyMatrix));
  const [siteName, setSiteName] = useState("");
  const [siteUrl, setSiteUrl] = useState("");
  const [siteCategory, setSiteCategory] = useState<SiteCategory>("freelancing");
  const [targetRate, setTargetRate] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const tracks = useMemo(() => [...focus], [focus]);
  const selectedTotal = tracks.reduce((sum, track) => sum + (matrix[track] ?? 0), 0);
  const selectedCategories = CATEGORIES.filter((category) => category.id !== "general");

  useEffect(() => {
    setMatrix((current) => balanceMatrix(tracks, current));
  }, [tracks]);

  function toggleTrack(track: SiteCategory) {
    setFocus((current) => {
      const next = new Set(current);
      if (next.has(track)) next.delete(track);
      else next.add(track);
      return next;
    });
  }

  function addRig(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalizedUrl = normalizeUrl(siteUrl);
    const rawRate = targetRate.trim();
    const rateMinor = rawRate === "" ? 0 : parseMinorUnits(rawRate);
    if (!normalizedUrl) {
      setError("Enter a valid site address, such as example.com.");
      return;
    }
    if (rateMinor === null || rateMinor < 0 || rateMinor > 100_000_000) {
      setError("Target rate must be a plain decimal between 0 and 1,000,000.");
      return;
    }
    const id = siteIdFromUrl(normalizedUrl);
    if (sites.some((site) => site.id === id)) {
      setError("That site is already in your rig list.");
      return;
    }
    setSites((current) => [...current, {
      id,
      name: siteName.trim() || siteNameFromUrl(normalizedUrl),
      url: normalizedUrl,
      category: siteCategory,
      role: "work",
      board: true,
      custom: true,
      targetRateMinor: rateMinor,
    }]);
    setSiteName("");
    setSiteUrl("");
    setTargetRate("");
    setError(null);
  }

  async function deploy() {
    if (saving) return;
    setError(null);
    if (!name.trim()) {
      setStep(0);
      setError("Add an operator name before deploying the workspace.");
      return;
    }
    if (tracks.length === 0) {
      setStep(1);
      setError("Select at least one focus track to build the weekly matrix.");
      return;
    }
    if (selectedTotal !== 100) {
      setError("Adjust the track shares until the weekly matrix totals 100%.");
      return;
    }
    const state: WorkspaceState = {
      onboarded: true,
      focusAreas: tracks,
      sites,
      currency,
      weeklyTargetHours: weeklyHours,
      energyMatrix: matrix,
    };
    setSaving(true);
    try {
      await onDone(state, name.trim(), timezone);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="relative h-full overflow-y-auto bg-[#070B12] text-slate-100">
      <Ambient />
      <div className="relative z-10 mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:py-8">
        <header className="mb-5 flex flex-wrap items-end justify-between gap-3 border-b border-white/10 pb-4">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.28em] text-cyan-300">VANTAGE // LOCAL OPERATOR VAULT</p>
            <h1 className="font-display mt-1 text-2xl font-bold uppercase tracking-wider text-white sm:text-3xl">Workspace Setup</h1>
          </div>
          <p className="font-mono text-[10px] uppercase tracking-wider text-[#10B981]">ZERO PERSONAL SEED DATA</p>
        </header>

        <div className="grid gap-4 lg:grid-cols-[17rem_minmax(0,1fr)]">
          <aside className="space-y-4">
            <nav aria-label="Workspace setup steps" className="hud-panel p-3">
              {STEPS.map((label, index) => (
                <button key={label} type="button" aria-current={step === index ? "step" : undefined} onClick={() => setStep(index)}
                  className={`mb-1 flex w-full items-center gap-3 border px-3 py-2.5 text-left font-mono text-[10px] tracking-wider transition last:mb-0 ${step === index ? "border-cyan-300/50 bg-cyan-300/10 text-cyan-100" : "border-transparent text-slate-500 hover:text-slate-200"}`}>
                  <span className="text-[#10B981]">0{index + 1}</span>{label}
                </button>
              ))}
            </nav>
            <section aria-live="polite" className="hud-panel hud-cut-sm p-4">
              <p className="font-mono text-[9px] uppercase tracking-[0.22em] text-slate-500">LIVE CONFIGURATION</p>
              <h2 className="font-display mt-1 truncate text-lg font-bold text-white">{name.trim() || "UNASSIGNED OPERATOR"}</h2>
              <dl className="mt-3 space-y-2 font-mono text-[10px]">
                <SummaryRow label="CURRENCY" value={currency} />
                <SummaryRow label="WEEKLY TARGET" value={`${weeklyHours}h`} />
                <SummaryRow label="FOCUS TRACKS" value={`${tracks.length} selected`} />
                <SummaryRow label="INITIAL RIGS" value={String(sites.length)} />
                <SummaryRow label="MATRIX TOTAL" value={`${selectedTotal}%`} />
              </dl>
            </section>
          </aside>

          <section className="hud-panel hud-cut min-h-[34rem] p-4 sm:p-6" aria-labelledby="step-title">
            <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-cyan-300">STEP 0{step + 1} // {STEPS[step]}</p>
            <h2 id="step-title" className="font-display mt-1 text-xl font-bold uppercase tracking-wider text-white">
              {step === 0 ? "Identity & Locale" : step === 1 ? "Tracks & Rigs" : "Weekly Energy Matrix"}
            </h2>

            {step === 0 && <div className="mt-5 grid gap-5 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label htmlFor="setup-operator-name" className="font-mono text-[10px] uppercase tracking-wider text-slate-400">Operator name</label>
                <input id="setup-operator-name" maxLength={40} value={name} onChange={(event) => setName(event.target.value)}
                  className="mt-1.5 w-full border border-white/15 bg-black/35 px-3 py-2.5 font-display text-base text-white outline-none focus:border-cyan-300/70" placeholder="Calls sign for this workspace" />
              </div>
              <fieldset>
                <legend className="font-mono text-[10px] uppercase tracking-wider text-slate-400">Workspace currency</legend>
                <div className="mt-1.5 flex border border-white/10">
                  {CURRENCY.map((code) => <button key={code} type="button" aria-pressed={currency === code} onClick={() => setCurrency(code)}
                    className={`flex-1 py-2 font-mono text-xs ${currency === code ? "bg-cyan-300/10 text-cyan-100" : "text-slate-500 hover:text-white"}`}>{code}</button>)}
                </div>
                <p className="mt-1.5 text-[10px] text-slate-500">EUR is display-only for workspace budgets; payout records stay in your USD or INR ledger.</p>
              </fieldset>
              <div>
                <label htmlFor="setup-timezone" className="font-mono text-[10px] uppercase tracking-wider text-slate-400">Timezone</label>
                <select id="setup-timezone" value={timezone} onChange={(event) => setTimezone(event.target.value)}
                  className="mt-1.5 w-full border border-white/15 bg-[#0B111B] px-3 py-2.5 font-mono text-[11px] text-slate-100 outline-none focus:border-cyan-300/70">
                  {timeZoneOptions(initialTimezone).map((zone) => <option key={zone} value={zone}>{zone === "local" ? `Auto-detected (${initialTimezone || "local"})` : zone}</option>)}
                </select>
                {!isValidTimezone(timezone) && <p role="alert" className="mt-1 text-[10px] text-rose-300">Choose a valid timezone.</p>}
              </div>
              <fieldset className="sm:col-span-2">
                <legend className="font-mono text-[10px] uppercase tracking-wider text-slate-400">Weekly target hours</legend>
                <div className="mt-1.5 flex flex-wrap gap-2">
                  {HOURS.map((hours) => <button key={hours} type="button" aria-pressed={weeklyHours === hours} onClick={() => setWeeklyHours(hours)}
                    className={`border px-4 py-2 font-mono text-xs ${weeklyHours === hours ? "border-[#10B981]/60 bg-[#10B981]/10 text-[#10B981]" : "border-white/10 text-slate-400 hover:text-white"}`}>{hours}h</button>)}
                  <label className={`flex items-center gap-2 border px-3 py-1.5 ${!HOURS.includes(weeklyHours) ? "border-[#10B981]/60 bg-[#10B981]/10" : "border-white/10"}`}>
                    <span className="font-mono text-[10px] text-slate-400">CUSTOM</span>
                    <input aria-label="Custom weekly target hours" type="number" min={1} max={100} step={0.5} value={HOURS.includes(weeklyHours) ? "" : weeklyHours}
                      onChange={(event) => setWeeklyHours(Math.min(100, Math.max(1, Number(event.target.value) || 1)))} className="w-16 bg-transparent font-mono text-xs text-white outline-none" placeholder="h" />
                  </label>
                </div>
              </fieldset>
            </div>}

            {step === 1 && <div className="mt-5 space-y-5">
              <fieldset>
                <legend className="font-mono text-[10px] uppercase tracking-wider text-slate-400">Select focus tracks</legend>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  {selectedCategories.map((category) => <button key={category.id} type="button" aria-pressed={focus.has(category.id)} onClick={() => toggleTrack(category.id)}
                    className={`flex items-center justify-between border px-3 py-2.5 text-left font-display text-sm ${focus.has(category.id) ? "border-cyan-300/50 bg-cyan-300/5 text-cyan-100" : "border-white/10 text-slate-400 hover:text-white"}`}>
                    <span>{category.label}</span><span className="font-mono text-[10px] text-[#10B981]">{focus.has(category.id) ? "SELECTED" : "+ ADD"}</span>
                  </button>)}
                </div>
              </fieldset>
              <form onSubmit={addRig} className="border border-white/10 bg-black/25 p-3">
                <h3 className="font-mono text-[10px] uppercase tracking-wider text-slate-300">Quick-add a platform / rig</h3>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  <label className="font-mono text-[9px] text-slate-500">RIG NAME<input value={siteName} onChange={(event) => setSiteName(event.target.value)} maxLength={120}
                    className="mt-1 block w-full border border-white/10 bg-black/40 px-2 py-2 text-[11px] text-slate-100" placeholder="Platform or client" /></label>
                  <label className="font-mono text-[9px] text-slate-500">SITE ADDRESS<input value={siteUrl} onChange={(event) => setSiteUrl(event.target.value)} required
                    className="mt-1 block w-full border border-white/10 bg-black/40 px-2 py-2 text-[11px] text-slate-100" placeholder="example.com" /></label>
                  <label className="font-mono text-[9px] text-slate-500">CATEGORY<select value={siteCategory} onChange={(event) => setSiteCategory(event.target.value as SiteCategory)}
                    className="mt-1 block w-full border border-white/10 bg-[#0B111B] px-2 py-2 text-[11px] text-slate-100">{selectedCategories.map((category) => <option key={category.id} value={category.id}>{category.label}</option>)}</select></label>
                  <label className="font-mono text-[9px] text-slate-500">TARGET RATE / HOUR ({currency})<input type="number" min={0} max={1000000} step={0.01} value={targetRate}
                    onChange={(event) => setTargetRate(event.target.value)} className="mt-1 block w-full border border-white/10 bg-black/40 px-2 py-2 text-[11px] text-slate-100" /></label>
                </div>
                <button type="submit" className="mt-3 border border-cyan-300/30 px-3 py-2 font-mono text-[10px] text-cyan-100 hover:border-cyan-200/60">+ REGISTER RIG</button>
              </form>
              {sites.length > 0 && <ul className="space-y-2" aria-label="Registered workspace rigs">
                {sites.map((site) => <li key={site.id} className="flex items-center justify-between gap-3 border border-white/10 px-3 py-2">
                  <div className="min-w-0"><span className="block truncate font-display text-sm text-white">{site.name}</span><span className="font-mono text-[9px] uppercase text-slate-500">{site.category} · {site.url}</span></div>
                  <div className="flex shrink-0 items-center gap-3"><span className="font-mono text-[10px] text-[#10B981]">{formatMinorDecimal(site.targetRateMinor)} {currency}/h</span><button type="button" aria-label={`Remove ${site.name}`} onClick={() => setSites((current) => current.filter((item) => item.id !== site.id))} className="font-mono text-xs text-slate-500 hover:text-rose-300">REMOVE</button></div>
                </li>)}
              </ul>}
            </div>}

            {step === 2 && <div className="mt-5 space-y-5">
              {tracks.length === 0 ? <p role="status" className="border border-amber-300/20 bg-amber-300/5 p-3 font-mono text-[11px] text-amber-100">Return to Tracks &amp; Rigs and select at least one focus track.</p> : <>
                <div className="space-y-3">
                  {tracks.map((track) => {
                    const category = selectedCategories.find((item) => item.id === track);
                    const share = matrix[track] ?? 0;
                    return <div key={track} className="grid grid-cols-[minmax(0,1fr)_4rem] items-center gap-x-3 gap-y-2 border border-white/10 bg-black/20 px-3 py-3 sm:grid-cols-[10rem_minmax(0,1fr)_4.5rem]">
                      <label htmlFor={`matrix-${track}`} className="font-display text-sm text-slate-200">{category?.label ?? track}</label>
                      <input id={`matrix-${track}`} type="range" min={0} max={100} step={1} value={share} aria-label={`${category?.label ?? track} weekly energy share`}
                        onChange={(event) => setMatrix((current) => setTrackShare(current, tracks, track, Number(event.target.value)))} className="col-span-2 w-full accent-cyan-300 sm:col-span-1" />
                      <span className="num text-right font-mono text-xs text-cyan-100">{share}%</span>
                      <span className="col-span-2 font-mono text-[9px] text-slate-500 sm:col-span-3">≈ {((weeklyHours * share) / 100).toFixed(1)}h / week</span>
                    </div>;
                  })}
                </div>
                <div>
                  <div className="mb-1 flex justify-between font-mono text-[9px] uppercase tracking-wider text-slate-500"><span>Weekly energy allocation</span><span>{selectedTotal}% / 100%</span></div>
                  <div role="img" aria-label={`Weekly matrix allocation totals ${selectedTotal} percent`} className="flex h-4 overflow-hidden border border-white/10 bg-black/50">
                    {tracks.map((track, index) => <div key={track} title={`${track}: ${matrix[track] ?? 0}%`} style={{ width: `${matrix[track] ?? 0}%` }} className={index % 2 === 0 ? "bg-cyan-400" : "bg-[#10B981]"} />)}
                  </div>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  <SummaryRow label="WEEKLY CAPACITY" value={`${weeklyHours}h`} />
                  <SummaryRow label="REGISTERED RIGS" value={String(sites.length)} />
                </div>
              </>}
            </div>}

            {error && <p role="alert" className="mt-4 border border-rose-400/30 bg-rose-400/5 px-3 py-2 font-mono text-[11px] text-rose-200">{error}</p>}
            <footer className="mt-6 flex items-center justify-between border-t border-white/10 pt-4">
              <button type="button" disabled={step === 0 || saving} onClick={() => setStep((current) => current - 1)} className="btn disabled:opacity-40">BACK</button>
              {step < 2 ? <button type="button" disabled={saving || (step === 1 && tracks.length === 0)} onClick={() => { setError(null); setStep((current) => current + 1); }} className="btn btn-accent">NEXT STEP</button>
                : <button type="button" disabled={saving || tracks.length === 0} onClick={() => void deploy()} className="btn btn-accent min-w-48">{saving ? "SAVING LOCAL WORKSPACE…" : "DEPLOY WORKSPACE"}</button>}
            </footer>
          </section>
        </div>
      </div>
    </main>
  );
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  return <div className="flex items-center justify-between gap-2"><dt className="text-slate-500">{label}</dt><dd className="text-right text-slate-200">{value}</dd></div>;
}
