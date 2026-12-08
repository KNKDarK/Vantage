import { useEffect, useState, type MouseEvent as ReactMouseEvent } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";

// The window is frameless, so this bar replaces the OS chrome: dragging it moves
// the window, and the controls on the right minimize, maximize and close it.
// Outside the desktop shell (plain browser preview) the controls are inert.
function tauriWindow() {
  if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) return null;
  try {
    return getCurrentWindow();
  } catch {
    return null;
  }
}

function act(fn: (win: NonNullable<ReturnType<typeof tauriWindow>>) => Promise<unknown>) {
  const win = tauriWindow();
  if (!win) return;
  void fn(win).catch(() => {});
}

const CONTROL = "group flex h-full w-11 items-center justify-center outline-none transition";

export default function TitleBar() {
  const [maximized, setMaximized] = useState(false);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Keep the maximize/restore glyph in step with Win+Arrow snapping as well as
  // with our own button.
  useEffect(() => {
    const win = tauriWindow();
    if (!win) return;
    let alive = true;
    let unlisten: (() => void) | undefined;
    const sync = () => {
      void win
        .isMaximized()
        .then((value) => {
          if (alive) setMaximized(value);
        })
        .catch(() => {});
    };
    sync();
    void win
      .onResized(sync)
      .then((fn) => {
        if (alive) unlisten = fn;
        else fn();
      })
      .catch(() => {});
    return () => {
      alive = false;
      unlisten?.();
    };
  }, []);

  function onDragStart(e: ReactMouseEvent<HTMLElement>) {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest("[data-no-drag]")) return;
    const win = tauriWindow();
    if (!win) return;
    if (e.detail === 2) {
      void win.toggleMaximize().catch(() => {});
      return;
    }
    void win.startDragging().catch(() => {});
  }

  return (
    <header
      onMouseDown={onDragStart}
      className="relative z-40 flex h-9 shrink-0 select-none items-center gap-3 border-b border-cyan-500/25 bg-[#05080e] shadow-[0_1px_0_rgba(0,240,255,0.12)]"
    >
      <div className="pointer-events-none flex items-center gap-2 pl-3">
        <span className="h-1.5 w-1.5 rotate-45 bg-cyan-400 shadow-[0_0_8px_#00f0ff]" />
        <span className="font-display text-[11px] font-bold uppercase tracking-[0.28em] text-slate-100">
          Vantage
        </span>
        <span className="font-mono text-[9px] uppercase tracking-[0.2em] text-cyan-400/70">
          {"//"} Overdrive
        </span>
      </div>

      <div className="h-full flex-1" />

      <div className="pointer-events-none hidden items-center gap-2 font-mono text-[10px] text-slate-500 sm:flex">
        <span className="num text-slate-400">{now.toLocaleTimeString("en-GB", { hour12: false })}</span>
        <span className="text-cyan-500/40">|</span>
        <span className="uppercase">{now.toLocaleDateString("en-GB", { day: "2-digit", month: "short" })}</span>
      </div>

      <div data-no-drag className="ml-2 flex h-full items-stretch border-l border-white/5">
        <button
          type="button"
          aria-label="Minimize"
          title="Minimize"
          onClick={() => act((win) => win.minimize())}
          className={`${CONTROL} text-slate-400 hover:bg-white/10 hover:text-cyan-200`}
        >
          <svg viewBox="0 0 12 12" className="h-3 w-3" aria-hidden="true">
            <path d="M2 6h8" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" fill="none" />
          </svg>
        </button>

        <button
          type="button"
          aria-label={maximized ? "Restore" : "Maximize"}
          title={maximized ? "Restore" : "Maximize"}
          onClick={() => act((win) => win.toggleMaximize())}
          className={`${CONTROL} text-slate-400 hover:bg-white/10 hover:text-cyan-200`}
        >
          {maximized ? (
            <svg viewBox="0 0 12 12" className="h-3 w-3" aria-hidden="true">
              <rect x="2" y="3.5" width="6" height="6" stroke="currentColor" strokeWidth="1.1" fill="none" />
              <path d="M4 3.5V2h6v6H8.5" stroke="currentColor" strokeWidth="1.1" fill="none" />
            </svg>
          ) : (
            <svg viewBox="0 0 12 12" className="h-3 w-3" aria-hidden="true">
              <rect x="2" y="2" width="8" height="8" stroke="currentColor" strokeWidth="1.1" fill="none" />
            </svg>
          )}
        </button>

        <button
          type="button"
          aria-label="Close Vantage"
          title="Close"
          onClick={() => act((win) => win.close())}
          className={`${CONTROL} text-slate-400 hover:bg-rose-500/90 hover:text-white`}
        >
          <svg viewBox="0 0 12 12" className="h-3 w-3" aria-hidden="true">
            <path d="M2.5 2.5l7 7M9.5 2.5l-7 7" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" fill="none" />
          </svg>
        </button>
      </div>
    </header>
  );
}
