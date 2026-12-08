import type { PipelineRow } from "../lib/types";

const META: Record<string, { label: string; tag: string; color: string; text: string }> = {
  applications: { label: "APPLICATIONS DEPLOYED", tag: "OUTBOUND", color: "#00F0FF", text: "text-cyan-300" },
  proposals: { label: "PROPOSALS LAUNCHED", tag: "FREELANCE", color: "#A855F7", text: "text-violet-300" },
  replies: { label: "COMMS / REPLIES LOCKED", tag: "SIGNAL", color: "#00FF9D", text: "text-emerald-300" },
};

type Props = {
  rows: PipelineRow[];
  onStep: (metric: string, delta: number) => void;
  busyKey: string | null;
  emphasis: string | null;
};

export default function PipelineStrip({ rows, onStep, busyKey, emphasis }: Props) {
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
      {rows.map((row, index) => {
        const meta = META[row.metric] ?? {
          label: row.metric.toUpperCase(),
          tag: "PIPELINE",
          color: "#00F0FF",
          text: "text-cyan-300",
        };
        const hit = row.target > 0 && row.count >= row.target;
        const pct = row.target > 0 ? Math.min(100, Math.round((row.count / row.target) * 100)) : 0;
        const radius = 21;
        const circumference = 2 * Math.PI * radius;
        const offset = circumference * (1 - pct / 100);
        const focus = emphasis === row.metric;
        const busy = busyKey !== null;

        return (
          <article
            key={row.metric}
            className={`hud-panel hud-cut-sm reticle-box animate-rise space-y-3 p-4 ${
              focus ? "border-cyan-400/50 shadow-[0_0_28px_-8px_rgba(0,240,255,0.5)]" : ""
            }`}
            style={{ animationDelay: `${60 + index * 55}ms` }}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <span className="border border-white/10 bg-white/5 px-1.5 py-0.5 font-mono text-[9px] font-bold tracking-widest text-slate-300">
                    {meta.tag}
                  </span>
                  <span className="font-mono text-[11px] font-semibold text-slate-400">
                    {meta.label}
                    {focus ? <span className="ml-1 text-[8px] text-cyan-300/80">today</span> : null}
                  </span>
                </div>
                <div className="num mt-2 flex items-baseline gap-2 font-mono">
                  <span className={`text-3xl font-extrabold ${hit ? "text-emerald-300" : "text-white"}`}>
                    {row.count}
                  </span>
                  <span className="text-sm text-slate-500">/ {row.target} TARGET</span>
                </div>
              </div>

              <div className="relative flex h-12 w-12 shrink-0 items-center justify-center">
                <svg className="h-12 w-12 -rotate-90" viewBox="0 0 50 50">
                  <circle cx="25" cy="25" r={radius} stroke="rgba(255,255,255,0.08)" strokeWidth="3.5" fill="none" />
                  <circle
                    cx="25"
                    cy="25"
                    r={radius}
                    stroke={meta.color}
                    strokeWidth="3.5"
                    fill="none"
                    strokeDasharray={circumference}
                    strokeDashoffset={offset}
                    className="transition-all duration-300"
                  />
                </svg>
                <span className="num absolute font-mono text-[10px] font-bold text-white">{pct}%</span>
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-white/10 pt-2">
              <span className={`font-mono text-[11px] ${hit ? "text-emerald-300" : meta.text}`}>
                {hit ? "★ OVERDRIVE TARGET HIT" : `${Math.max(0, row.target - row.count)} TO MILESTONE`}
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  className="btn-step"
                  disabled={busy}
                  onClick={() => onStep(row.metric, -1)}
                  aria-label={`Decrease ${meta.label}`}
                >
                  -1
                </button>
                <button
                  type="button"
                  className="btn-step border-cyan-400/35 bg-cyan-400/10 font-bold text-cyan-200 hover:border-cyan-400/60 hover:bg-cyan-400/20"
                  disabled={busy}
                  onClick={() => onStep(row.metric, 1)}
                  aria-label={`Increase ${meta.label}`}
                >
                  +1
                </button>
                <button
                  type="button"
                  className="btn-step border-cyan-400/50 bg-cyan-400/15 font-bold text-cyan-300 hover:border-cyan-400/70 hover:bg-cyan-400/30"
                  disabled={busy}
                  onClick={() => onStep(row.metric, 5)}
                  aria-label={`Increase ${meta.label} by five`}
                >
                  +5
                </button>
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}
