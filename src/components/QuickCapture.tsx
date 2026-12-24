import { useEffect, useRef, useState } from "react";
import { api, errorText } from "../lib/api";
import type { Dashboard, TodoItem } from "../lib/types";
import { Spinner } from "./icons";

type Props = {
  onClose: () => void;
  notify: (message: string, tone: "ok" | "err") => void;
  onTodoSaved: (todos: TodoItem[]) => void;
  onNoteSaved: (dashboard: Dashboard) => void;
};

export default function QuickCapture({ onClose, notify, onTodoSaved, onNoteSaved }: Props) {
  const [kind, setKind] = useState<"todo" | "note">("todo");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function save() {
    const trimmed = text.trim();
    if (!trimmed) {
      notify("Write something before saving.", "err");
      return;
    }
    setBusy(true);
    let saved = false;
    try {
      if (kind === "todo") {
        const id = globalThis.crypto?.randomUUID?.() ?? `quick-${Date.now()}`;
        const rows = await api.addTodo(id, trimmed, "med", Date.now());
        onTodoSaved(rows);
        notify("Todo captured.", "ok");
      } else {
        const dashboard = await api.addNote(trimmed.slice(0, 80), trimmed, null);
        onNoteSaved(dashboard);
        notify("Note captured.", "ok");
      }
      saved = true;
    } catch (err) {
      notify(errorText(err), "err");
    } finally {
      setBusy(false);
    }
    if (saved) onClose();
  }

  return (
    <div
      data-hud-modal="open"
      className="animate-fade fixed inset-0 z-50 flex items-start justify-center bg-[#04060a]/75 p-6 pt-24 backdrop-blur-md"
      onClick={onClose}
    >
      <div className="hud-panel hud-cut w-full max-w-lg p-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2">
          <div className="flex items-center gap-1.5">
            {(["todo", "note"] as const).map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setKind(option)}
                className={`cursor-pointer border px-2.5 py-1 font-display text-[11px] font-bold uppercase tracking-wider transition ${
                  kind === option
                    ? "border-cyan-400/50 bg-cyan-400/20 text-cyan-200"
                    : "border-white/10 bg-black/50 text-slate-400 hover:text-white"
                }`}
              >
                {option === "todo" ? "TODO" : "NOTE"}
              </button>
            ))}
          </div>
          <span className="font-mono text-[10px] text-slate-500">Enter to save · Esc to close</span>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
          className="mt-3 flex items-center gap-2"
        >
          <input
            ref={inputRef}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={kind === "todo" ? "Capture a todo…" : "Capture a note or blocker…"}
            className="field flex-1 font-mono text-xs"
          />
          <button type="submit" disabled={busy} className="btn btn-accent">
            {busy ? <Spinner /> : null}
            Save
          </button>
        </form>
      </div>
    </div>
  );
}
