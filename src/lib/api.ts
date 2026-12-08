import { invoke } from "@tauri-apps/api/core";
import type { Dashboard, Note, ReviewOutcome, StartupStatus, WeekEvaluation } from "./types";

export const api = {
  startupStatus: () => invoke<StartupStatus>("startup_status"),

  getDashboard: () => invoke<Dashboard>("get_dashboard"),

  bumpPipeline: (metric: string, delta: number) =>
    invoke<Dashboard>("bump_pipeline", { metric, delta }),

  logWork: (platformId: string, mins: number, focusMode: boolean, note: string | null) =>
    invoke<Dashboard>("log_work", { platformId, mins, focusMode, note }),

  recordPayout: (platformId: string, usd: number, inr: number | null) =>
    invoke<Dashboard>("record_payout", { platformId, usd, inr }),

  addNote: (title: string, body: string, platformId: string | null) =>
    invoke<Dashboard>("add_note", { title, body, platformId }),

  updatePlatform: (platformId: string, status: string | null, nextAction: string | null, blocker: string | null = null) =>
    invoke<Dashboard>("update_platform", { platformId, status, nextAction, blocker }),

  updateSchedule: (dayIdx: number, focusPlan: string | null, blockMins: number | null) =>
    invoke<Dashboard>("update_schedule", { dayIdx, focusPlan, blockMins }),

  listNotes: (query: string | null, noteType: string | null, limit = 50) =>
    invoke<Note[]>("list_notes", { query, noteType, limit }),

  runReview: () => invoke<ReviewOutcome>("run_evening_review"),

  evaluateWeek: (reason: string) => invoke<WeekEvaluation>("evaluate_week_reason", { reason }),
};

export function errorText(err: unknown): string {
  if (typeof err === "string") return err;
  if (err instanceof Error) return err.message;
  return String(err);
}
