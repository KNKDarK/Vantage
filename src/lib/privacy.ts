export const PRIVACY_KEY = "vantage.privacyMask";

export function readPrivacyMask(): boolean {
  try {
    return localStorage.getItem(PRIVACY_KEY) === "1";
  } catch {
    return false;
  }
}

export function writePrivacyMask(on: boolean): void {
  try {
    localStorage.setItem(PRIVACY_KEY, on ? "1" : "0");
  } catch {
    // ignore
  }
}

export function buildRigLabels(platformIds: string[]): Record<string, string> {
  const ids = [...new Set(platformIds.filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const out: Record<string, string> = {};
  ids.forEach((id, i) => {
    out[id] = `RIG-${String(i + 1).padStart(2, "0")}`;
  });
  return out;
}

export function maskRigName(platformId: string, labels: Record<string, string>, enabled: boolean): string {
  if (!enabled || !platformId) return platformId;
  return labels[platformId] ?? "RIG-XX";
}

export function maskUsdText(value: string, enabled: boolean): string {
  if (!enabled) return value;
  return value.replace(/\$\s?[0-9][0-9,]*(\.[0-9]+)?/g, "$0.00");
}

export function maskInrText(value: string, enabled: boolean): string {
  if (!enabled) return value;
  return value.replace(/₹\s?[0-9][0-9,]*(\.[0-9]+)?/g, "₹0");
}

export function maskMoneyText(value: string, enabled: boolean): string {
  if (!enabled) return value;
  return maskInrText(maskUsdText(value, enabled), enabled);
}

export function maskSensitiveText(value: string, labels: Record<string, string>, enabled: boolean): string {
  if (!enabled) return value;
  let out = maskMoneyText(value, true);
  const entries = Object.entries(labels).sort((a, b) => b[0].length - a[0].length);
  for (const [id, label] of entries) {
    const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    out = out.replace(new RegExp(escaped, "gi"), label);
    const titled = id.replace(/[_-]+/g, " ").replace(/\b\w/g, (m) => m.toUpperCase());
    if (titled.toLowerCase() !== id.toLowerCase()) {
      const esc2 = titled.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      out = out.replace(new RegExp(esc2, "g"), label);
    }
  }
  return out;
}
