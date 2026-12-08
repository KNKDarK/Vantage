export function usd(value: number): string {
  return value.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function inr(value: number): string {
  return value.toLocaleString("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  });
}

export function mins(value: number): string {
  if (value >= 60) {
    const h = Math.floor(value / 60);
    const m = value % 60;
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
  }
  return `${value}m`;
}

export function parseTs(ts: string | null): Date | null {
  if (!ts) return null;
  const parsed = new Date(ts.replace(" ", "T"));
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function isValidTimezone(tz: string): boolean {
  if (!tz || tz === "local") return true;
  try {
    new Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function formatInTimezone(
  date: Date,
  options: Intl.DateTimeFormatOptions,
  timezone?: string
): string {
  const tz = timezone && timezone !== "local" && isValidTimezone(timezone) ? timezone : undefined;
  return date.toLocaleDateString(undefined, tz ? { ...options, timeZone: tz } : options);
}

export function relTime(ts: string | null, timezone?: string): string {
  const date = parseTs(ts);
  if (!date) return "never";
  const diffSecs = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSecs < 45) return "just now";
  if (diffSecs < 3600) return `${Math.floor(diffSecs / 60)}m ago`;
  if (diffSecs < 86400) return `${Math.floor(diffSecs / 3600)}h ago`;
  if (diffSecs < 86400 * 7) return `${Math.floor(diffSecs / 86400)}d ago`;
  return formatInTimezone(date, { month: "short", day: "numeric" }, timezone);
}

export function longDate(iso: string, timezone?: string): string {
  const date = parseTs(`${iso} 00:00:00`);
  if (!date) return iso;
  return formatInTimezone(
    date,
    {
      weekday: "long",
      month: "long",
      day: "numeric",
    },
    timezone
  );
}

export function titleCase(id: string): string {
  return id.length <= 1 ? id.toUpperCase() : id[0].toUpperCase() + id.slice(1);
}

export function mmss(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}
