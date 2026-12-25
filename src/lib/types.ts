export type PipelineRow = {
  metric: string;
  count: number;
  target: number;
};

export type PlatformRate = {
  platformId: string;
  status: string;
  lastCheckedAt: string | null;
  nextAction: string | null;
  blocker: string | null;
  agreedRateCurrency: "USD" | "INR" | null;
  agreedRateAmount: number | null;
  agreedRateUnit: "hr" | "task" | null;
  rateCardNotes: string | null;
  /** Signed % variance vs actual rate, computed by the Rust backend. */
  agreedRateVariancePct: number | null;
  totalMins: number;
  /** Exact integer minor units (USD cents / INR paise) from the Rust IPC. */
  totalUsdCents: number;
  totalInrPaise: number;
  totalNetInrPaise: number;
  usdCentsPerHr: number;
  inrPaisePerHr: number;
  effectiveInrPaisePerHr: number;
  /** Legacy display-only decimal views derived from the integer fields above. */
  totalUsd: number;
  totalInr: number;
  usdPerHr: number;
  inrPerHr: number;
  effectiveInrPerHr: number;
  unbilledMins: number;
};

export type Note = {
  id: number;
  noteType: string;
  source: string;
  platformId: string | null;
  sessionId: number | null;
  title: string;
  bodyMd: string;
  createdAt: string;
};

export type Kpis = {
  /** Exact integer minor units; the UI and exports use these directly. */
  totalUsdCents: number;
  totalInrPaise: number;
  usdCentsPerHr: number;
  inrPaisePerHr: number;
  blendedInrPaisePerHr: number;
  /** Legacy display-only decimal views derived from the integers above. */
  totalUsd: number;
  totalInr: number;
  totalMins: number;
  blendedInrPerHr: number;
  unbilledMins: number;
  activePlatforms: number;
};

export type ScheduleDay = {
  dayIdx: number;
  dayName: string;
  category: string;
  blockMins: number;
  sharePct: number;
  focusPlan: string;
  suggestedPlatforms: string[];
  appTarget: number;
  proposalTarget: number;
};

export type WeekBucket = {
  category: string;
  targetPct: number;
  targetMins: number;
  actualMins: number;
};

export type MonthlyGoal = {
  month: string;
  currency: "USD" | "INR";
  target: number;
  earned: number;
  percentage: number;
  remaining: number;
  goalStreak: number;
};

export type RecurringBill = {
  id: number;
  name: string;
  amount: number;
  currency: "USD" | "INR";
  dueDay: number | null;
  active: boolean;
};

export type PayoutRow = {
  id: number;
  platformId: string | null;
  paidAt: string;
  amountUsdCents: number;
  settledInrPaise: number | null;
  grossAmount: number | null;
  feeAmount: number;
  fxRate: number | null;
  netInr: number | null;
};

export type Dashboard = {
  today: string;
  pipeline: PipelineRow[];
  kpis: Kpis;
  platforms: PlatformRate[];
  notes: Note[];
  digest: Note | null;
  schedule: ScheduleDay[];
  todayIdx: number;
  week: WeekBucket[];
  weeklyTargetHours?: number | null;
  monthlyGoal: MonthlyGoal;
  recurringBills: RecurringBill[];
  payouts: PayoutRow[];
};

export type UpdateCheckStatus = "upToDate" | "updateAvailable" | "error";

export type UpdateCheckResult = {
  status: UpdateCheckStatus;
  currentVersion: string;
  latestVersion: string | null;
  releaseUrl: string | null;
  releaseDate: string | null;
  releaseNotesUrl: string | null;
  message: string | null;
};

export type StartupStatus = {
  dataDir: string;
  databasePath: string;
  schemaVersion: number;
  legacyStatus: "notNeeded" | "migrated" | "alreadyImported" | "conflict" | "failed";
  legacyMessage: string | null;
};

export type GpuCard = {
  name: string;
  memoryMb: number;
};

export type GpuStatus = {
  name: string | null;
  memoryMb: number | null;
  usedMb: number | null;
  layers: number | null;
  note: string;
  chosen: string | null;
  serverPath: string | null;
  modelPath: string | null;
  cards: GpuCard[];
};

export type DestructiveConfirmation = {
  token: string;
  action: string;
  expiresInSecs: number;
};

export type ReviewOutcome = {
  digest: Note;
  startedServer: boolean;
};

export type WeekEvaluation = {
  points: number;
  verdict: string;
  breakdown: string[];
};

export type NoteFilter = "all" | "auto_session" | "auto_digest" | "auto_milestone" | "manual";

export type Toast = { id: number; message: string; tone: "ok" | "err" };

export type TodoItem = {
  id: string;
  text: string;
  done: boolean;
  priority: "low" | "med" | "high";
  createdAt: number;
};

export type DebriefResult = {
  week: string;
  points: number;
  verdict: string;
  breakdown: string[];
};

export type OperatorState = {
  xp: number;
  visitDays: string[];
  debriefReason: string;
  debriefResult: DebriefResult | null;
  localstorageMigrated: boolean;
};

export type UserPreferences = {
  currency: "USD" | "INR";
  timezone: string;
  soundEnabled: boolean;
  theme: string;
  weekStartDay: "mon" | "sun";
  productivityGoalHours: number;
  preferredCategories: string[];
  preferredPlatforms: string[];
  onboardingCompleted: boolean;
  displayName?: string;
  language?: string;
  country?: string;
  dateFormat?: string;
  notificationEnabled?: boolean;
  focusSessionMins?: number;
  monthlyEarningsTargetMinor?: number;
};

