import type { ScheduleDay } from "./types";

// Days without suggested platforms still log sessions against the dedicated
// platforms that back each bucket.
export function blockPlatform(day: ScheduleDay): string | null {
  if (day.suggestedPlatforms.length > 0) return day.suggestedPlatforms[0];
  if (day.category === "freelancing") return "freelance";
  if (day.category === "bug_bounty") return "bugbounty";
  return null;
}

export function dayPlatforms(day: ScheduleDay | null): string[] {
  if (!day) return [];
  if (day.suggestedPlatforms.length > 0) return day.suggestedPlatforms;
  const fallback = blockPlatform(day);
  return fallback ? [fallback] : [];
}

const CATEGORY_LABEL: Record<string, string> = {
  ai_training: "AI Training",
  freelancing: "Freelancing",
  job_applying: "Job Applying",
  bug_bounty: "Bug Bounty",
  review: "Review",
  learning: "Learning",
  dev: "Dev & Tools",
  general: "General",
};

export function categoryLabel(category: string | undefined): string {
  if (!category) return "—";
  return CATEGORY_LABEL[category] ?? category;
}

// Categories accepted by the Rust `update_schedule` command and shown in the
// week-plan selector.
export const SCHEDULE_CATEGORY_IDS = [
  "job_applying",
  "freelancing",
  "ai_training",
  "dev",
  "learning",
  "bug_bounty",
  "review",
  "general",
] as const;

export const BLOCK_MINS_MIN = 0;
export const BLOCK_MINS_MAX = 1440;

export function isScheduleCategory(category: string): boolean {
  return (SCHEDULE_CATEGORY_IDS as readonly string[]).includes(category);
}

export type BlockMinsParse =
  | { ok: true; value: number }
  | { ok: false; error: string };

export function parseBlockMins(raw: string): BlockMinsParse {
  const trimmed = raw.trim();
  if (trimmed === "") {
    return { ok: false, error: "Block minutes are required." };
  }
  if (!/^\d+$/.test(trimmed)) {
    return { ok: false, error: "Use a whole number of minutes." };
  }
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value)) {
    return { ok: false, error: "Use a whole number of minutes." };
  }
  if (value < BLOCK_MINS_MIN || value > BLOCK_MINS_MAX) {
    return {
      ok: false,
      error: `Block minutes must be between ${BLOCK_MINS_MIN} and ${BLOCK_MINS_MAX}.`,
    };
  }
  return { ok: true, value };
}

// Largest-remainder integer percentages. A zero total returns all zeros
// instead of NaN/Infinity.
export function sharePercentages(values: number[]): number[] {
  const clean = values.map((value) =>
    Number.isFinite(value) && value > 0 ? Math.trunc(value) : 0
  );
  const total = clean.reduce((sum, value) => sum + value, 0);
  if (total === 0) return clean.map(() => 0);

  const scaled = clean.map((value) => value * 100);
  const floors = scaled.map((value) => Math.floor(value / total));
  let left = 100 - floors.reduce((sum, value) => sum + value, 0);
  const order = floors
    .map((_, index) => index)
    .sort((a, b) => {
      const remA = scaled[a] % total;
      const remB = scaled[b] % total;
      return remB - remA || a - b;
    });
  for (let i = 0; i < order.length && left > 0; i += 1) {
    floors[order[i]] += 1;
    left -= 1;
  }
  return floors;
}

export function totalScheduleMins(days: ScheduleDay[]): number {
  return days.reduce(
    (sum, day) =>
      sum + (Number.isFinite(day.blockMins) && day.blockMins > 0 ? Math.trunc(day.blockMins) : 0),
    0
  );
}

// Each day's percentage is its share of the live total weekly minutes.
export function daySharePercentages(days: ScheduleDay[]): Record<number, number> {
  const percentages = sharePercentages(days.map((day) => day.blockMins));
  const result: Record<number, number> = {};
  days.forEach((day, index) => {
    result[day.dayIdx] = percentages[index] ?? 0;
  });
  return result;
}

export type CategoryShare = {
  category: string;
  mins: number;
  sharePct: number;
};

// `weekly_schedule.share_pct` stores category share, not day share. Group by
// category so the modal summary bar matches the stored/exported contract.
export function categoryShares(days: ScheduleDay[]): CategoryShare[] {
  const groups: { category: string; mins: number }[] = [];
  for (const day of days) {
    const value =
      Number.isFinite(day.blockMins) && day.blockMins > 0 ? Math.trunc(day.blockMins) : 0;
    const existing = groups.find((group) => group.category === day.category);
    if (existing) existing.mins += value;
    else groups.push({ category: day.category, mins: value });
  }
  const percentages = sharePercentages(groups.map((group) => group.mins));
  return groups.map((group, index) => ({
    ...group,
    sharePct: percentages[index] ?? 0,
  }));
}

export type ScheduleDayDraft = {
  category: string;
  plan: string;
  blockMins: string;
};

export type ScheduleDayPatch = {
  category?: string;
  focusPlan?: string;
  blockMins?: number;
};

export type DayPatchResult = {
  patch: ScheduleDayPatch | null;
  error: string | null;
};

// Builds the single patch flushed on blur/close from the current card draft.
export function buildDayPatch(day: ScheduleDay, draft: ScheduleDayDraft): DayPatchResult {
  if (!isScheduleCategory(draft.category)) {
    return { patch: null, error: "Choose a valid category." };
  }
  const patch: ScheduleDayPatch = {};
  if (draft.category !== day.category) patch.category = draft.category;

  const plan = draft.plan.trim();
  if (plan && plan !== day.focusPlan) patch.focusPlan = plan;

  const parsed = parseBlockMins(draft.blockMins);
  if (!parsed.ok) {
    if (draft.blockMins.trim() !== String(day.blockMins)) {
      return { patch: null, error: parsed.error };
    }
  } else if (parsed.value !== day.blockMins) {
    patch.blockMins = parsed.value;
  }

  return {
    patch: Object.keys(patch).length > 0 ? patch : null,
    error: null,
  };
}
