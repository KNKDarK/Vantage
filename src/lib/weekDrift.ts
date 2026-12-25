import type { ScheduleDay, WeekBucket } from "./types";

export type DriftStatus = "on-target" | "ahead" | "behind" | "unscheduled";

export type DriftMetrics = {
  plannedMins: number;
  actualMins: number;
  deltaMins: number;
  /** Bar width, clamped to 0..100. Zero planned minutes never divide by zero. */
  percent: number;
  status: DriftStatus;
  deltaLabel: string;
};

export type TopicMinutes = {
  topic: string;
  mins: number;
};

export type TopicDrift = DriftMetrics & {
  topic: string;
};

export type WeekPlanDriftRow = TopicDrift & {
  focusPlan: string;
};

function cleanMins(value: number): number {
  return Number.isFinite(value) && value > 0 ? Math.trunc(value) : 0;
}

export function normalizeTopic(topic: string): string {
  return topic.trim().toLowerCase();
}

export function computeDrift(plannedMins: number, actualMins: number): DriftMetrics {
  const planned = cleanMins(plannedMins);
  const actual = cleanMins(actualMins);
  const delta = actual - planned;
  const percent =
    planned > 0
      ? Math.max(0, Math.min(100, Math.round((actual / planned) * 100)))
      : actual > 0
        ? 100
        : 0;

  let status: DriftStatus;
  let deltaLabel: string;
  if (planned === 0) {
    if (actual > 0) {
      // Unscheduled work is shown neutrally, not as "ahead" or "behind".
      status = "unscheduled";
      deltaLabel = `+${actual}m`;
    } else {
      status = "on-target";
      deltaLabel = "On target";
    }
  } else if (delta === 0) {
    status = "on-target";
    deltaLabel = "On target";
  } else if (delta > 0) {
    status = "ahead";
    deltaLabel = `+${delta}m`;
  } else {
    status = "behind";
    deltaLabel = `-${Math.abs(delta)}m`;
  }

  return {
    plannedMins: planned,
    actualMins: actual,
    deltaMins: delta,
    percent,
    status,
    deltaLabel,
  };
}

// Merges planned and logged minutes by normalized topic so case and surrounding
// whitespace differences do not drop logged minutes. Planned topics come first;
// logged-only topics follow in first-seen order.
export function buildTopicDrift(planned: TopicMinutes[], logged: TopicMinutes[]): TopicDrift[] {
  const order: string[] = [];
  const labels = new Map<string, string>();
  const plannedByKey = new Map<string, number>();
  const actualByKey = new Map<string, number>();

  const add = (map: Map<string, number>, topic: string, mins: number) => {
    const key = normalizeTopic(topic);
    if (!key) return;
    if (!labels.has(key)) {
      labels.set(key, topic.trim());
      order.push(key);
    }
    map.set(key, (map.get(key) ?? 0) + cleanMins(mins));
  };

  for (const entry of planned) add(plannedByKey, entry.topic, entry.mins);
  for (const entry of logged) add(actualByKey, entry.topic, entry.mins);

  return order.map((key) => ({
    topic: labels.get(key) ?? key,
    ...computeDrift(plannedByKey.get(key) ?? 0, actualByKey.get(key) ?? 0),
  }));
}

export function weekPlanDrift(schedule: ScheduleDay[], week: WeekBucket[]): WeekPlanDriftRow[] {
  const focusByKey = new Map<string, string>();
  for (const day of schedule) {
    const key = normalizeTopic(day.category);
    if (!key) continue;
    const plan = day.focusPlan.trim();
    if (plan && !focusByKey.has(key)) focusByKey.set(key, plan);
  }

  return buildTopicDrift(
    schedule.map((day) => ({ topic: day.category, mins: day.blockMins })),
    week.map((bucket) => ({ topic: bucket.category, mins: bucket.actualMins }))
  ).map((row) => ({
    ...row,
    focusPlan: focusByKey.get(normalizeTopic(row.topic)) ?? "",
  }));
}
