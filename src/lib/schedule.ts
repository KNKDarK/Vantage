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
