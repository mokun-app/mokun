// The auth token lets Mokun connect without the connect page asking. It lives in the page storage of the
// extension origin; the service worker never reads it.
const TOKEN_KEY = "auth-token";
const PAIRED_KEY = "paired";

export type TokenStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function generateAuthToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

export function getOrCreateAuthToken(store: TokenStore = localStorage): string {
  let token = store.getItem(TOKEN_KEY);
  if (!token) {
    token = generateAuthToken();
    store.setItem(TOKEN_KEY, token);
  }
  return token;
}

function base64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

function fromBase64Url(text: string): Uint8Array | undefined {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) return undefined;
  const padded = text
    .replaceAll("-", "+")
    .replaceAll("_", "/")
    .padEnd(Math.ceil(text.length / 4) * 4, "=");
  try {
    return Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
  } catch {
    return undefined;
  }
}

// HMAC-SHA256 keyed with the token over the relay URL: the connect URL proves the pairing without
// carrying the token, and a proof for one relay URL is useless for any other.
export async function computeTokenProof(token: string, relayUrl: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(token),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  return base64Url(new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(relayUrl))));
}

// Whether the proof of a connect request is the one that the user's pairing yields for this relay URL.
export async function isValidTokenProof(
  proof: string | undefined,
  relayUrl: string,
  store: TokenStore = localStorage
): Promise<boolean> {
  const given = proof === undefined ? undefined : fromBase64Url(proof);
  if (!given) return false;
  const expected = fromBase64Url(await computeTokenProof(getOrCreateAuthToken(store), relayUrl))!;
  let difference = given.length ^ expected.length;
  for (let i = 0; i < expected.length; i++) difference |= (given[i] ?? 0) ^ expected[i]!;
  return difference === 0;
}

// The user ticked the pairing box on Allow: Mokun now holds the token.
export function markPaired(store: TokenStore = localStorage): void {
  store.setItem(PAIRED_KEY, "true");
}

export function isPaired(store: TokenStore = localStorage): boolean {
  return store.getItem(PAIRED_KEY) === "true";
}

export function unmarkPaired(store: TokenStore = localStorage): void {
  store.removeItem(PAIRED_KEY);
}

// A new token makes the one that Mokun holds invalid, so the connect page asks again.
export function revokePairing(store: TokenStore = localStorage): void {
  store.setItem(TOKEN_KEY, generateAuthToken());
  unmarkPaired(store);
}
