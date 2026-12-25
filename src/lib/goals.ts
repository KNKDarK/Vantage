export type GoalCurrency = "USD" | "INR";

export type GoalProgress = {
  /** Raw completion percentage. Can exceed 100 when over target. */
  percentage: number;
  /** Amount left to reach the target, never negative. */
  remaining: number;
  /** Percentage clamped to 0..100 for progress bars. */
  clampedPercent: number;
  complete: boolean;
};

export type BillLike = {
  amount: number;
  currency: string;
  active: boolean;
};

function positiveOrZero(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/** Safe goal math: a zero or missing target never divides by zero. */
export function goalProgress(target: number, earned: number): GoalProgress {
  const safeTarget = positiveOrZero(target);
  const safeEarned = positiveOrZero(earned);
  if (safeTarget <= 0) {
    return { percentage: 0, remaining: 0, clampedPercent: 0, complete: false };
  }
  const percentage = (safeEarned / safeTarget) * 100;
  const remaining = Math.max(0, safeTarget - safeEarned);
  return {
    percentage,
    remaining,
    clampedPercent: Math.min(100, Math.max(0, percentage)),
    complete: safeEarned >= safeTarget,
  };
}

/** Active bill totals split by currency so USD and INR are never added together. */
export function activeBillTotals(bills: BillLike[]): Record<GoalCurrency, number> {
  const totals: Record<GoalCurrency, number> = { INR: 0, USD: 0 };
  for (const bill of bills) {
    if (!bill.active || !Number.isFinite(bill.amount) || bill.amount <= 0) continue;
    const currency: GoalCurrency | null =
      bill.currency === "INR" ? "INR" : bill.currency === "USD" ? "USD" : null;
    if (currency) totals[currency] += bill.amount;
  }
  return totals;
}

/** Earned minus active bills, both in the same currency. */
export function netSurplus(earned: number, billTotal: number): number {
  return positiveOrZero(earned) - positiveOrZero(billTotal);
}

export function streakLabel(streak: number): string {
  const count = Number.isFinite(streak) && streak > 0 ? Math.trunc(streak) : 0;
  if (count === 0) return "No month streak yet";
  return `${count} month${count === 1 ? "" : "s"} on target`;
}
