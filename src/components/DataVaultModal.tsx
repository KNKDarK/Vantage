import { useCallback, useEffect, useRef, useState } from "react";
import pkg from "../../package.json";
import { api, errorText } from "../lib/api";
import { isValidTimezone } from "../lib/format";
import { financialYearOptions } from "../lib/financialYear";
import type {
  AiPrompts,
  BackupEntry,
  GpuStatus,
  UpdateCheckResult,
  UserPreferences,
  ValidationReport,
} from "../lib/types";
import type { Currency } from "../lib/cockpit";

const APP_VERSION = pkg.version;

type Props = {
  open: boolean;
  onClose: () => void;
  preferences: UserPreferences;
  onSavePreferences: (patch: { currency?: Currency; timezone?: string }) => Promise<void>;
  onRestored: () => Promise<void>;
  notify: (message: string, tone: "ok" | "err") => void;
};

const TIMEZONE_PRESETS = [
  { value: "local", label: "System Local" },
  { value: "UTC", label: "UTC" },
  { value: "Asia/Kolkata", label: "Asia/Kolkata (IST)" },
  { value: "America/New_York", label: "America/New_York (ET)" },
  { value: "America/Los_Angeles", label: "America/Los_Angeles (PT)" },
  { value: "Europe/London", label: "Europe/London (UK)" },
];

const TIMEZONE_PRESET_VALUES = new Set(TIMEZONE_PRESETS.map((p) => p.value));
const FINANCIAL_YEAR_OPTIONS = financialYearOptions();

