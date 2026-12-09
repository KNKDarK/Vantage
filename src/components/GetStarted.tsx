import { errorText } from "../lib/api";
import { useMemo, useState } from "react";

import {
  CATALOG,
  CATEGORIES,
  initials,
  normalizeUrl,
  siteIdFromUrl,
  siteNameFromUrl,
  toWorkspaceSite,
  type CatalogSite,
} from "../lib/sites";
import type { WorkspaceSite } from "../lib/types";
import type { SiteCategory, SiteRole, WorkspaceState } from "../lib/types";
import Ambient from "./Ambient";

type Props = {
  initial: WorkspaceState;
  defaultCurrency: "USD" | "INR";
  onDone: (state: WorkspaceState, preferences: { currency: "USD" | "INR"; timezone: string }) => Promise<void>;
};

const STEPS = ["Focus", "Websites", "Distractions", "Preferences"] as const;
const FOCUSABLE = CATEGORIES.filter((c) => c.id !== "general");

function localTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "local";
  } catch {
    return "local";
  }
}

export default function GetStarted({ initial, defaultCurrency, onDone }: Props) {
  const [step, setStep] = useState(0);
  const [focus, setFocus] = useState<Set<string>>(
    () => new Set(initial.focusAreas.length ? initial.focusAreas : ["ai-training", "freelancing"])
  );
  const [picked, setPicked] = useState<Map<string, WorkspaceSite>>(
    () => new Map((initial.sites ?? []).map((site) => [site.id, site]))
  );
  const [query, setQuery] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [customUrl, setCustomUrl] = useState("");
  const [customCat, setCustomCat] = useState<SiteCategory>("dev");
  const [customRole, setCustomRole] = useState<SiteRole>("work");
  const [customBoard, setCustomBoard] = useState(false);
  const [customError, setCustomError] = useState<string | null>(null);
  const [currency, setCurrency] = useState<"USD" | "INR">(defaultCurrency);
  const [timezone, setTimezone] = useState(localTimezone);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const visibleCategories = useMemo(
    () => CATEGORIES.filter((c) => c.id !== "general" && (showAll || focus.has(c.id))),
    [focus, showAll]
  );

  const q = query.trim().toLowerCase();
  const matches = (c: CatalogSite) =>
    !q || c.name.toLowerCase().includes(q) || c.url.toLowerCase().includes(q);

  const customSites = [...picked.values()].filter((site) => site.custom);
  const counts = useMemo(() => {
    const all = [...picked.values()];
    return {
      total: all.length,
      board: all.filter((site) => site.board && site.role !== "distraction").length,
      blocked: all.filter((site) => site.role === "distraction").length,
    };
  }, [picked]);

  function toggleFocus(id: string) {
    setFocus((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSite(c: CatalogSite) {
    setPicked((current) => {
      const next = new Map(current);
      if (next.has(c.id)) next.delete(c.id);
      else next.set(c.id, toWorkspaceSite(c));
      return next;
    });
  }

  function selectCategory(cat: SiteCategory, on: boolean) {
    setPicked((current) => {
      const next = new Map(current);
      for (const c of CATALOG.filter((x) => x.category === cat)) {
        if (on) next.set(c.id, next.get(c.id) ?? toWorkspaceSite(c));
        else next.delete(c.id);
      }
      return next;
    });
  }

  function setGeneral(c: CatalogSite, mode: "skip" | "track" | "block") {
    setPicked((current) => {
      const next = new Map(current);
      if (mode === "skip") next.delete(c.id);
      else
        next.set(
          c.id,
          toWorkspaceSite(c, mode === "block" ? "distraction" : c.role === "distraction" ? "learn" : c.role)
        );
      return next;
    });
  }

  function addCustom() {
    const url = normalizeUrl(customUrl);
    if (!url) {
      setCustomError("Enter a valid website, e.g. example.com");
      return;
    }
    const id = siteIdFromUrl(url);
    if (!id || picked.has(id) || CATALOG.some((c) => c.id === id)) {
      setCustomError(picked.has(id) ? "Already added." : "That site is in the list above ΓÇö select it there.");
      return;
    }
    setPicked((current) =>
      new Map(current).set(id, {
        id,
        name: siteNameFromUrl(url),
        url,
        category: customCat,
        role: customRole,
        board: customBoard && customRole !== "distraction",
        custom: true,
        targetRate: 0,
      })
    );
    setCustomUrl("");
    setCustomError(null);
  }

  function removeCustom(id: string) {
    setPicked((current) => {
      const next = new Map(current);
      next.delete(id);
      return next;
    });
  }

  async function finish() {
    setSaving(true);
    setError(null);
    try {
      const state: WorkspaceState = {
        onboarded: true,
        focusAreas: [...focus] as SiteCategory[],
        sites: [...picked.values()],
        currency: "USD",
        weeklyTargetHours: 22,
        energyMatrix: {},
      };
      await onDone(state, { currency, timezone });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setSaving(false);
    }
  }

  const canNext = step !== 0 || focus.size > 0;

  return (
    <div className="relative h-full overflow-y-auto">
      <Ambient />
      <div className="relative z-20 mx-auto flex min-h-full max-w-4xl flex-col px-4 py-8 sm:px-6">
        <div className="animate-rise">
          <p className="font-mono text-[11px] uppercase tracking-[0.25em] text-cyan-300">Vantage ┬╖ first run</p>
          <h1 className="font-display mt-1 text-2xl font-bold uppercase tracking-wider text-slate-50">
            LetΓÇÖs get started
          </h1>
          <p className="mt-1 text-[12.5px] text-slate-400">
            Pick the websites you work on. Vantage builds your board, focus blocker and timeline from them.
            Everything stays on this machine.
          </p>
        </div>

        <ol className="mt-5 grid grid-cols-4 gap-2">
          {STEPS.map((label, idx) => (
            <li key={label}>
              <button
                type="button"
                disabled={idx > step}
                onClick={() => setStep(idx)}
                className="w-full text-left disabled:cursor-default"
              >
                <div
                  className={`h-1 ${idx <= step ? "bg-cyan-300 shadow-[0_0_10px_rgb(0_240_255/0.6)]" : "bg-white/10"}`}
                />
                <span
                  className={`mt-1.5 block font-mono text-[10.5px] uppercase tracking-wider ${
                    idx === step ? "text-cyan-200" : idx < step ? "text-slate-300" : "text-slate-600"
                  }`}
                >
                  {idx + 1}. {label}
                </span>
              </button>
            </li>
          ))}
        </ol>

        <div className="hud-panel hud-cut animate-rise mt-4 flex-1 p-5">
          {step === 0 && (
            <section>
              <h2 className="font-display text-sm font-bold uppercase tracking-wider text-slate-100">
                What do you want to track?
              </h2>
              <p className="mt-1 text-[12px] text-slate-400">Choose one or more. You can change this later.</p>
              <div className="mt-4 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {FOCUSABLE.map((cat) => {
                  const on = focus.has(cat.id);
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      aria-pressed={on}
                      onClick={() => toggleFocus(cat.id)}
                      className={`border p-3 text-left transition ${
                        on
                          ? "border-cyan-300/70 bg-cyan-300/10 shadow-[0_0_18px_-6px_rgb(0_240_255/0.7)]"
                          : "border-white/10 bg-black/30 hover:border-white/25"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-slate-100">{cat.label}</span>
                        <span className={`font-mono text-[11px] ${on ? "text-cyan-300" : "text-slate-600"}`}>
                          {on ? "Γ£ô" : "+"}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11.5px] text-slate-400">{cat.hint}</p>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {step === 1 && (
            <section>
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h2 className="font-display text-sm font-bold uppercase tracking-wider text-slate-100">
                    Select your websites
                  </h2>
                  <p className="mt-1 text-[12px] text-slate-400">
                    <span className="text-amber-300">Γÿà</span> = widely used.{" "}
                    <span className="text-cyan-300">Board</span> sites get a card on the Platform Board.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search sitesΓÇª"
                    className="w-44 border border-white/10 bg-black/40 px-2.5 py-1.5 text-[12px] text-slate-100 outline-none focus:border-cyan-300/60"
                  />
                  <label className="flex items-center gap-1.5 font-mono text-[11px] text-slate-400">
                    <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />
                    all categories
                  </label>
                </div>
              </div>

              <div className="mt-4 space-y-5">
                {visibleCategories.map((cat) => {
                  const sites = CATALOG.filter((c) => c.category === cat.id && matches(c));
                  if (!sites.length) return null;
                  const allOn = sites.every((c) => picked.has(c.id));
                  return (
                    <div key={cat.id}>
                      <div className="mb-2 flex items-center justify-between">
                        <h3 className="font-mono text-[11px] uppercase tracking-wider text-slate-300">{cat.label}</h3>
                        <button
                          type="button"
                          className="font-mono text-[10.5px] uppercase text-cyan-300 hover:text-cyan-100"
                          onClick={() => selectCategory(cat.id, !allOn)}
                        >
                          {allOn ? "Clear" : "Select all"}
                        </button>
                      </div>
                      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                        {sites.map((c) => (
                          <SiteTile key={c.id} site={c} on={picked.has(c.id)} onClick={() => toggleSite(c)} />
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="mt-6 border-t border-white/10 pt-4">
                <h3 className="font-mono text-[11px] uppercase tracking-wider text-slate-300">Other website</h3>
                <div className="mt-2 flex flex-wrap gap-2">
                  <input
                    value={customUrl}
                    onChange={(e) => setCustomUrl(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && addCustom()}
                    placeholder="example.com"
                    className="min-w-48 flex-1 border border-white/10 bg-black/40 px-2.5 py-1.5 text-[12px] text-slate-100 outline-none focus:border-cyan-300/60"
                  />
                  <select
                    value={customCat}
                    onChange={(e) => setCustomCat(e.target.value as SiteCategory)}
                    className="border border-white/10 bg-black/40 px-2 py-1.5 text-[12px] text-slate-200"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                  <select
                    value={customRole}
                    onChange={(e) => setCustomRole(e.target.value as SiteRole)}
                    className="border border-white/10 bg-black/40 px-2 py-1.5 text-[12px] text-slate-200"
                  >
                    <option value="work">Work</option>
                    <option value="learn">Learning</option>
                    <option value="distraction">Distraction</option>
                  </select>
                  <label className="flex items-center gap-1.5 font-mono text-[11px] text-slate-400">
                    <input
                      type="checkbox"
                      checked={customBoard}
                      disabled={customRole === "distraction"}
                      onChange={(e) => setCustomBoard(e.target.checked)}
                    />
                    board
                  </label>
                  <button type="button" className="btn btn-accent" onClick={addCustom}>
                    Add
                  </button>
                </div>
                {customError && <p className="mt-1.5 text-[11.5px] text-rose-300">{customError}</p>}
                {customSites.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {customSites.map((site) => (
                      <span
                        key={site.id}
                        className="flex items-center gap-1.5 border border-cyan-300/30 bg-cyan-300/5 px-2 py-1 font-mono text-[11px] text-slate-200"
                      >
                        {site.name}
                        <span className="text-slate-500">┬╖ {site.role}</span>
                        <button
                          type="button"
                          aria-label={`Remove ${site.name}`}
                          className="text-slate-500 hover:text-rose-300"
                          onClick={() => removeCustom(site.id)}
                        >
                          ├ù
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </section>
          )}

          {step === 2 && (
            <section>
              <h2 className="font-display text-sm font-bold uppercase tracking-wider text-slate-100">
                Most-visited sites on the internet
              </h2>
              <p className="mt-1 text-[12px] text-slate-400">
                Track the ones you use for work. Mark the ones that pull you away as <b>Block</b> ΓÇö focus mode
                uses this list.
              </p>
              <div className="mt-4 divide-y divide-white/5 border border-white/10">
                {CATALOG.filter((c) => c.category === "general").map((c) => {
                  const current = picked.get(c.id);
                  const mode = !current ? "skip" : current.role === "distraction" ? "block" : "track";
                  return (
                    <div key={c.id} className="flex items-center justify-between gap-3 px-3 py-2">
                      <div className="flex items-center gap-2.5">
                        <Badge name={c.name} />
                        <div>
                          <div className="text-[12.5px] text-slate-100">{c.name}</div>
                          <div className="font-mono text-[10.5px] text-slate-500">{c.url.replace(/^https?:\/\//, "")}</div>
                        </div>
                      </div>
                      <div className="flex border border-white/10" role="radiogroup" aria-label={c.name}>
                        {(["skip", "track", "block"] as const).map((m) => (
                          <button
                            key={m}
                            type="button"
                            role="radio"
                            aria-checked={mode === m}
                            onClick={() => setGeneral(c, m)}
                            className={`px-2.5 py-1 font-mono text-[10.5px] uppercase ${
                              mode === m
                                ? m === "block"
                                  ? "bg-rose-500/20 text-rose-200"
                                  : m === "track"
                                    ? "bg-cyan-300/15 text-cyan-200"
                                    : "bg-white/10 text-slate-200"
                                : "text-slate-500 hover:text-slate-300"
                            }`}
                          >
                            {m}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {step === 3 && (
            <section>
              <h2 className="font-display text-sm font-bold uppercase tracking-wider text-slate-100">
                Final touches
              </h2>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="font-mono text-[11px] uppercase tracking-wider text-slate-400">Currency</label>
                  <div className="mt-1.5 flex border border-white/10">
                    {(["USD", "INR"] as const).map((c) => (
                      <button
                        key={c}
                        type="button"
                        aria-pressed={currency === c}
                        onClick={() => setCurrency(c)}
                        className={`flex-1 py-1.5 font-mono text-[12px] ${
                          currency === c ? "bg-cyan-300/15 text-cyan-200" : "text-slate-500 hover:text-slate-300"
                        }`}
                      >
                        {c}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label htmlFor="gs-tz" className="font-mono text-[11px] uppercase tracking-wider text-slate-400">
                    Timezone
                  </label>
                  <input
                    id="gs-tz"
                    value={timezone}
                    onChange={(e) => setTimezone(e.target.value)}
                    className="mt-1.5 w-full border border-white/10 bg-black/40 px-2.5 py-1.5 font-mono text-[12px] text-slate-100 outline-none focus:border-cyan-300/60"
                  />
                </div>
              </div>

              <div className="mt-5 grid grid-cols-3 gap-2 text-center">
                <Stat label="Sites" value={counts.total} />
                <Stat label="Board cards" value={counts.board} />
                <Stat label="Blocked" value={counts.blocked} tone="rose" />
              </div>
              {error && (
                <pre className="mt-4 whitespace-pre-wrap border border-rose-400/30 bg-black/50 p-2.5 font-mono text-[11px] text-rose-300">
                  {error}
                </pre>
              )}
            </section>
          )}
        </div>

        <div className="mt-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            {step > 0 && (
              <button type="button" className="btn" onClick={() => setStep(step - 1)}>
                Back
              </button>
            )}
          </div>
          <div className="flex items-center gap-3">
            <span className="font-mono text-[11px] text-slate-500">{counts.total} selected</span>
            {step < STEPS.length - 1 ? (
              <button type="button" className="btn btn-accent" disabled={!canNext} onClick={() => setStep(step + 1)}>
                Next
              </button>
            ) : (
              <button type="button" className="btn btn-accent" disabled={saving} onClick={() => void finish()}>
                {saving ? "SavingΓÇª" : "Build my workspace"}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function Badge({ name }: { name: string }) {
  return (
    <span className="grid h-8 w-8 shrink-0 place-items-center border border-white/10 bg-black/50 font-display text-[11px] font-bold text-cyan-200">
      {initials(name)}
    </span>
  );
}

function SiteTile({ site, on, onClick }: { site: CatalogSite; on: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`flex items-center gap-2.5 border p-2 text-left transition ${
        on ? "border-cyan-300/70 bg-cyan-300/10" : "border-white/10 bg-black/30 hover:border-white/25"
      }`}
    >
      <Badge name={site.name} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="truncate text-[12.5px] text-slate-100">{site.name}</span>
          {site.popular && <span className="text-[10px] text-amber-300">Γÿà</span>}
        </div>
        <div className="flex gap-1.5 font-mono text-[10px] uppercase">
          <span className="text-slate-500">{site.role}</span>
          {site.board && <span className="text-cyan-300/80">board</span>}
        </div>
      </div>
      <span className={`font-mono text-[12px] ${on ? "text-cyan-300" : "text-slate-600"}`}>{on ? "Γ£ô" : "+"}</span>
    </button>
  );
}

function Stat({ label, value, tone = "cyan" }: { label: string; value: number; tone?: "cyan" | "rose" }) {
  return (
    <div className="border border-white/10 bg-black/30 py-3">
      <div className={`num font-display text-xl font-bold ${tone === "rose" ? "text-rose-300" : "text-cyan-200"}`}>
        {value}
      </div>
      <div className="font-mono text-[10px] uppercase tracking-wider text-slate-500">{label}</div>
    </div>
  );
}
