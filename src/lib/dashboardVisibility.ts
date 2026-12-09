// Adaptive dashboard section visibility based on onboarding selections.
// These are pure helpers so the rules can be tested independently of React.

const PLATFORM_CATEGORIES = new Set([
  "freelancing",
  "ai_training",
  "bug_bounty",
  "job_applying",
  "remote_work",
  "content_creation",
]);

const PIPELINE_CATEGORIES = new Set([
  "freelancing",
  "job_applying",
  "remote_work",
  "content_creation",
]);

export function showPlatformsSection(
  categories: string[] | null | undefined,
  platforms: string[] | null | undefined
): boolean {
  const cats = categories ?? [];
  const plats = platforms ?? [];
  return plats.length > 0 || cats.some((category) => PLATFORM_CATEGORIES.has(category));
}

export function showPipelineSection(categories: string[] | null | undefined): boolean {
  const cats = categories ?? [];
  return cats.some((category) => PIPELINE_CATEGORIES.has(category));
}