export default function DataVaultModal({
  open,
  onClose,
  preferences,
  onSavePreferences,
  onRestored,
  notify,
}: Props) {
  const [currency, setCurrency] = useState<Currency>(preferences.currency);
  const [timezone, setTimezone] = useState(preferences.timezone);
  const [backups, setBackups] = useState<BackupEntry[]>([]);
  const [financialYear, setFinancialYear] = useState("");
  const [customBackupPath, setCustomBackupPath] = useState("");
  const [confirmRestorePath, setConfirmRestorePath] = useState<string | null>(null);
  const [validation, setValidation] = useState<ValidationReport | null>(null);
  const [lastArtifact, setLastArtifact] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [gpu, setGpu] = useState<GpuStatus | null>(null);
  const [gpuError, setGpuError] = useState(false);
  const [encryptOpen, setEncryptOpen] = useState(false);
  const encryptPasswordRef = useRef<HTMLInputElement>(null);
  const [prompts, setPrompts] = useState<AiPrompts | null>(null);
  const [eveningPrompt, setEveningPrompt] = useState("");
  const [weeklyPrompt, setWeeklyPrompt] = useState("");
  const [updateResult, setUpdateResult] = useState<UpdateCheckResult | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);

  useEffect(() => {
    setCurrency(preferences.currency);
    setTimezone(preferences.timezone);
  }, [preferences.currency, preferences.timezone]);

  const refreshBackups = useCallback(async () => {
    try {
      setBackups(await api.listBackups());
    } catch {
      // Ignore outside desktop shell.
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setConfirmRestorePath(null);
    setEncryptOpen(false);
    void refreshBackups();
    let active = true;
    let inFlight = false;
    api
      .getAiPrompts()
      .then((loaded) => {
        if (!active) return;
        setPrompts(loaded);
        setEveningPrompt(loaded.eveningDigestPrompt);
        setWeeklyPrompt(loaded.weeklyDebriefPrompt);
      })
      .catch(() => {
        // Ignore outside desktop shell.
      });
    const loadGpu = () => {
      if (inFlight) return;
      inFlight = true;
      api
        .gpuStatus()
        .then((status) => {
          if (!active) return;
          setGpu(status);
          setGpuError(false);
        })
        .catch(() => {
          if (active) setGpuError(true);
        })
        .finally(() => {
          inFlight = false;
        });
    };
    setGpuError(false);
    loadGpu();
    const timer = window.setInterval(loadGpu, 2000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [open, refreshBackups]);

  if (!open) return null;

  async function chooseGpu(name: string) {
    setBusy("gpu");
    try {
      const status = await api.setGpuChoice(name);
      setGpu(status);
      notify(status.chosen ? `GPU saved: ${status.chosen}` : "GPU set to automatic.", "ok");
    } catch (err) {
      notify(errorText(err), "err");
    } finally {
      setBusy(null);
    }
  }

  async function savePrefs() {
    const tz = timezone.trim() || "local";
    if (!isValidTimezone(tz)) {
      notify(`Invalid IANA timezone: ${tz}`, "err");
      return;
    }
    setBusy("prefs");
    try {
      await onSavePreferences({ currency, timezone: tz });
      notify(`Preferences saved (${currency}, ${tz}).`, "ok");
    } catch (err) {
      notify(errorText(err), "err");
    } finally {
      setBusy(null);
    }
  }

  async function handleBackup() {
    setBusy("backup");
    try {
      const report = await api.createBackup();
      setLastArtifact(`Backup saved: ${report.path} (${Math.round(report.sizeBytes / 1024)} KB)`);
      notify("SQLite backup created and verified.", "ok");
      await refreshBackups();
    } catch (err) {
      notify(errorText(err), "err");
    } finally {
      setBusy(null);
    }
  }

  function closeEncryptedModal() {
    if (encryptPasswordRef.current) encryptPasswordRef.current.value = "";
    setEncryptOpen(false);
  }

  async function handleEncryptedBackup() {
    const input = encryptPasswordRef.current;
    const password = input?.value ?? "";
    // Clear the uncontrolled input immediately; the password never enters state
    // or localStorage.
    if (input) input.value = "";
    if (!password) {
      notify("Enter a backup password.", "err");
      return;
    }
    setBusy("encrypt");
    try {
      const report = await api.createEncryptedBackup(password);
      setEncryptOpen(false);
      setLastArtifact(
        `Encrypted backup saved: ${report.path} (${Math.round(report.sizeBytes / 1024)} KB)`
      );
      notify("Encrypted backup created (.db.enc). Keep the password safe; it cannot be recovered.", "ok");
      await refreshBackups();
    } catch (err) {
      notify(errorText(err), "err");
    } finally {
      setBusy(null);
    }
  }

  async function persistPrompts(evening: string, weekly: string, successMessage: string) {
    setBusy("prompts");
    try {
      const updated = await api.updateAiPrompts(evening, weekly);
      setPrompts(updated);
      setEveningPrompt(updated.eveningDigestPrompt);
      setWeeklyPrompt(updated.weeklyDebriefPrompt);
      notify(successMessage, "ok");
    } catch (err) {
      notify(errorText(err), "err");
    } finally {
      setBusy(null);
    }
  }

  async function handleValidate() {
    setBusy("validate");
    try {
      const report = await api.validateDatabase();
      setValidation(report);
      notify(report.message, report.valid ? "ok" : "err");
    } catch (err) {
      notify(errorText(err), "err");
    } finally {
      setBusy(null);
    }
  }

  async function handleExportJson() {
    setBusy("json");
    try {
      const report = await api.exportJson();
      setLastArtifact(`JSON export (${report.recordCount} records): ${report.path}`);
      notify(`Exported ${report.recordCount} records to JSON.`, "ok");
    } catch (err) {
      notify(errorText(err), "err");
    } finally {
      setBusy(null);
    }
  }

  async function handleExportCsv() {
    setBusy("csv");
    try {
      const report = await api.exportCsv(null, financialYear || null);
      setLastArtifact(
        `CSV export${financialYear ? ` (${financialYear})` : ""} (${report.totalRows} rows): ${report.directory}`
      );
      notify(
        `Exported ${report.totalRows} rows to ${report.files.length} CSV files${financialYear ? ` for ${financialYear}` : ""}.`,
        "ok"
      );
    } catch (err) {
      notify(errorText(err), "err");
    } finally {
      setBusy(null);
    }
  }

  async function handleCheckUpdates() {
    setCheckingUpdate(true);
    setUpdateResult(null);
    try {
      setUpdateResult(await api.checkForUpdates());
    } catch {
      setUpdateResult({
        status: "error",
        currentVersion: APP_VERSION,
        latestVersion: null,
        releaseUrl: null,
        releaseDate: null,
        releaseNotesUrl: null,
        message: "Could not check for updates right now. Try again later.",
      });
    } finally {
      setCheckingUpdate(false);
    }
  }

  async function handleRestore(path: string) {
    setBusy("restore");
    try {
      const report = await api.restoreBackup(path);
      setConfirmRestorePath(null);
      setLastArtifact(
        report.safetyBackup
          ? `Restored from ${report.restoredFrom} (safety backup: ${report.safetyBackup})`
          : `Restored from ${report.restoredFrom}`
      );
      notify("Database restored safely.", "ok");
      await onRestored();
      await refreshBackups();
    } catch (err) {
      notify(errorText(err), "err");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="hud-cut max-h-[90vh] w-full max-w-2xl overflow-y-auto border border-cyan-400/35 bg-cyber-panel p-5 text-slate-200 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between border-b border-white/10 pb-3">
          <div>
            <h2 className="font-display text-base font-bold uppercase tracking-wider text-white">
              DATA VAULT &amp; PREFERENCES
            </h2>
            <p className="font-mono text-[11px] text-slate-400">
              SQLite backup, integrity check, exports, currency &amp; timezone
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer border border-white/15 px-2.5 py-1 font-mono text-xs text-slate-300 hover:border-cyan-400/50 hover:text-white"
          >
            CLOSE
          </button>
        </div>

        <div className="space-y-5">
          {/* Local AI hardware */}
          <section className="border border-white/10 bg-black/50 p-3.5">
            <h3 className="mb-2.5 font-mono text-xs font-bold uppercase tracking-wider text-cyan-300">
              LOCAL AI HARDWARE
            </h3>
            {gpu ? (
              <>
                {gpu.cards.length > 1 && (
                  <label className="mb-2.5 block space-y-1 font-mono text-[11px]">
                    <span className="block text-slate-500">GPU CHOICE</span>
                    <select
                      value={gpu.chosen ?? ""}
                      disabled={busy === "gpu"}
                      onChange={(e) => void chooseGpu(e.target.value)}
                      className="w-full cursor-pointer border border-white/15 bg-cyber-elevated px-2.5 py-1.5 font-mono text-xs text-white outline-none focus:border-cyan-400 disabled:opacity-50"
                    >
                      <option value="">Automatic (most video memory)</option>
                      {gpu.cards.map((card) => (
                        <option key={card.name} value={card.name}>
                          {card.name} — {card.memoryMb} MB
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <div className="grid gap-2 font-mono text-[11px] sm:grid-cols-3">
                  <div>
                    <span className="block text-slate-500">GPU</span>
                    <span className="break-all text-slate-200">{gpu.name ?? "None detected"}</span>
                  </div>
                  <div>
                    <span className="block text-slate-500">VIDEO MEMORY</span>
                    <span className="num text-slate-200">
                      {gpu.memoryMb != null ? `${gpu.memoryMb} MB` : "—"}
                    </span>
                  </div>
                  <div>
                    <span className="block text-slate-500">GPU LAYERS</span>
                    <span className={`num ${gpu.layers ? "text-emerald-300" : "text-amber-300"}`}>
                      {gpu.layers ? gpu.layers : "0 (CPU)"}
                    </span>
                  </div>
                </div>
                <div className="mt-2 grid gap-2 border-t border-white/10 pt-2 font-mono text-[11px] sm:grid-cols-2">
                  <div>
                    <span className="block text-slate-500">IN USE (LIVE)</span>
                    <span className={`num ${gpu.usedMb != null ? "text-cyan-300" : "text-slate-400"}`}>
                      {gpu.usedMb != null ? `${gpu.usedMb} MB` : "—"}
                    </span>
                  </div>
                  <div>
                    <span className="block text-slate-500">ROOM LEFT</span>
                    <span className="num text-slate-200">
                      {gpu.usedMb != null && gpu.memoryMb != null
                        ? `${Math.max(0, gpu.memoryMb - gpu.usedMb)} MB`
                        : "—"}
                    </span>
                  </div>
                </div>
                <p className="mt-2 border border-white/10 bg-black/70 px-2.5 py-1.5 font-mono text-[11px] text-slate-300">
                  {gpu.note}
                </p>
                <div className="mt-2 grid gap-1 border-t border-white/10 pt-2 font-mono text-[10px] text-slate-400">
                  <div>
                    <span className="text-slate-500">LLAMA-SERVER: </span>
                    <span className="break-all text-slate-200">{gpu.serverPath ?? "not set"}</span>
                  </div>
                  <div>
                    <span className="text-slate-500">MODEL: </span>
                    <span className="break-all text-slate-200">{gpu.modelPath ?? "not set"}</span>
                  </div>
                </div>
              </>
            ) : (
              <p className="font-mono text-[11px] text-slate-400">
                {gpuError ? "Could not read the GPU." : "READING GPU…"}
              </p>
            )}
          </section>

          {/* Local AI prompts */}
          <section className="border border-white/10 bg-black/50 p-3.5">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-mono text-xs font-bold uppercase tracking-wider text-cyan-300">
                LOCAL AI PROMPTS
              </h3>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() =>
                  void persistPrompts(eveningPrompt, weeklyPrompt, "AI prompts saved.")
                }
                className="cursor-pointer bg-cyan-400 px-3 py-1.5 font-display text-xs font-bold uppercase tracking-wider text-black hover:bg-cyan-300 disabled:opacity-50"
              >
                {busy === "prompts" ? "SAVING…" : "SAVE PROMPTS"}
              </button>
            </div>
            <p className="mb-2.5 font-mono text-[11px] text-slate-400">
              Leave a prompt empty to use the built-in default. Custom prompts replace the system
              instructions sent to the local model.
            </p>
            <div className="space-y-3">
              <label className="block space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] text-slate-400">EVENING DIGEST PROMPT</span>
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() =>
                      void persistPrompts(
                        "",
                        weeklyPrompt,
                        "Evening digest prompt reset to default."
                      )
                    }
                    className="cursor-pointer border border-white/15 px-2 py-0.5 font-mono text-[10px] text-slate-300 hover:border-cyan-400/50 hover:text-white disabled:opacity-50"
                  >
                    RESET TO DEFAULT
                  </button>
                </div>
                <textarea
                  value={eveningPrompt}
                  disabled={busy !== null}
                  onChange={(e) => setEveningPrompt(e.target.value)}
                  placeholder={prompts?.defaultEveningDigestPrompt ?? "Built-in evening digest prompt"}
                  rows={4}
                  className="w-full resize-y border border-white/15 bg-black/70 px-2.5 py-1.5 font-mono text-[11px] text-slate-200 outline-none focus:border-cyan-400 disabled:opacity-50"
                />
              </label>
              <label className="block space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] text-slate-400">WEEKLY DEBRIEF PROMPT</span>
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() =>
                      void persistPrompts(
                        eveningPrompt,
                        "",
                        "Weekly debrief prompt reset to default."
                      )
                    }
                    className="cursor-pointer border border-white/15 px-2 py-0.5 font-mono text-[10px] text-slate-300 hover:border-cyan-400/50 hover:text-white disabled:opacity-50"
                  >
                    RESET TO DEFAULT
                  </button>
                </div>
                <textarea
                  value={weeklyPrompt}
                  disabled={busy !== null}
                  onChange={(e) => setWeeklyPrompt(e.target.value)}
                  placeholder={prompts?.defaultWeeklyDebriefPrompt ?? "Built-in weekly debrief prompt"}
                  rows={4}
                  className="w-full resize-y border border-white/15 bg-black/70 px-2.5 py-1.5 font-mono text-[11px] text-slate-200 outline-none focus:border-cyan-400 disabled:opacity-50"
                />
              </label>
            </div>
          </section>

          {/* Preferences */}
          <section className="border border-white/10 bg-black/50 p-3.5">
            <h3 className="mb-2.5 font-mono text-xs font-bold uppercase tracking-wider text-cyan-300">
              DISPLAY PREFERENCES
            </h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-xs">
                <span className="block font-mono text-[11px] text-slate-400">PRIMARY CURRENCY</span>
                <select
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value as Currency)}
                  className="w-full cursor-pointer border border-white/15 bg-cyber-elevated px-2.5 py-1.5 font-mono text-xs text-white outline-none focus:border-cyan-400"
                >
                  <option value="USD">USD ($)</option>
                  <option value="INR">INR (₹)</option>
                </select>
              </label>

              <label className="space-y-1 text-xs">
                <span className="block font-mono text-[11px] text-slate-400">TIMEZONE</span>
                <select
                  value={TIMEZONE_PRESET_VALUES.has(timezone) ? timezone : "__custom__"}
                  onChange={(e) => {
                    if (e.target.value !== "__custom__") setTimezone(e.target.value);
                  }}
                  className="w-full cursor-pointer border border-white/15 bg-cyber-elevated px-2.5 py-1.5 font-mono text-xs text-white outline-none focus:border-cyan-400"
                >
                  {TIMEZONE_PRESETS.map((p) => (
                    <option key={p.value} value={p.value}>
                      {p.label}
                    </option>
                  ))}
                  {!TIMEZONE_PRESET_VALUES.has(timezone) && <option value="__custom__">{timezone}</option>}
                </select>
              </label>
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <input
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                placeholder="local or IANA timezone (e.g. Asia/Kolkata)"
                className="min-w-[200px] flex-1 border border-white/15 bg-black/70 px-2.5 py-1.5 font-mono text-xs text-slate-200 outline-none focus:border-cyan-400"
              />
              <button
                type="button"
                disabled={busy !== null}
                onClick={savePrefs}
                className="cursor-pointer bg-cyan-400 px-3 py-1.5 font-display text-xs font-bold uppercase tracking-wider text-black hover:bg-cyan-300 disabled:opacity-50"
              >
                {busy === "prefs" ? "SAVING…" : "SAVE PREFS"}
              </button>
            </div>
          </section>

          {/* Backup & Export Actions */}
          <section className="border border-white/10 bg-black/50 p-3.5">
            <h3 className="mb-2.5 font-mono text-xs font-bold uppercase tracking-wider text-emerald-300">
              BACKUP, VALIDATION &amp; EXPORTS
            </h3>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy !== null}
                onClick={handleBackup}
                className="cursor-pointer border border-emerald-400/45 bg-emerald-400/15 px-3 py-1.5 font-mono text-xs font-bold text-emerald-200 hover:bg-emerald-400/25 disabled:opacity-50"
              >
                {busy === "backup" ? "BACKING UP…" : "CREATE BACKUP"}
              </button>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => setEncryptOpen(true)}
                className="cursor-pointer border border-teal-400/45 bg-teal-400/15 px-3 py-1.5 font-mono text-xs font-bold text-teal-200 hover:bg-teal-400/25 disabled:opacity-50"
              >
                CREATE ENCRYPTED BACKUP (.DB.ENC)
              </button>
              <button
                type="button"
                disabled={busy !== null}
                onClick={handleValidate}
                className="cursor-pointer border border-cyan-400/45 bg-cyan-400/15 px-3 py-1.5 font-mono text-xs font-bold text-cyan-200 hover:bg-cyan-400/25 disabled:opacity-50"
              >
                {busy === "validate" ? "CHECKING…" : "VALIDATE DB"}
              </button>
              <button
                type="button"
                disabled={busy !== null}
                onClick={handleExportJson}
                className="cursor-pointer border border-violet-400/45 bg-violet-400/15 px-3 py-1.5 font-mono text-xs font-bold text-violet-200 hover:bg-violet-400/25 disabled:opacity-50"
              >
                {busy === "json" ? "EXPORTING…" : "EXPORT JSON"}
              </button>
              <button
                type="button"
                disabled={busy !== null}
                onClick={handleExportCsv}
                className="cursor-pointer border border-amber-400/45 bg-amber-400/15 px-3 py-1.5 font-mono text-xs font-bold text-amber-200 hover:bg-amber-400/25 disabled:opacity-50"
              >
                {busy === "csv" ? "EXPORTING…" : "EXPORT CSV"}
              </button>
            </div>
            <label className="mt-2.5 flex flex-col gap-1 font-mono text-[10px] text-slate-400">
              FINANCIAL YEAR FOR CSV (APR 1 – MAR 31)
              <select
                value={financialYear}
                onChange={(e) => setFinancialYear(e.target.value)}
                className="w-full cursor-pointer border border-white/15 bg-cyber-elevated px-2.5 py-1.5 font-mono text-xs text-white outline-none focus:border-amber-400 sm:w-56"
              >
                <option value="">All periods</option>
                {FINANCIAL_YEAR_OPTIONS.map((fy) => (
                  <option key={fy} value={fy}>
                    {fy}
                  </option>
                ))}
              </select>
            </label>

            {lastArtifact && (
              <p className="mt-2.5 break-all border border-white/10 bg-black/70 px-2.5 py-1.5 font-mono text-[11px] text-slate-300">
                {lastArtifact}
              </p>
            )}

            {validation && (
              <div className="mt-2.5 border border-white/10 bg-black/70 p-2.5 font-mono text-[11px]">
                <div className={validation.valid ? "text-emerald-300" : "text-rose-300"}>
                  {validation.message} (integrity: {validation.integrity})
                </div>
                {validation.tableCounts.length > 0 && (
                  <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-slate-400">
                    {validation.tableCounts.map((t) => (
                      <span key={t.table}>
                        {t.table}: {t.count}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Restore */}
          <section className="border border-white/10 bg-black/50 p-3.5">
            <h3 className="mb-1.5 font-mono text-xs font-bold uppercase tracking-wider text-amber-300">
              SAFE RESTORE
            </h3>
            <p className="mb-2.5 font-mono text-[11px] text-slate-400">
              Validates the backup first and saves a pre-restore safety backup of your live database before swapping.
            </p>

            {backups.length > 0 && (
              <div className="mb-3 max-h-40 space-y-1.5 overflow-y-auto">
                {backups.map((b) => (
                  <div
                    key={b.path}
                    className="flex flex-wrap items-center justify-between gap-2 border border-white/10 bg-black/60 px-2.5 py-1.5 font-mono text-[11px]"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-slate-200">{b.name}</div>
                      <div className="text-[10px] text-slate-500">
                        {Math.max(1, Math.round(b.sizeBytes / 1024))} KB
                      </div>
                    </div>
                    {confirmRestorePath === b.path ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={busy !== null}
                          onClick={() => handleRestore(b.path)}
                          className="cursor-pointer bg-rose-500 px-2 py-1 text-[10px] font-bold text-white hover:bg-rose-400"
                        >
                          CONFIRM RESTORE
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmRestorePath(null)}
                          className="cursor-pointer border border-white/15 px-2 py-1 text-[10px] text-slate-300"
                        >
                          CANCEL
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={busy !== null}
                        onClick={() => setConfirmRestorePath(b.path)}
                        className="cursor-pointer border border-amber-400/40 px-2 py-1 text-[10px] text-amber-200 hover:bg-amber-400/15"
                      >
                        RESTORE
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              <input
                value={customBackupPath}
                onChange={(e) => setCustomBackupPath(e.target.value)}
                placeholder="Or paste full path to a .db backup file…"
                className="min-w-[200px] flex-1 border border-white/15 bg-black/70 px-2.5 py-1.5 font-mono text-xs text-slate-200 outline-none focus:border-amber-400"
              />
              <button
                type="button"
                disabled={busy !== null || !customBackupPath.trim()}
                onClick={() => setConfirmRestorePath(customBackupPath.trim())}
                className="cursor-pointer border border-amber-400/45 bg-amber-400/15 px-3 py-1.5 font-mono text-xs font-bold text-amber-200 hover:bg-amber-400/25 disabled:opacity-40"
              >
                RESTORE PATH
              </button>
            </div>
            {confirmRestorePath && !backups.some((b) => b.path === confirmRestorePath) && (
              <div className="mt-2 flex items-center justify-between gap-2 border border-rose-500/40 bg-rose-500/10 px-2.5 py-2 font-mono text-[11px]">
                <span className="truncate text-rose-200">Restore from {confirmRestorePath}?</span>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => handleRestore(confirmRestorePath)}
                    className="cursor-pointer bg-rose-500 px-2 py-1 text-[10px] font-bold text-white"
                  >
                    CONFIRM
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmRestorePath(null)}
                    className="cursor-pointer border border-white/15 px-2 py-1 text-[10px] text-slate-300"
                  >
                    CANCEL
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* About & manual update check */}
          <section className="border border-white/10 bg-black/50 p-3.5">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-mono text-xs font-bold uppercase tracking-wider text-sky-300">
                ABOUT VANTAGE
              </h3>
              <span className="border border-white/10 bg-black/70 px-2 py-0.5 font-mono text-[10px] font-bold text-slate-300">
                v{APP_VERSION}
              </span>
            </div>
            <p className="mb-2.5 font-mono text-[11px] text-slate-400">
              Offline-first. Vantage never checks for updates automatically and sends no telemetry.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={checkingUpdate}
                onClick={() => void handleCheckUpdates()}
                className="cursor-pointer border border-sky-400/45 bg-sky-400/15 px-3 py-1.5 font-mono text-xs font-bold text-sky-200 hover:bg-sky-400/25 disabled:cursor-default disabled:opacity-50"
              >
                {checkingUpdate ? "CHECKING…" : "CHECK FOR UPDATES"}
              </button>
              {updateResult?.status === "updateAvailable" && updateResult.releaseUrl ? (
                <button
                  type="button"
                  onClick={() =>
                    void api
                      .openExternalUrl(updateResult.releaseUrl ?? "")
                      .catch((err) => notify(errorText(err), "err"))
                  }
                  className="cursor-pointer border border-amber-400/45 bg-amber-400/15 px-3 py-1.5 font-mono text-xs font-bold text-amber-200 hover:bg-amber-400/25"
                >
                  OPEN RELEASE PAGE
                </button>
              ) : null}
            </div>
            <div className="mt-2.5 font-mono text-[11px]">
              {checkingUpdate ? (
                <p className="text-slate-400">Checking GitHub Releases…</p>
              ) : !updateResult ? (
                <p className="text-slate-500">
                  No automatic checks. Click to check GitHub Releases.
                </p>
              ) : updateResult.status === "upToDate" ? (
                <p className="border border-emerald-400/35 bg-emerald-500/10 px-2.5 py-1.5 text-emerald-300">
                  You are up to date on v{updateResult.currentVersion || APP_VERSION}.
                </p>
              ) : updateResult.status === "updateAvailable" ? (
                <div className="space-y-1 border border-amber-400/40 bg-amber-500/10 px-2.5 py-2 text-amber-200">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="border border-amber-400/50 bg-amber-400/20 px-1.5 py-0.5 text-[10px] font-bold uppercase">
                      NEW VERSION v{updateResult.latestVersion ?? "?"}
                    </span>
                    {updateResult.releaseDate ? (
                      <span className="text-[10px] text-amber-200/80">
                        Released {updateResult.releaseDate}
                      </span>
                    ) : null}
                  </div>
                  <p className="text-[10.5px] leading-relaxed text-amber-100/90">
                    Current v{updateResult.currentVersion || APP_VERSION}. Updates are manual: open
                    the release page to download the installer. Vantage never downloads or runs
                    binaries for you.
                  </p>
                </div>
              ) : (
                <p className="border border-white/10 bg-black/60 px-2.5 py-1.5 text-slate-400">
                  {updateResult.message ?? "Update check failed. Try again later."}
                </p>
              )}
            </div>
          </section>
        </div>
      </div>

      {encryptOpen && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          onClick={(e) => {
            e.stopPropagation();
            closeEncryptedModal();
          }}
        >
          <div
            className="hud-cut w-full max-w-md border border-teal-400/40 bg-cyber-panel p-5 text-slate-200 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="font-display text-sm font-bold uppercase tracking-wider text-white">
              CREATE ENCRYPTED BACKUP
            </h3>
            <p className="mt-2 font-mono text-[11px] text-slate-400">
              Writes a password-encrypted .db.enc in the backups folder. The password is used only
              for this backup and is never saved in config, logs or browser storage.
            </p>
            <input
              ref={encryptPasswordRef}
              type="password"
              autoFocus
              autoComplete="new-password"
              disabled={busy === "encrypt"}
              placeholder="Backup password"
              onKeyDown={(e) => {
                if (e.key === "Enter") void handleEncryptedBackup();
              }}
              className="mt-3 w-full border border-white/15 bg-black/70 px-2.5 py-1.5 font-mono text-xs text-slate-200 outline-none focus:border-teal-400 disabled:opacity-50"
            />
            <div className="mt-3 flex justify-end gap-2">
              <button
                type="button"
                disabled={busy === "encrypt"}
                onClick={closeEncryptedModal}
                className="cursor-pointer border border-white/15 px-2.5 py-1 font-mono text-xs text-slate-300 hover:border-white/40 hover:text-white disabled:opacity-50"
              >
                CANCEL
              </button>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void handleEncryptedBackup()}
                className="cursor-pointer bg-teal-400 px-3 py-1.5 font-display text-xs font-bold uppercase tracking-wider text-black hover:bg-teal-300 disabled:opacity-50"
              >
                {busy === "encrypt" ? "ENCRYPTING…" : "ENCRYPT & BACKUP"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
