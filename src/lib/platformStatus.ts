export const STATUSES = ["active", "assessment", "pending", "dormant"] as const;

export const STATUS_STYLE: Record<string, string> = {
  active: "text-emerald-300 border-emerald-400/25 bg-emerald-400/[0.09]",
  assessment: "text-amber-300 border-amber-400/25 bg-amber-400/[0.09]",
  pending: "text-slate-300 border-slate-400/20 bg-slate-400/[0.08]",
  dormant: "text-slate-500 border-white/10 bg-white/[0.03]",
};

export const DOT_STYLE: Record<string, string> = {
  active: "bg-emerald-400",
  assessment: "bg-amber-400",
  pending: "bg-slate-500",
  dormant: "bg-slate-600",
};
