// The value sent to the backend. An empty string is intentional: the backend
// uses COALESCE, so "" overwrites an old reason while null would keep it.
export function blockerToSend(draft: string): string {
  return draft.trim();
}

// Whether saving would be a no-op (draft equals the stored reason).
export function blockerUnchanged(draft: string, current: string | null): boolean {
  return draft.trim() === (current ?? "");
}
