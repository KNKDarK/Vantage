import { useEffect, useMemo, useState } from "react";
import { api, errorText } from "../lib/api";
import type { PayoutRow } from "../lib/types";
import {
  receiptFigures,
  receiptFileName,
  receiptId,
  renderReceiptHtml,
} from "../lib/receipt";

type Props = {
  payout: PayoutRow;
  onClose: () => void;
  notify: (message: string, tone: "ok" | "err") => void;
  privacyMode: boolean;
};

const SENDER_STORAGE_KEY = "vantage.receipt.sender";

type StoredSender = { name: string; contact: string };

function readStoredSender(): StoredSender | null {
  try {
    const raw = localStorage.getItem(SENDER_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return null;
    const record = parsed as Record<string, unknown>;
    const name = typeof record.name === "string" ? record.name : "";
    const contact = typeof record.contact === "string" ? record.contact : "";
    return name || contact ? { name, contact } : null;
  } catch {
    return null;
  }
}

function printReceipt(html: string, notify: (message: string, tone: "ok" | "err") => void) {
  const frame = document.createElement("iframe");
  frame.setAttribute("title", "Receipt print frame");
  frame.setAttribute("aria-hidden", "true");
  frame.style.position = "fixed";
  frame.style.left = "-10000px";
  frame.style.top = "0";
  frame.style.width = "794px";
  frame.style.height = "1123px";
  frame.style.border = "0";
  frame.srcdoc = html;

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    window.setTimeout(() => frame.remove(), 1000);
  };

  frame.onload = () => {
    const win = frame.contentWindow;
    if (!win) {
      cleanup();
      notify("Could not open the print view.", "err");
      return;
    }
    try {
      win.focus();
      win.addEventListener("afterprint", cleanup, { once: true });
      win.print();
      window.setTimeout(cleanup, 60000);
    } catch (err) {
      notify(errorText(err), "err");
      cleanup();
    }
  };

  document.body.appendChild(frame);
  notify("Opening print dialog. Choose 'Save as PDF' to export.", "ok");
}

