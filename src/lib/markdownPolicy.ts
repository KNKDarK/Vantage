// Pure link policy for rendered Markdown. Only http: and https: links are
// allowed. Everything else is rejected so a note cannot inject javascript:,
// data:, file:, vbscript:, or any other scheme into the WebView.
export function safeMarkdownUrl(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const text = raw.trim();
  if (!text) return null;
  // Strip ASCII control characters and whitespace that browsers ignore inside
  // a URL scheme (for example "java\nscript:alert(1)").
  let compact = "";
  for (const char of text) {
    const code = char.charCodeAt(0);
    if (code <= 0x20 || code === 0x7f) continue;
    compact += char;
  }
  if (!compact || compact.length > 2048) return null;
  let parsed: URL;
  try {
    parsed = new URL(compact);
  } catch {
    // Relative links, protocol-relative links, and malformed URLs are blocked.
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  if (parsed.username || parsed.password) return null;
  if (!parsed.hostname) return null;
  return parsed.href;
}

export function isAllowedMarkdownUrl(raw: string | null | undefined): boolean {
  return safeMarkdownUrl(raw) !== null;
}
