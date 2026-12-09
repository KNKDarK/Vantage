const PBKDF2_ITERATIONS = 210_000;
const PIN_CONTEXT = new TextEncoder().encode("vantage-local-vault-pin-v1");

function bufferSource(bytes: Uint8Array): ArrayBuffer {
  return bytes.slice().buffer as ArrayBuffer;
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function fromHex(value: string): Uint8Array | null {
  if (!/^(?:[0-9a-f]{2})+$/i.test(value)) return null;
  return Uint8Array.from(value.match(/.{2}/g) ?? [], (part) => Number.parseInt(part, 16));
}

async function derivePinKey(pin: string, salt: Uint8Array): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: bufferSource(salt), iterations: PBKDF2_ITERATIONS, hash: "SHA-256" },
    material,
    { name: "HMAC", hash: "SHA-256", length: 256 },
    false,
    ["sign", "verify"]
  );
}

export async function createPinVerifier(pin: string): Promise<{ salt: string; verifier: string }> {
  if (pin.length < 4 || pin.length > 64) throw new Error("Use a PIN or passcode between 4 and 64 characters.");
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await derivePinKey(pin, salt);
  const signature = await crypto.subtle.sign("HMAC", key, bufferSource(PIN_CONTEXT));
  return { salt: toHex(salt), verifier: toHex(new Uint8Array(signature)) };
}

export async function verifyPin(pin: string, saltHex: string, verifierHex: string): Promise<boolean> {
  const salt = fromHex(saltHex);
  const verifier = fromHex(verifierHex);
  if (pin.length < 4 || pin.length > 64 || !salt || salt.length !== 16 || !verifier || verifier.length !== 32) {
    return false;
  }
  try {
    const key = await derivePinKey(pin, salt);
    return crypto.subtle.verify("HMAC", key, bufferSource(verifier), bufferSource(PIN_CONTEXT));
  } catch {
    return false;
  }
}