export type SiteCategory = "ai-training" | "freelancing" | "jobs" | "bug-bounty" | "learning" | "dev" | "general";
export type SiteRole = "work" | "learn" | "distraction";
export type WorkspaceCurrency = "USD" | "INR" | "EUR";
export type EnergyMatrix = Record<string, number>;
export type WorkspaceSite = {
  id: string;
  name: string;
  url: string;
  category: SiteCategory;
  role: SiteRole;
  board: boolean;
  custom: boolean;
  /** Integer minor units per hour in the workspace currency. */
  targetRateMinor: number;
};
export type WorkspaceState = {
  onboarded: boolean;
  focusAreas: SiteCategory[];
  sites: WorkspaceSite[];
  currency: WorkspaceCurrency;
  weeklyTargetHours: number;
  energyMatrix: EnergyMatrix;
};
export type OperatorGate = {
  displayName: string;
  pinSalt: string | null;
  pinVerifier: string | null;
};

export type ClientState = {
  todos: TodoItem[];
  operator: OperatorState;
  preferences: UserPreferences;
};

export type LocalStorageMigrationPayload = {
  todos?: TodoItem[];
  xp?: number;
  visitDays?: string[];
  currency?: "USD" | "INR";
  soundEnabled?: boolean;
  debriefReason?: string;
  debriefResult?: unknown;
};

export type ResetWorkspaceReport = {
  dataDir: string;
  databasePath: string;
  schemaVersion: number;
  safetyBackup?: string | null;
};

export type TableCount = {
  table: string;
  count: number;
};

export type ValidationReport = {
  valid: boolean;
  integrity: string;
  schemaVersion: number;
  tableCounts: TableCount[];
  message: string;
};

export type BackupReport = {
  path: string;
  sizeBytes: number;
  schemaVersion: number;
  tableCounts: TableCount[];
};

export type BackupEntry = {
  name: string;
  path: string;
  sizeBytes: number;
  modifiedEpochSecs: number;
};

export type RestoreReport = {
  restoredFrom: string;
  safetyBackup: string | null;
  schemaVersion: number;
  tableCounts: TableCount[];
};

export type AiPrompts = {
  eveningDigestPrompt: string;
  weeklyDebriefPrompt: string;
  defaultEveningDigestPrompt: string;
  defaultWeeklyDebriefPrompt: string;
};

export type ExportReport = {
  format: string;
  path: string;
  recordCount: number;
};

export type CsvExportReport = {
  directory: string;
  files: string[];
  totalRows: number;
};

export type ExportPreferences = {
  id: number;
  currency: "USD" | "INR";
  timezone: string;
  soundEnabled: boolean;
  updatedAt: string;
  theme: string;
  weekStartDay: "mon" | "sun";
  productivityGoalHours: number;
  preferredCategories: string[];
  preferredPlatforms: string[];
  onboardingCompleted: boolean;
  displayName: string;
  language: string;
  country: string;
  dateFormat: string;
  notificationEnabled: boolean;
  focusSessionMins: number;
  monthlyEarningsTargetMinor: number;
  operatorPinSalt: string | null;
  operatorPinVerifier: string | null;
};

export type ExportOperatorState = {
  xp: number;
  visitDays: string[];
  debriefReason: string;
  debriefResult: unknown | null;
  localstorageMigrated: boolean;
  updatedAt: string;
};

export type ExportWorkspaceProfile = {
  id: number;
  focusAreas: string[];
  onboardedAt: string | null;
  updatedAt: string;
  currency: WorkspaceCurrency;
  weeklyTargetHours: number;
  energyMatrix: EnergyMatrix;
};

export type ExportWorkspaceSite = {
  id: string;
  name: string;
  url: string;
  category: string;
  role: string;
  board: boolean;
  custom: boolean;
  createdAt: string;
  targetRateMinor: number;
};

export type ExportAppMeta = { key: string; value: string };

export type ExportPlatform = {
  id: string;
  status: string;
  lastCheckedAt: string | null;
  nextAction: string | null;
  blocker: string | null;
};

export type ExportWorkSession = {
  id: number;
  platformId: string | null;
  startedAt: string;
  durationMins: number;
  focusMode: boolean;
  notes: string | null;
};

export type ExportPayout = {
  id: number;
  platformId: string | null;
  paidAt: string;
  amountUsdCents: number;
  settledInrPaise: number | null;
  grossAmount: number | null;
  feeAmount: number;
  fxRate: number | null;
  netInr: number | null;
};

export type ExportPipelineLog = {
  logDate: string;
  metric: string;
  count: number;
};

export type ExportDailyTarget = {
  metric: string;
  target: number;
};

export type JsonExportDocument = {
  app: "Vantage";
  schemaVersion: 2;
  exportedAt: string;
  preferences: ExportPreferences | null;
  operatorState: ExportOperatorState | null;
  workspaceProfile: ExportWorkspaceProfile | null;
  workspaceSites: ExportWorkspaceSite[];
  appMeta: ExportAppMeta[];
  platforms: ExportPlatform[];
  workSessions: ExportWorkSession[];
  payouts: ExportPayout[];
  pipelineLogs: ExportPipelineLog[];
  dailyTargets: ExportDailyTarget[];
  weeklySchedule: ScheduleDay[];
  notes: Note[];
  todos: TodoItem[];
};
