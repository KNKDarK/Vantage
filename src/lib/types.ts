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
  totalMins: number;
  totalUsd: number;
  totalInr: number;
  usdPerHr: number;
  inrPerHr: number;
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
};

export type StartupStatus = {
  dataDir: string;
  databasePath: string;
  schemaVersion: number;
  legacyStatus: "notNeeded" | "migrated" | "alreadyImported" | "conflict" | "failed";
  legacyMessage: string | null;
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
