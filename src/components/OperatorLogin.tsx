import { useEffect, useState } from "react";
import { api, errorText } from "../lib/api";
import { createPinVerifier, verifyPin } from "../lib/localVault";
import type { BackupEntry, OperatorGate } from "../lib/types";

type Props = {
  profile: OperatorGate | null;
  loadError: string | null;
  onRetry: () => void;
  onContinue: (profile: OperatorGate, intent: "unlock" | "setup", currentPin: string | null) => Promise<void>;
  onRestore: (path: string) => Promise<void>;
};

export default function OperatorLogin({ profile, loadError, onRetry, onContinue, onRestore }: Props) {
  const hasSavedName = Boolean(profile?.displayName.trim());
  const pinConfigured = Boolean(profile?.pinSalt && profile?.pinVerifier);
  const [callsign, setCallsign] = useState(profile?.displayName ?? "");
  const [pinMode, setPinMode] = useState<"quick" | "pin">(pinConfigured ? "pin" : "quick");
  const [pin, setPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [backups, setBackups] = useState<BackupEntry[] | null>(null);
  const [selectedBackup, setSelectedBackup] = useState<BackupEntry | null>(null);

  useEffect(() => {
    setCallsign(profile?.displayName ?? "");
    setPinMode(profile?.pinSalt && profile.pinVerifier ? "pin" : "quick");
    setPin("");
    setConfirmPin("");
  }, [profile]);

  async function continueTo(intent: "unlock" | "setup") {
    if (!profile || busy) return;
    setError(null);
    const cleanName = callsign.trim();
    if (!cleanName || cleanName.length > 40) {
      setError("Enter an operator callsign up to 40 characters.");
      return;
    }
    if (hasSavedName && cleanName.toLocaleLowerCase() !== profile.displayName.toLocaleLowerCase()) {
      setError("That callsign doesn’t match this local workspace.");
      return;
    }

    setBusy(true);
    try {
      let credentials: Pick<OperatorGate, "pinSalt" | "pinVerifier"> = { pinSalt: null, pinVerifier: null };
      let currentPin: string | null = null;
      if (pinConfigured) {
        if (!(await verifyPin(pin, profile.pinSalt!, profile.pinVerifier!))) {
          setError("The local PIN is incorrect.");
          return;
        }
        credentials = { pinSalt: profile.pinSalt, pinVerifier: profile.pinVerifier };
        currentPin = pin;
      } else if (pinMode === "pin") {
        if (pin !== confirmPin) {
          setError("The PIN entries don’t match.");
          return;
        }
        const created = await createPinVerifier(pin);
        credentials = { pinSalt: created.salt, pinVerifier: created.verifier };
      }

      await onContinue({ displayName: cleanName, ...credentials }, intent, currentPin);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function showBackups() {
    setBusy(true);
    setError(null);
    try {
      setBackups(await api.listBackups());
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function restoreSelectedBackup() {
    if (!selectedBackup || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onRestore(selectedBackup.path);
      setSelectedBackup(null);
      setBackups(null);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="relative grid min-h-full place-items-center overflow-y-auto bg-[#070B12] px-4 py-8 text-slate-100">
      <div className="pointer-events-none absolute inset-0 opacity-25 [background-image:linear-gradient(rgb(0_240_255/0.06)_1px,transparent_1px),linear-gradient(90deg,rgb(0_240_255/0.06)_1px,transparent_1px)] [background-size:36px_36px]" />
      <section className="hud-panel hud-cut reticle-box relative z-10 w-full max-w-xl p-6 sm:p-8">
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-white/10 pb-5">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.28em] text-cyan-300">LOCAL OPERATOR ACCESS</p>
            <h1 className="font-display mt-2 text-3xl font-bold tracking-widest text-white">VANTAGE <span className="text-cyan-300">//</span></h1>
            <p className="font-display text-sm font-semibold tracking-[0.22em] text-slate-300">OVERDRIVE</p>
          </div>
          <span className="border border-[#10B981]/40 bg-[#10B981]/10 px-2.5 py-1.5 font-mono text-[10px] tracking-wider text-[#10B981]">
            LOCAL VAULT // ZERO TELEMETRY
          </span>
        </header>

        <form className="mt-6 space-y-4" onSubmit={(event) => { event.preventDefault(); void continueTo("unlock"); }}>
          <div>
            <label htmlFor="operator-callsign" className="font-mono text-[11px] uppercase tracking-wider text-slate-400">Operator callsign</label>
            <input
              id="operator-callsign"
              autoComplete="nickname"
              autoFocus
              maxLength={40}
              required
              value={callsign}
              disabled={hasSavedName}
              onChange={(event) => setCallsign(event.target.value)}
              className="mt-1.5 w-full border border-white/15 bg-black/40 px-3 py-2.5 font-display text-base tracking-wide text-white outline-none focus:border-cyan-300/70 disabled:text-slate-400"
              placeholder="Enter your callsign"
            />
          </div>

          {!pinConfigured && (
            <fieldset>
              <legend className="font-mono text-[11px] uppercase tracking-wider text-slate-400">Local unlock mode</legend>
              <div className="mt-1.5 grid grid-cols-2 border border-white/10">
                {(["quick", "pin"] as const).map((mode) => (
                  <button key={mode} type="button" aria-pressed={pinMode === mode} onClick={() => { setPinMode(mode); setPin(""); setConfirmPin(""); }}
                    className={`px-3 py-2 font-mono text-[11px] uppercase tracking-wider transition ${pinMode === mode ? "bg-cyan-300/10 text-cyan-200" : "text-slate-500 hover:text-slate-200"}`}>
                    {mode === "quick" ? "No PIN / Quick Boot" : "Local PIN Lock"}
                  </button>
                ))}
              </div>
            </fieldset>
          )}

          {(pinConfigured || pinMode === "pin") && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className={!pinConfigured ? "sm:col-span-1" : "sm:col-span-2"}>
                <label htmlFor="operator-pin" className="font-mono text-[11px] uppercase tracking-wider text-slate-400">Local PIN / passcode</label>
                <input id="operator-pin" type="password" autoComplete={pinConfigured ? "current-password" : "new-password"} minLength={4} maxLength={64} required
                  value={pin} onChange={(event) => setPin(event.target.value)}
                  className="mt-1.5 w-full border border-white/15 bg-black/40 px-3 py-2.5 font-mono tracking-[0.25em] text-white outline-none focus:border-cyan-300/70" placeholder="••••••" />
              </div>
              {!pinConfigured && (
                <div>
                  <label htmlFor="operator-pin-confirm" className="font-mono text-[11px] uppercase tracking-wider text-slate-400">Confirm PIN</label>
                  <input id="operator-pin-confirm" type="password" autoComplete="new-password" minLength={4} maxLength={64} required
                    value={confirmPin} onChange={(event) => setConfirmPin(event.target.value)}
                    className="mt-1.5 w-full border border-white/15 bg-black/40 px-3 py-2.5 font-mono tracking-[0.25em] text-white outline-none focus:border-cyan-300/70" placeholder="Repeat passcode" />
                </div>
              )}
            </div>
          )}

          {(pinConfigured || pinMode === "pin") && <p className="font-mono text-[10px] text-slate-500">This local PIN is a UI lock. It does not encrypt vantage.db.</p>}
          {error && <p role="alert" className="border border-rose-400/30 bg-rose-400/5 px-3 py-2 font-mono text-[11px] text-rose-200">{error}</p>}
          {loadError && <p role="alert" className="border border-rose-400/30 bg-rose-400/5 px-3 py-2 font-mono text-[11px] text-rose-200">{loadError} <button type="button" className="ml-2 underline" onClick={onRetry}>Retry</button></p>}

          <button type="submit" disabled={!profile || busy} className="btn btn-accent w-full py-3 font-display text-sm font-bold tracking-[0.16em] disabled:cursor-wait disabled:opacity-50">
            {busy ? "CHECKING LOCAL VAULT…" : "UNLOCK WORKSPACE"}
          </button>
          <button type="button" disabled={!profile || busy} onClick={() => void continueTo("setup")}
            className="w-full border border-white/10 bg-black/20 px-3 py-2.5 font-mono text-[11px] tracking-wider text-slate-300 transition hover:border-cyan-300/40 hover:text-cyan-100 disabled:opacity-50">
            START NEW WORKSPACE SETUP
          </button>
          <button type="button" disabled={busy} onClick={() => void showBackups()}
            className="w-full px-3 py-2 font-mono text-[10px] tracking-wider text-slate-500 transition hover:text-slate-200 disabled:opacity-50">
            RESTORE .DB BACKUP
          </button>
        </form>

        {loadError && !profile && <button type="button" onClick={onRetry} className="mt-2 w-full font-mono text-[10px] text-cyan-300 underline">RETRY LOCAL VAULT</button>}
        <p className="mt-5 text-center font-mono text-[9px] uppercase tracking-[0.16em] text-slate-600">No cloud account · Your workspace stays on this device</p>

        {backups && (
          <div role="dialog" aria-modal="true" aria-labelledby="backup-title" className="fixed inset-0 z-30 grid place-items-center bg-black/80 p-4">
            <div className="hud-panel hud-cut w-full max-w-lg border border-cyan-300/25 p-5">
              <div className="flex items-center justify-between gap-3">
                <h2 id="backup-title" className="font-display text-base font-bold tracking-wider text-white">LOCAL DATABASE BACKUPS</h2>
                <button type="button" className="font-mono text-xs text-slate-400" onClick={() => { setBackups(null); setSelectedBackup(null); }}>CLOSE</button>
              </div>
              <p className="mt-1 text-[11px] text-slate-400">Restoring replaces this workspace and creates a safety backup first.</p>
              <div className="mt-4 max-h-56 space-y-2 overflow-y-auto">
                {backups.length === 0 ? <p className="border border-white/10 p-3 font-mono text-[11px] text-slate-500">No local backups found.</p> : backups.map((backup) => (
                  <button key={backup.path} type="button" onClick={() => setSelectedBackup(backup)} aria-pressed={selectedBackup?.path === backup.path}
                    className={`w-full border p-3 text-left ${selectedBackup?.path === backup.path ? "border-cyan-300/50 bg-cyan-300/5" : "border-white/10 hover:border-white/25"}`}>
                    <span className="block truncate font-mono text-[11px] text-slate-200">{backup.name}</span>
                    <span className="mt-1 block font-mono text-[9px] text-slate-500">{Math.ceil(backup.sizeBytes / 1024)} KB · {new Date(backup.modifiedEpochSecs * 1000).toLocaleString()}</span>
                  </button>
                ))}
              </div>
              {selectedBackup && <div className="mt-4 flex justify-end gap-2">
                <button type="button" className="btn" onClick={() => setSelectedBackup(null)}>CANCEL</button>
                <button type="button" className="btn btn-accent" disabled={busy} onClick={() => void restoreSelectedBackup()}>{busy ? "RESTORING…" : "RESTORE SELECTED BACKUP"}</button>
              </div>}
            </div>
          </div>
        )}
      </section>
    </main>
  );
}
