export const MIN_W = 200;
export const MIN_H = 88;

// Clamp a requested size to the space the panel's slot actually has. Pure, so the
// clamping math can be tested without a DOM. `h === null` means "auto height"
// (horizontal-only resize).
export function clampDimensions(
  w: number,
  h: number | null,
  availW: number,
  availH: number
): { w: number; h: number | null } {
  const maxW = Math.max(MIN_W, availW);
  const outW = Math.min(Math.max(w, MIN_W), maxW);
  if (h === null) return { w: outW, h: null };
  const maxH = Math.max(MIN_H, availH);
  return { w: outW, h: Math.min(Math.max(h, MIN_H), maxH) };
}

// Parse a saved size from storage. Returns null for missing/invalid data.
// A missing/null height means "auto height" (horizontal-only panel).
export function parseSize(raw: string | null): { w: number; h: number | null } | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { w?: unknown; h?: unknown };
    if (typeof parsed.w !== "number" || !Number.isFinite(parsed.w)) return null;
    let h: number | null = null;
    if (parsed.h !== undefined && parsed.h !== null) {
      if (typeof parsed.h !== "number" || !Number.isFinite(parsed.h)) return null;
      h = parsed.h;
    }
    return { w: parsed.w, h };
  } catch {
    return null;
  }
}

// Whether a clamped result differs from the in-memory size and therefore must be
// persisted (so a stale oversized saved size can never re-expand later).
export function sizeChanged(
  current: { w: number; h: number | null },
  next: { w: number; h: number | null }
): boolean {
  return current.w !== next.w || current.h !== next.h;
}
