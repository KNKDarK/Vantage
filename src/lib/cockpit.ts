import type { Dashboard } from "./types";

export const XP_PER_LEVEL = 4000;
export const XP_KEY = "vantage.cockpit.xp";
export const STREAK_KEY = "vantage.cockpit.days";
export const CURRENCY_KEY = "vantage.cockpit.currency";
export const SOUND_KEY = "vantage.cockpit.sound";

export type Currency = "USD" | "INR";

const RANKS = [
  { min: 20, name: "OVERDRIVE ARCHITECT" },
  { min: 15, name: "PRIME ARCHITECT" },
  { min: 10, name: "SYSTEMS ARCHITECT" },
  { min: 5, name: "FIELD OPERATOR" },
  { min: 1, name: "TACTICAL CADET" },
];

export function rankName(level: number): string {
  return (RANKS.find((rank) => level >= rank.min) ?? RANKS[RANKS.length - 1]).name;
}

export function multiplierFor(streak: number): number {
  return streak >= 7 ? 1.5 : 1;
}

function usdCentsToXp(cents: number): number {
  if (!Number.isSafeInteger(cents) || cents <= 0) return 0;
  return Number((BigInt(cents) * 15n + 50n) / 100n);
}

// Seed the operator score from the ledger that already exists, so a fresh
// install does not start at absolute zero after months of tracked work.
export function seedXp(d: Dashboard): number {
  const pipeline = d.pipeline.reduce((sum, row) => sum + row.count * 25, 0);
  const earned = d.kpis.totalMins * 3 + usdCentsToXp(d.kpis.totalUsdCents) + pipeline;
  return Math.max(0, Math.round(earned));
}

export function isoDay(date = new Date(), timeZone?: string): string {
  if (timeZone && timeZone !== "local") {
    try {
      const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).formatToParts(date);
      const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
      return `${get("year")}-${get("month")}-${get("day")}`;
    } catch {
      // Fall through to the browser local date.
    }
  }
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

export function streakFromDays(days: string[], reference = new Date(), timeZone?: string): number {
  const set = new Set(days);
  let streak = 0;
  const cursor = new Date(reference);
  while (set.has(isoDay(cursor, timeZone))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return Math.max(1, streak);
}

// Records today's visit and returns the consecutive-day streak ending today.
export function registerVisit(): number {
  try {
    const raw = localStorage.getItem(STREAK_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    const days = new Set<string>(Array.isArray(parsed) ? (parsed as string[]) : []);
    days.add(isoDay());
    const trimmed = [...days].sort().slice(-90);
    localStorage.setItem(STREAK_KEY, JSON.stringify(trimmed));
    return streakFromDays(trimmed);
  } catch {
    return 1;
  }
}

export function readNumber(key: string, fallback = 0): number {
  const raw = localStorage.getItem(key);
  if (raw === null) return fallback;
  const value = Number(raw);
  return Number.isFinite(value) ? value : fallback;
}
