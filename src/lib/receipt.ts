export type ReceiptCurrency = "USD" | "INR";

export type ReceiptPayout = {
  id: number;
  platformId: string | null;
  paidAt: string;
  amountUsdCents: number;
  settledInrPaise?: number | null;
  grossAmount?: number | null;
  feeAmount?: number | null;
  fxRate?: number | null;
  netInr?: number | null;
  /** Optional presentment currency. INR is also inferred when USD amount is zero. */
  currency?: ReceiptCurrency;
  notes?: string | null;
};

export type ReceiptSender = {
  name?: string;
  /** Email, UPI ID, or postal address. Never prefilled. */
  contact?: string;
  reference?: string;
};

export type ReceiptFigures = {
  currency: ReceiptCurrency;
  grossMinor: number;
  feeMinor: number;
  netMinor: number;
  netInrMinor: number | null;
  fxRate: number | null;
  grossLabel: string;
  feeLabel: string;
  netLabel: string;
  netInrLabel: string | null;
  fxLabel: string | null;
  lineDescription: string;
};

// Local mirror of src/lib/money.ts formatting so this helper runs under Node's
// strip-types test runner without extensionless relative imports.
function formatMinorDecimal(value: number): string {
  const sign = value < 0 ? "-" : "";
  const absolute = Math.abs(Math.trunc(value));
  return `${sign}${Math.floor(absolute / 100)}.${String(absolute % 100).padStart(2, "0")}`;
}

function formatMoney(minor: number, currency: ReceiptCurrency): string {
  const safe = Number.isSafeInteger(minor) ? minor : 0;
  const symbol = currency === "USD" ? "$" : "\u20B9";
  const sign = safe < 0 ? "-" : "";
  return `${sign}${symbol}${formatMinorDecimal(Math.abs(safe))}`;
}

function minorOrZero(value: number | null | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return 0;
  const rounded = Math.round(value);
  return Number.isSafeInteger(rounded) && rounded > 0 ? rounded : 0;
}

function nullableMinor(value: number | null | undefined): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const rounded = Math.round(value);
  return Number.isSafeInteger(rounded) && rounded >= 0 ? rounded : null;
}

