import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import type { Toast as ToastType } from "../lib/types";
import { clampDimensions, parseSize, sizeChanged } from "../lib/resize";

export function Panel({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`hud-panel ${className}`}>{children}</section>;
}

function readSize(id: string): { w: number; h: number | null } | null {
  return parseSize(localStorage.getItem(`vantage.size.${id}`));
}

// Keeps a panel inside the box its layout gives it, so a drag can never push it
// over the panel beside it.
function clampTo(el: HTMLElement, w: number, h: number | null): { w: number; h: number | null } {
  const parent = el.parentElement ?? document.body;
  const rect = el.getBoundingClientRect();
  const bounds = parent.getBoundingClientRect();
  const availW = Math.floor(bounds.right - rect.left);
  if (h === null) return clampDimensions(w, null, availW, 0);
  const availH = Math.floor(bounds.bottom - rect.top);
  return clampDimensions(w, h, availW, availH);
}

// The glass panel itself, resizable by its bottom-right corner. The size is kept
// in localStorage, and a double-click on the grip restores the default layout.
export function ResizablePanel({
  id,
  className = "",
  vertical = true,
  children,
}: {
  id: string;
  className?: string;
  vertical?: boolean;
  children: ReactNode;
}) {
  const [size, setSize] = useState<{ w: number; h: number | null } | null>(() => readSize(id));
  const [dragging, setDragging] = useState(false);
  const start = useRef<{ x: number; y: number; w: number; h: number } | null>(null);
  const box = useRef<HTMLDivElement | null>(null);

  function begin(e: ReactPointerEvent<HTMLDivElement>) {
    const el = box.current;
    if (!el) return;
    e.preventDefault();
    const rect = el.getBoundingClientRect();
    start.current = { x: e.clientX, y: e.clientY, w: rect.width, h: rect.height };
    setDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function move(e: ReactPointerEvent<HTMLDivElement>) {
    const anchor = start.current;
    const el = box.current;
    if (!anchor || !el) return;
    const newW = Math.round(anchor.w + e.clientX - anchor.x);
    if (vertical) {
      const newH = Math.round(anchor.h + e.clientY - anchor.y);
      setSize(clampTo(el, newW, newH));
    } else {
      setSize(clampTo(el, newW, null));
    }
  }

  function end(e: ReactPointerEvent<HTMLDivElement>) {
    if (!start.current) return;
    start.current = null;
    setDragging(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setSize((next) => {
      if (next) localStorage.setItem(`vantage.size.${id}`, JSON.stringify(next));
      return next;
    });
  }

  function reset() {
    localStorage.removeItem(`vantage.size.${id}`);
    setSize(null);
  }

  // A size saved on a wider window must not spill over when the window shrinks.
  const sized = size !== null;
  useEffect(() => {
    if (!sized) return;
    const el = box.current;
    if (!el) return;
    const fit = () =>
      setSize((current) => {
        if (!current) return current;
        const h = vertical ? current.h : null;
        const next = clampTo(el, current.w, h);
        if (sizeChanged(current, next)) {
          localStorage.setItem(`vantage.size.${id}`, JSON.stringify(next));
        }
        return next.w === current.w && next.h === current.h ? current : next;
      });
    fit();
    window.addEventListener("resize", fit);
    const observer = new ResizeObserver(fit);
    if (el.parentElement) observer.observe(el.parentElement);
    return () => {
      window.removeEventListener("resize", fit);
      observer.disconnect();
    };
  }, [sized, vertical, id]);

  const style: CSSProperties | undefined = size
    ? vertical
      ? { width: size.w, height: size.h ?? undefined, flex: "0 0 auto" }
      : { width: size.w }
    : undefined;

  // A fixed height turns the panel into its own scroll area instead of clipping
  // its content, so every row stays reachable.
  const scrolling = size !== null && vertical && size.h !== null;

  return (
    <div
      ref={box}
      style={style}
      className={`group/resize relative min-w-0 ${dragging ? "select-none" : ""}`}
    >
      <Panel className={`${className} ${scrolling ? "h-full overflow-y-auto" : ""}`}>{children}</Panel>
      <div
        role="separator"
        aria-label="Resize panel"
        title="Drag to resize · double-click to reset"
        onPointerDown={begin}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
        onDoubleClick={reset}
        className={`absolute bottom-1 right-1 z-20 flex h-4 w-4 touch-none items-center justify-center border transition ${
          vertical ? "cursor-nwse-resize" : "cursor-ew-resize"
        } ${
          dragging
            ? "border-cyan-400/60 bg-cyan-400/20 text-cyan-200 opacity-100"
            : "border-white/10 bg-black/70 text-slate-500 opacity-0 hover:border-cyan-400/50 hover:text-cyan-300 group-hover/resize:opacity-100"
        }`}
      >
        <svg viewBox="0 0 16 16" className="h-3 w-3" aria-hidden="true">
          <path d="M15 6L6 15M15 11L11 15" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" fill="none" />
        </svg>
      </div>
    </div>
  );
}

export function SectionLabel({ children }: { children: ReactNode }) {
  return (
    <p className="font-display text-[10px] font-bold uppercase tracking-[0.18em] text-cyan-300/80">{children}</p>
  );
}

export function ProgressBar({ value, max, done }: { value: number; max: number; done: boolean }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div className="relative h-3.5 w-full overflow-hidden border border-white/10 bg-black/90 p-0.5">
      <div
        className={`relative h-full transition-[width] duration-500 ease-out ${
          done
            ? "bg-gradient-to-r from-emerald-500 via-emerald-400 to-emerald-300"
            : "bg-gradient-to-r from-cyan-500 via-cyan-400 to-violet-500"
        }`}
        style={{ width: `${pct}%`, boxShadow: done ? "0 0 12px #00ff9d" : "0 0 12px #00f0ff" }}
      >
        <span
          className="absolute inset-y-0 -left-full w-1/2 bg-gradient-to-r from-transparent via-white/40 to-transparent"
          style={{ animation: pct > 0 ? "shimmer 2.8s ease-in-out infinite" : undefined }}
        />
      </div>
    </div>
  );
}

export function Toasts({ toasts }: { toasts: ToastType[] }) {
  return (
    <div className="pointer-events-none fixed bottom-5 right-5 z-[80] flex flex-col items-end gap-2">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`hud-cut-sm animate-rise border px-4 py-2.5 font-mono text-xs shadow-2xl ${
            t.tone === "ok"
              ? "border-emerald-400/50 bg-cyber-panel/95 text-emerald-200"
              : "border-rose-400/50 bg-cyber-panel/95 text-rose-200"
          }`}
        >
          {"// "}
          {t.message}
        </div>
      ))}
    </div>
  );
}

export type Floater = { id: number; amount: number; x: number; y: number; color: string };

export function Floaters({ items }: { items: Floater[] }) {
  return (
    <>
      {items.map((item) => (
        <div
          key={item.id}
          className="xp-floater text-sm sm:text-base"
          style={{
            left: Math.min(window.innerWidth - 110, Math.max(20, item.x - 35)),
            top: Math.max(20, item.y - 20),
            color: item.color,
          }}
        >
          +{item.amount} XP
        </div>
      ))}
    </>
  );
}

export function EmptyState({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-1 border border-dashed border-white/15 bg-black/50 px-4 py-8 text-center font-mono text-[12px] text-slate-500">
      {children}
    </div>
  );
}
