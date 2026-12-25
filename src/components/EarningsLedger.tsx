import { useState } from "react";
import type { PayoutRow } from "../lib/types";
import { titleCase } from "../lib/format";
import { receiptFigures, receiptId } from "../lib/receipt";
import { EmptyState, Panel } from "./ui";
import ReceiptModal from "./ReceiptModal";

type Props = {
  payouts: PayoutRow[];
  notify: (message: string, tone: "ok" | "err") => void;
  privacyMode: boolean;
  rigLabel: (id: string) => string;
};

export default function EarningsLedger({ payouts, notify, privacyMode, rigLabel }: Props) {
  const [selected, setSelected] = useState<PayoutRow | null>(null);
  const mask = privacyMode ? "privacy-mask" : "";

  return (
    <>
      <Panel className="hud-cut-sm space-y-3 p-4 sm:p-5">
        <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="font-display text-base font-bold uppercase tracking-wider text-white sm:text-lg">
                EARNINGS LEDGER
              </h2>
              <span className="border border-amber-400/35 bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-200">
                {payouts.length} PAYOUT{payouts.length === 1 ? "" : "S"}
              </span>
            </div>
            <p className="mt-0.5 font-mono text-xs text-slate-400">
              Recent settled payouts {"//"} generate print-ready receipts with FX and fee breakdown
            </p>
          </div>
        </div>

        {payouts.length === 0 ? (
          <EmptyState>
            <span className="text-slate-400">No payouts recorded yet.</span>
            <span className="text-[11px]">
              Use Record Payout to log a payment; its receipt action appears in this ledger.
            </span>
          </EmptyState>
        ) : (
          <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
            {payouts.map((payout) => {
              const figures = receiptFigures(payout);
              const client = payout.platformId
                ? privacyMode
                  ? rigLabel(payout.platformId)
                  : titleCase(payout.platformId)
                : "Unassigned";
              const date = payout.paidAt.slice(0, 10) || "—";
              return (
                <div
                  key={payout.id}
                  className="flex flex-wrap items-center justify-between gap-2 border border-white/10 bg-black/70 px-3 py-2 transition hover:border-amber-400/35 hover:bg-cyber-elevated/80"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="font-display text-xs font-bold text-white">{client}</span>
                      <span className="font-mono text-[10px] text-slate-500">
                        {date} {"//"} {receiptId(payout)}
                      </span>
                    </div>
                    <div
                      className={`mt-1 flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-[10.5px] text-slate-400 ${mask}`}
                    >
                      <span>Gross {figures.grossLabel}</span>
                      {figures.feeMinor > 0 ? <span>Fee -{figures.feeLabel}</span> : null}
                      {figures.currency === "USD" ? <span>Net {figures.netLabel}</span> : null}
                      {figures.netInrLabel ? <span>Net INR {figures.netInrLabel}</span> : null}
                      {figures.fxLabel ? <span>{figures.fxLabel}</span> : null}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelected(payout)}
                    className="btn btn-accent"
                    title="Open receipt preview"
                  >
                    RECEIPT / PDF
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </Panel>

      {selected ? (
        <ReceiptModal
          payout={selected}
          onClose={() => setSelected(null)}
          notify={notify}
          privacyMode={privacyMode}
        />
      ) : null}
    </>
  );
}