export default function ReceiptModal({ payout, onClose, notify, privacyMode }: Props) {
  const stored = useMemo(readStoredSender, []);
  const [senderName, setSenderName] = useState(stored?.name ?? "");
  const [senderContact, setSenderContact] = useState(stored?.contact ?? "");
  const [reference, setReference] = useState("");
  const [remember, setRemember] = useState(stored !== null);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Sender details stay on this device only after the user opts in.
  useEffect(() => {
    try {
      if (remember && (senderName.trim() || senderContact.trim())) {
        localStorage.setItem(
          SENDER_STORAGE_KEY,
          JSON.stringify({ name: senderName.trim(), contact: senderContact.trim() })
        );
      } else {
        localStorage.removeItem(SENDER_STORAGE_KEY);
      }
    } catch {
      // Ignore storage failures; the receipt still renders.
    }
  }, [remember, senderName, senderContact]);

  const figures = useMemo(() => receiptFigures(payout), [payout]);
  const html = useMemo(
    () =>
      renderReceiptHtml(payout, {
        name: senderName.trim(),
        contact: senderContact.trim(),
        reference: reference.trim(),
      }),
    [payout, senderName, senderContact, reference]
  );

  async function exportHtml() {
    const filename = receiptFileName(payout);
    setExporting(true);
    try {
      const report = await api.saveReceipt(html, filename);
      notify(`Receipt saved: ${report.path}`, "ok");
    } catch {
      // Browser fallback when the Tauri IPC bridge is not available.
      try {
        const blob = new Blob([html], { type: "text/html;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        notify(`HTML receipt downloaded: ${filename}`, "ok");
      } catch (err) {
        notify(errorText(err), "err");
      }
    } finally {
      setExporting(false);
    }
  }

  return (
    <div
      data-hud-modal="open"
      className="animate-fade fixed inset-0 z-[70] flex items-center justify-center bg-[#04060a]/85 p-3 backdrop-blur-md sm:p-6"
      onClick={onClose}
    >
      <div
        className="hud-panel hud-cut reticle-box flex max-h-[94vh] w-full max-w-5xl flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-white/10 px-4 py-3 sm:px-5">
          <div>
            <h3 className="font-display text-base font-bold uppercase tracking-wider text-cyan-300">
              PAYOUT RECEIPT PREVIEW
            </h3>
            <p className="mt-0.5 font-mono text-[10.5px] text-slate-500">
              {receiptId(payout)} {"//"} {payout.platformId ?? "unassigned"}
            </p>
          </div>
          <button type="button" onClick={onClose} className="btn" aria-label="Close receipt preview">
            CLOSE
          </button>
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-y-auto p-4 lg:grid-cols-[18rem_minmax(0,1fr)] sm:p-5">
          <aside className="space-y-3">
            <div className="border border-white/10 bg-black/50 p-3">
              <p className="mb-2 font-mono text-[10px] font-bold uppercase tracking-widest text-cyan-300">
                RECEIPT DETAILS
              </p>
              <label className="block space-y-1">
                <span className="block font-mono text-[10px] uppercase tracking-wider text-slate-500">
                  Billed from (name)
                </span>
                <input
                  value={senderName}
                  onChange={(e) => setSenderName(e.target.value)}
                  placeholder="Your name or business"
                  autoComplete="off"
                  className={`field ${privacyMode ? "privacy-mask" : ""}`}
                />
              </label>
              <label className="mt-2 block space-y-1">
                <span className="block font-mono text-[10px] uppercase tracking-wider text-slate-500">
                  Email / UPI / address
                </span>
                <textarea
                  value={senderContact}
                  onChange={(e) => setSenderContact(e.target.value)}
                  placeholder="Optional contact details"
                  rows={2}
                  autoComplete="off"
                  className={`field week-plan-textarea ${privacyMode ? "privacy-mask" : ""}`}
                />
              </label>
              <label className="mt-2 block space-y-1">
                <span className="block font-mono text-[10px] uppercase tracking-wider text-slate-500">
                  Reference
                </span>
                <input
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                  placeholder="Invoice or payment reference"
                  autoComplete="off"
                  className="field"
                />
              </label>
              <label className="mt-2.5 flex cursor-pointer items-start gap-2 font-mono text-[10px] leading-relaxed text-slate-400">
                <input
                  type="checkbox"
                  checked={remember}
                  onChange={(e) => setRemember(e.target.checked)}
                  className="mt-0.5 accent-cyan-400"
                />
                <span>Remember billed-from details on this device</span>
              </label>
            </div>

            <div className="space-y-2 border border-white/10 bg-black/50 p-3">
              <div className="flex items-center justify-between gap-2 font-mono text-[10.5px] text-slate-400">
                <span>GROSS</span>
                <span className={`font-bold text-slate-200 ${privacyMode ? "privacy-mask" : ""}`}>
                  {figures.grossLabel}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 font-mono text-[10.5px] text-slate-400">
                <span>FEE</span>
                <span className={`font-bold text-slate-200 ${privacyMode ? "privacy-mask" : ""}`}>
                  {figures.feeLabel}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 border-t border-white/10 pt-2 font-mono text-[10.5px] text-slate-400">
                <span>NET INR</span>
                <span className={`font-bold text-emerald-300 ${privacyMode ? "privacy-mask" : ""}`}>
                  {figures.netInrLabel ?? "—"}
                </span>
              </div>
              {figures.fxLabel ? (
                <p className="font-mono text-[10px] text-slate-500">{figures.fxLabel}</p>
              ) : null}
            </div>

            <div className="space-y-2">
              <button
                type="button"
                onClick={() => printReceipt(html, notify)}
                className="btn btn-accent w-full justify-center"
              >
                PRINT / SAVE AS PDF
              </button>
              <button
                type="button"
                onClick={() => void exportHtml()}
                disabled={exporting}
                className="btn w-full justify-center"
              >
                {exporting ? "EXPORTING…" : "EXPORT HTML"}
              </button>
            </div>

            <p className="border border-white/10 bg-black/50 px-2.5 py-2 font-mono text-[10px] leading-relaxed text-slate-500">
              Exported HTML is saved to the local exports folder. Empty sender fields stay blank;
              no personal data is hardcoded.
            </p>
            {privacyMode ? (
              <p className="border border-amber-400/35 bg-amber-500/10 px-2.5 py-2 font-mono text-[10px] leading-relaxed text-amber-200">
                Privacy Mode blurs the on-screen preview only. Print and exported files stay clean
                and readable.
              </p>
            ) : null}
          </aside>

          <section className="min-w-0">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-slate-400">
                RECEIPT PREVIEW
              </span>
              {privacyMode ? (
                <span className="border border-amber-400/35 bg-amber-500/10 px-2 py-0.5 font-mono text-[9px] font-bold text-amber-200">
                  PREVIEW MASKED {"//"} EXPORT CLEAN
                </span>
              ) : null}
            </div>
            <div
              className={`overflow-hidden rounded border border-white/10 bg-white ${
                privacyMode ? "privacy-mask" : ""
              }`}
            >
              <iframe
                title="Receipt preview"
                srcDoc={html}
                sandbox=""
                className="h-[520px] w-full bg-white"
              />
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
