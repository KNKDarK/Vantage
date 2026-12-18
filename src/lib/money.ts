/**
 * Parses a plain decimal amount into integer minor units without any float
 * multiplication. Signs, exponents, NaN/Infinity text, grouping separators,
 * whitespace and more than two fractional digits are rejected.
 */
export function parseMinorUnits(value: string): number | null {
  if (typeof value !== "string" || !/^[0-9]+(?:\.[0-9]{1,2})?$/.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  try {
    const minor = BigInt(whole) * 100n + BigInt((fraction + "00").slice(0, 2));
    return minor <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(minor) : null;
  } catch {
    return null;
  }
}

/** Formats exact minor units as a plain decimal string (no currency symbol). */
export function formatMinorDecimal(value: number): string {
  if (!Number.isSafeInteger(value)) throw new Error("Minor-unit amount must be a safe integer.");
  const sign = value < 0 ? "-" : "";
  const absolute = Math.abs(value);
  return `${sign}${Math.floor(absolute / 100)}.${String(absolute % 100).padStart(2, "0")}`;
}

export function formatMinorUnits(value: number, currency: "USD" | "INR"): string {
  if (!Number.isSafeInteger(value)) throw new Error("Minor-unit amount must be a safe integer.");
  const symbol = currency === "USD" ? "$" : "\u20B9";
  const sign = value < 0 ? "-" : "";
  return `${sign}${symbol}${formatMinorDecimal(Math.abs(value))}`;
}

/** Converts exact USD cents to XP at 15 XP per USD, rounded half-up with BigInt. */
export function usdCentsToXp(cents: number): number {
  if (!Number.isSafeInteger(cents) || cents <= 0) return 0;
  return Number((BigInt(cents) * 15n + 50n) / 100n);
}
