import { invoke } from "@tauri-apps/api/core";
import type {
  BackupEntry,
  BackupReport,
  ClientState,
  CsvExportReport,
  Dashboard,
  DebriefResult,
  ExportReport,
  GpuStatus,
  LocalStorageMigrationPayload,
  Note,
  OperatorState,
  RestoreReport,
  ReviewOutcome,
  DestructiveConfirmation,
  StartupStatus,
  TodoItem,
  UserPreferences,
  ValidationReport,
  WeekEvaluation,
  EnergyMatrix,
  OperatorGate,
  WorkspaceCurrency,
  WorkspaceSite,
  WorkspaceState,
} from "./types";

export const api = {
  startupStatus: () => invoke<StartupStatus>("startup_status"),

  gpuStatus: () => invoke<GpuStatus>("gpu_status"),

  setGpuChoice: (name: string) => invoke<GpuStatus>("set_gpu_choice", { name }),

  getDashboard: () => invoke<Dashboard>("get_dashboard"),

  bumpPipeline: (metric: string, delta: number) =>
    invoke<Dashboard>("bump_pipeline", { metric, delta }),

  logWork: (platformId: string, mins: number, focusMode: boolean, note: string | null) =>
    invoke<Dashboard>("log_work", { platformId, mins, focusMode, note }),

  recordPayout: (platformId: string, usd: string, inr: string | null) =>
    invoke<Dashboard>("record_payout", { platformId, usd, inr }),

  addNote: (title: string, body: string, platformId: string | null) =>
    invoke<Dashboard>("add_note", { title, body, platformId }),

  updatePlatform: (platformId: string, status: string | null, nextAction: string | null, blocker: string | null = null) =>
    invoke<Dashboard>("update_platform", { platformId, status, nextAction, blocker }),

  updateSchedule: (
    dayIdx: number,
    category: string | null,
    focusPlan: string | null,
    blockMins: number | null
  ) => invoke<Dashboard>("update_schedule", { dayIdx, category, focusPlan, blockMins }),

  listNotes: (query: string | null, noteType: string | null, limit = 50) =>
    invoke<Note[]>("list_notes", { query, noteType, limit }),

  runReview: () => invoke<ReviewOutcome>("run_evening_review"),

  evaluateWeek: (reason: string) => invoke<WeekEvaluation>("evaluate_week_reason", { reason }),

  getClientState: () => invoke<ClientState>("get_client_state"),

  migrateLocalStorage: (payload: LocalStorageMigrationPayload) =>
    invoke<ClientState>("migrate_local_storage", { payload }),

  addTodo: (id: string, text: string, priority: string, createdAt: number) =>
    invoke<TodoItem[]>("add_todo", { id, text, priority, createdAt }),

  toggleTodo: (id: string) => invoke<TodoItem[]>("toggle_todo", { id }),

  deleteTodo: (id: string) => invoke<TodoItem[]>("delete_todo", { id }),

  addXp: (delta: number) => invoke<OperatorState>("add_xp", { delta }),

  registerVisit: (day: string) => invoke<OperatorState>("register_visit", { day }),

  saveDebrief: (reason: string, result: DebriefResult | null) =>
    invoke<OperatorState>("save_debrief", { reason, result }),

  getWorkspace: () => invoke<WorkspaceState>("get_workspace"),

  getOperatorGate: () => invoke<OperatorGate>("get_operator_gate"),

  saveOperatorGate: (profile: OperatorGate, currentPin: string | null = null) =>
    invoke<OperatorGate>("save_operator_gate", { profile, currentPin }),

  issueDestructiveConfirmation: (action: "reset_workspace" | "reset_workspace_data") =>
    invoke<DestructiveConfirmation>("issue_destructive_confirmation", { action }),

  openExternalUrl: (url: string) => invoke<void>("open_external_url", { url }),

  beginWorkspaceSetup: () => invoke<WorkspaceState>("begin_workspace_setup"),

  completeOnboarding: (payload: {
    currency?: string;
    timezone?: string;
    soundEnabled?: boolean;
    theme?: string;
    weekStartDay?: string;
    productivityGoalHours?: number;
    preferredCategories?: string[];
    preferredPlatforms?: string[];
    onboardingCompleted?: boolean;
    focusAreas?: string[];
    sites?: WorkspaceSite[];
    displayName?: string;
    workspaceCurrency?: WorkspaceCurrency;
    weeklyTargetHours?: number;
    energyMatrix?: EnergyMatrix;
  }) => invoke<ClientState>("complete_onboarding", { payload }),

  resetWorkspace: (confirmPhrase: string, confirmationToken: string) =>
    invoke<import("./types").ResetWorkspaceReport>("reset_workspace", { confirmPhrase, confirmationToken }),

  resetWorkspaceData: (keepRigs: boolean, confirmationToken: string) =>
    invoke<Dashboard>("reset_workspace_data", { keepRigs, confirmationToken }),

  updatePreferences: (patch: {
    currency?: string;
    timezone?: string;
    soundEnabled?: boolean;
    theme?: string;
    weekStartDay?: string;
    productivityGoalHours?: number;
    preferredCategories?: string[];
    preferredPlatforms?: string[];
    onboardingCompleted?: boolean;
    displayName?: string;
    language?: string;
    country?: string;
    dateFormat?: string;
    notificationEnabled?: boolean;
    focusSessionMins?: number;
    monthlyEarningsTargetMinor?: number;
  }) => invoke<UserPreferences>("update_preferences", patch),

  validateDatabase: () => invoke<ValidationReport>("validate_database"),

  createBackup: (destPath: string | null = null) =>
    invoke<BackupReport>("create_backup", { destPath }),

  listBackups: () => invoke<BackupEntry[]>("list_backups"),

  restoreBackup: (backupPath: string) =>
    invoke<RestoreReport>("restore_backup", { backupPath }),

  exportJson: (destPath: string | null = null) =>
    invoke<ExportReport>("export_json", { destPath }),

  exportCsv: (destDir: string | null = null) =>
    invoke<CsvExportReport>("export_csv", { destDir }),
};

export function errorText(err: unknown): string {
  if (typeof err === "string") return err;
  if (err instanceof Error) return err.message;
  return String(err);
}