function positiveRate(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

function formatFxRate(rate: number): string {
  const fixed = rate.toFixed(6);
  const trimmed = fixed.replace(/0+$/, "").replace(/\.$/, "");
  return trimmed && trimmed !== "0" ? trimmed : String(rate);
}

/** Escapes all user-supplied text for HTML text and quoted attribute contexts. */
export function escapeHtml(value: unknown): string {
  const text = String(value ?? "");
  let cleaned = "";
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    const isControl = (code < 32 && code !== 9 && code !== 10 && code !== 13) || code === 127;
    if (!isControl) cleaned += text[index];
  }
  return cleaned
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function receiptNumber(id: number): number {
  if (!Number.isFinite(id) || id < 0) return 0;
  const value = Math.trunc(id);
  return Number.isSafeInteger(value) ? value : 0;
}

function receiptDayStamp(paidAt: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec((paidAt ?? "").trim());
  return match ? `${match[1]}${match[2]}${match[3]}` : "00000000";
}

/** Crisp receipt ID: VTG-<payout_id>-<YYYYMMDD>. */
export function receiptId(payout: Pick<ReceiptPayout, "id" | "paidAt">): string {
  return `VTG-${receiptNumber(payout.id)}-${receiptDayStamp(payout.paidAt)}`;
}

export function receiptFileName(payout: Pick<ReceiptPayout, "id" | "paidAt">): string {
  return `${receiptId(payout)}.html`;
}

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export function formatReceiptDate(paidAt: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec((paidAt ?? "").trim());
  if (!match) return "—";
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return "—";
  return `${MONTHS[month - 1]} ${day}, ${year}`;
}

/** Normalizes gross, fee, FX snapshot, and net INR values for a payout. */
export function receiptFigures(payout: ReceiptPayout): ReceiptFigures {
  const feeRaw = minorOrZero(payout.feeAmount);
  const settled = nullableMinor(payout.settledInrPaise);
  const netInr = nullableMinor(payout.netInr);
  const usd = nullableMinor(payout.amountUsdCents) ?? 0;
  const grossOverride = nullableMinor(payout.grossAmount);
  const inrOnly =
    payout.currency === "INR" || (usd <= 0 && ((settled ?? 0) > 0 || (netInr ?? 0) > 0));

  if (inrOnly) {
    const gross = (settled ?? 0) > 0 ? (settled ?? 0) : netInr !== null ? netInr + feeRaw : 0;
    const fee = Math.min(feeRaw, gross);
    const net = netInr !== null ? netInr : Math.max(0, gross - fee);
    return {
      currency: "INR",
      grossMinor: gross,
      feeMinor: fee,
      netMinor: net,
      netInrMinor: net,
      fxRate: null,
      grossLabel: formatMoney(gross, "INR"),
      feeLabel: formatMoney(fee, "INR"),
      netLabel: formatMoney(net, "INR"),
      netInrLabel: formatMoney(net, "INR"),
      fxLabel: null,
      lineDescription: "Professional services payout (INR)",
    };
  }

  const gross = grossOverride !== null && grossOverride > 0 ? grossOverride : usd;
  const fee = Math.min(feeRaw, gross);
  const net = Math.max(0, gross - fee);
  const fxRate = positiveRate(payout.fxRate);
  const netInrMinor =
    netInr ?? settled ?? (fxRate !== null ? Math.round(net * fxRate) : null);
  return {
    currency: "USD",
    grossMinor: gross,
    feeMinor: fee,
    netMinor: net,
    netInrMinor,
    fxRate,
    grossLabel: formatMoney(gross, "USD"),
    feeLabel: formatMoney(fee, "USD"),
    netLabel: formatMoney(net, "USD"),
    netInrLabel: netInrMinor !== null ? formatMoney(netInrMinor, "INR") : null,
    fxLabel: fxRate !== null ? `1 USD = ${formatFxRate(fxRate)} INR` : null,
    lineDescription: "Professional services payout",
  };
}

const RECEIPT_STYLES = `
  @page { size: A4; margin: 16mm; }
  * { box-sizing: border-box; }
  html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body {
    margin: 0;
    padding: 32px 20px;
    background: #eef2f7;
    color: #0f172a;
    font-family: "Segoe UI", Arial, Helvetica, sans-serif;
    font-size: 14px;
    line-height: 1.5;
  }
  .receipt {
    max-width: 760px;
    margin: 0 auto;
    padding: 36px 40px;
    background: #ffffff;
    border: 1px solid #d9e2ec;
    border-radius: 10px;
    box-shadow: 0 12px 32px rgba(15, 23, 42, 0.08);
  }
  .top {
    display: flex;
    justify-content: space-between;
    gap: 24px;
    padding-bottom: 20px;
    border-bottom: 3px solid #0f766e;
  }
  .eyebrow {
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.2em;
    color: #0f766e;
    text-transform: uppercase;
  }
  h1 {
    margin: 4px 0 2px;
    font-size: 28px;
    line-height: 1.15;
    letter-spacing: -0.01em;
  }
  .muted { color: #64748b; }
  .label {
    display: block;
    margin-bottom: 3px;
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.12em;
    color: #64748b;
    text-transform: uppercase;
  }
  .receipt-id { text-align: right; }
  .receipt-id strong {
    display: block;
    font-family: Consolas, "Courier New", monospace;
    font-size: 15px;
    color: #0f172a;
    overflow-wrap: anywhere;
  }
  .parties {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 20px;
    padding: 22px 0;
  }
  .party {
    padding: 14px 16px;
    background: #f8fafc;
    border: 1px solid #e2e8f0;
    border-radius: 6px;
    overflow-wrap: anywhere;
  }
  .party-name { font-weight: 700; font-size: 15px; }
  .party-detail { white-space: pre-line; font-size: 12.5px; }
  .meta {
    display: flex;
    flex-wrap: wrap;
    gap: 8px 24px;
    margin-bottom: 20px;
    font-size: 12px;
    overflow-wrap: anywhere;
  }
  .meta span.value { font-weight: 600; }
  table { width: 100%; border-collapse: collapse; }
  .items { margin-bottom: 20px; }
  .items th {
    padding: 8px 10px;
    background: #0f172a;
    color: #ffffff;
    font-size: 11px;
    letter-spacing: 0.08em;
    text-align: left;
    text-transform: uppercase;
  }
  .items td {
    padding: 12px 10px;
    border-bottom: 1px solid #e2e8f0;
    vertical-align: top;
  }
  .items .muted { margin-top: 2px; font-size: 12px; }
  .num {
    text-align: right;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  th.num { text-align: right; }
  .breakdown td, .breakdown th {
    padding: 7px 10px;
    border-bottom: 1px solid #edf2f7;
    font-size: 13px;
  }
  .breakdown th {
    width: 62%;
    color: #334155;
    font-weight: 500;
    text-align: left;
  }
  .breakdown tr.total th, .breakdown tr.total td {
    border-top: 2px solid #0f766e;
    border-bottom: 3px double #0f766e;
    color: #0f172a;
    font-size: 15px;
    font-weight: 700;
  }
  .notes {
    margin-top: 22px;
    padding: 12px 14px;
    background: #f8fafc;
    border-left: 3px solid #0f766e;
    white-space: pre-line;
    overflow-wrap: anywhere;
    font-size: 12.5px;
  }
  .notes p { margin: 0; }
  .footer {
    margin-top: 28px;
    padding-top: 12px;
    border-top: 1px solid #e2e8f0;
    color: #94a3b8;
    font-size: 11px;
    text-align: center;
  }
  @media print {
    body { padding: 0; background: #ffffff; }
    .receipt {
      max-width: none;
      margin: 0;
      padding: 0;
      border: 0;
      border-radius: 0;
      box-shadow: none;
    }
    tr, .party, .notes { page-break-inside: avoid; break-inside: avoid; }
  }
`;

function summaryRow(label: string, value: string, className = ""): string {
  return `<tr${className ? ` class="${className}"` : ""}><th scope="row">${escapeHtml(label)}</th><td class="num">${escapeHtml(value)}</td></tr>`;
}

/**
 * Builds a self-contained, print-ready HTML receipt. All dynamic text is
 * escaped, no scripts or external assets are emitted, and @media print keeps
 * the document clean when printed or saved as PDF.
 */
export function renderReceiptHtml(payout: ReceiptPayout, sender: ReceiptSender = {}): string {
  const id = receiptId(payout);
  const dateText = formatReceiptDate(payout.paidAt);
  const figures = receiptFigures(payout);
  const platform = (payout.platformId ?? "").trim() || "Unassigned platform";
  const senderName = (sender.name ?? "").trim();
  const senderContact = (sender.contact ?? "").trim();
  const reference = (sender.reference ?? "").trim();
  const notes = (payout.notes ?? "").trim();
  const payoutRef = `#${receiptNumber(payout.id)}`;

  const senderHtml =
    senderName || senderContact
      ? `<div class="party-name">${escapeHtml(senderName || "—")}</div>${
          senderContact ? `<div class="party-detail">${escapeHtml(senderContact)}</div>` : ""
        }`
      : `<div class="party-detail muted">Not provided</div>`;

  const breakdownRows =
    figures.currency === "USD"
      ? [
          summaryRow("Gross amount (USD)", figures.grossLabel),
          summaryRow(
            "Platform fee (USD)",
            figures.feeMinor > 0 ? `-${figures.feeLabel}` : figures.feeLabel
          ),
          summaryRow("Net after fee (USD)", figures.netLabel),
          summaryRow("FX rate snapshot", figures.fxLabel ?? "No FX snapshot"),
          summaryRow("Net INR settled", figures.netInrLabel ?? "—", "total"),
        ]
      : [
          summaryRow("Gross amount (INR)", figures.grossLabel),
          summaryRow(
            "Platform fee (INR)",
            figures.feeMinor > 0 ? `-${figures.feeLabel}` : figures.feeLabel
          ),
          summaryRow("Net INR received", figures.netInrLabel ?? "—", "total"),
          summaryRow("FX conversion", "Not applicable (INR payout)"),
        ];

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>Receipt ${escapeHtml(id)}</title>
<style>${RECEIPT_STYLES}</style>
</head>
<body>
<main class="receipt">
  <header class="top">
    <div>
      <div class="eyebrow">Vantage</div>
      <h1>Payout Receipt</h1>
      <div class="muted">Payment confirmation and FX breakdown</div>
    </div>
    <div class="receipt-id">
      <span class="label">Receipt ID</span>
      <strong>${escapeHtml(id)}</strong>
      <span class="muted">Issued ${escapeHtml(dateText)}</span>
    </div>
  </header>

  <section class="parties">
    <div>
      <div class="label">Billed from</div>
      <div class="party">${senderHtml}</div>
    </div>
    <div>
      <div class="label">Billed to / Client</div>
      <div class="party">
        <div class="party-name">${escapeHtml(platform)}</div>
        <div class="party-detail muted">Payout reference ${escapeHtml(payoutRef)}</div>
      </div>
    </div>
  </section>

  <section class="meta">
    <div><span class="label">Receipt ID</span><span class="value">${escapeHtml(id)}</span></div>
    <div><span class="label">Payout date</span><span class="value">${escapeHtml(dateText)}</span></div>
    ${
      reference
        ? `<div><span class="label">Reference</span><span class="value">${escapeHtml(reference)}</span></div>`
        : ""
    }
  </section>

  <table class="items">
    <thead>
      <tr><th scope="col">Description</th><th scope="col" class="num">Amount</th></tr>
    </thead>
    <tbody>
      <tr>
        <td>
          <strong>${escapeHtml(figures.lineDescription)}</strong>
          <div class="muted">${escapeHtml(platform)} · received ${escapeHtml(dateText)}</div>
        </td>
        <td class="num">${escapeHtml(figures.grossLabel)}</td>
      </tr>
    </tbody>
  </table>

  <table class="breakdown">
    <tbody>
      ${breakdownRows.join("\n      ")}
    </tbody>
  </table>

  ${
    notes
      ? `<section class="notes"><span class="label">Notes</span><p>${escapeHtml(notes)}</p></section>`
      : ""
  }

  <footer class="footer">
    Generated from local Vantage payout records. No personal data is stored in this document unless you entered it above.
  </footer>
</main>
</body>
</html>`;
}
