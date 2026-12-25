import type { PlatformRate } from "./types";

// Local mirror of src/lib/money.ts so this helper stays runnable under Node's
// strip-types test runner without extensionless relative imports.
function parseMinorUnits(value: string): number | null {
  if (!/^[0-9]+(?:\.[0-9]{1,2})?$/.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  try {
    const minor = BigInt(whole) * 100n + BigInt((fraction + "00").slice(0, 2));
    return minor <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(minor) : null;
  } catch {
    return null;
  }
}

function formatMinorDecimal(value: number): string {
  if (!Number.isSafeInteger(value)) throw new Error("Minor-unit amount must be a safe integer.");
  const sign = value < 0 ? "-" : "";
  const absolute = Math.abs(value);
  return `${sign}${Math.floor(absolute / 100)}.${String(absolute % 100).padStart(2, "0")}`;
}

function formatMinorUnits(value: number, currency: "USD" | "INR"): string {
  if (!Number.isSafeInteger(value)) throw new Error("Minor-unit amount must be a safe integer.");
  const symbol = currency === "USD" ? "$" : "\u20B9";
  const sign = value < 0 ? "-" : "";
  return `${sign}${symbol}${formatMinorDecimal(Math.abs(value))}`;
}

export type AgreedRateCurrency = "USD" | "INR";
export type AgreedRateUnit = "hr" | "task";

export type AgreedRateDraft = {
  amount: string;
  currency: AgreedRateCurrency;
  unit: AgreedRateUnit;
  notes: string;
};

export function normalizeRateCurrency(value: string | null | undefined): AgreedRateCurrency | null {
  const upper = (value ?? "").trim().toUpperCase();
  return upper === "USD" || upper === "INR" ? upper : null;
}

export function normalizeRateUnit(value: string | null | undefined): AgreedRateUnit | null {
  const lower = (value ?? "").trim().toLowerCase();
  return lower === "hr" || lower === "task" ? lower : null;
}

export function agreedRateInput(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount) || amount <= 0) return "";
  const minor = Math.round(amount * 100);
  return Number.isSafeInteger(minor) && minor > 0 ? formatMinorDecimal(minor) : "";
}

export type AgreedRateParse =
  | { ok: true; value: string }
  | { ok: false; error: string };

/** Empty input clears the agreed amount; otherwise it must be a positive plain decimal. */
export function parseAgreedRateAmount(raw: string): AgreedRateParse {
  const trimmed = raw.trim();
  if (trimmed === "") return { ok: true, value: "" };
  const minor = parseMinorUnits(trimmed);
  if (minor === null) {
    return { ok: false, error: "Enter a plain amount with up to 2 decimals." };
  }
  if (minor <= 0) {
    return { ok: false, error: "Agreed rate must be greater than zero." };
  }
  return { ok: true, value: formatMinorDecimal(minor) };
}

export function formatAgreedRate(
  currency: string | null | undefined,
  amount: number | null | undefined,
  unit: string | null | undefined
): string {
  const normalizedCurrency = normalizeRateCurrency(currency);
  const normalizedUnit = normalizeRateUnit(unit);
  if (
    !normalizedCurrency ||
    !normalizedUnit ||
    amount === null ||
    amount === undefined ||
    !Number.isFinite(amount) ||
    amount <= 0
  ) {
    return "No agreed rate";
  }
  const minor = Math.round(amount * 100);
  if (!Number.isSafeInteger(minor) || minor <= 0) return "No agreed rate";
  return `${formatMinorUnits(minor, normalizedCurrency)}/${normalizedUnit}`;
}

/** Actual side of the hourly comparison, matched to the agreed currency. */
export function comparisonActualText(
  row: Pick<
    PlatformRate,
    | "agreedRateCurrency"
    | "agreedRateAmount"
    | "agreedRateUnit"
    | "effectiveInrPaisePerHr"
    | "usdCentsPerHr"
  >
): string | null {
  const currency = normalizeRateCurrency(row.agreedRateCurrency);
  const unit = normalizeRateUnit(row.agreedRateUnit);
  if (!currency || unit !== "hr" || row.agreedRateAmount === null || row.agreedRateAmount <= 0) {
    return null;
  }
  const actualMinor = currency === "INR" ? row.effectiveInrPaisePerHr : row.usdCentsPerHr;
  if (!Number.isSafeInteger(actualMinor) || actualMinor <= 0) return null;
  const prefix = currency === "INR" ? "Actual EFF" : "Actual";
  return `${prefix} ${formatMinorUnits(actualMinor, currency)}/hr`;
}

export function varianceLabel(pct: number | null | undefined): string | null {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) return null;
  const rounded = Math.round(pct);
  if (rounded < 0) return `${rounded}% under`;
  if (rounded > 0) return `+${rounded}% over`;
  return "On target";
}

export function varianceTone(pct: number | null | undefined): "under" | "over" | "target" | null {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) return null;
  const rounded = Math.round(pct);
  if (rounded < 0) return "under";
  if (rounded > 0) return "over";
  return "target";
}

export function initialRateDraft(
  row: Pick<
    PlatformRate,
    "agreedRateCurrency" | "agreedRateAmount" | "agreedRateUnit" | "rateCardNotes"
  >
): AgreedRateDraft {
  return {
    amount: agreedRateInput(row.agreedRateAmount),
    currency: normalizeRateCurrency(row.agreedRateCurrency) ?? "USD",
    unit: normalizeRateUnit(row.agreedRateUnit) ?? "hr",
    notes: row.rateCardNotes ?? "",
  };
}
