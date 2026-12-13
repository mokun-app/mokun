/** Provider token shapes that identify a credential by their value alone. */
const KNOWN_CREDENTIAL_RES: readonly RegExp[] = [
  /^sk-[A-Za-z0-9_-]{20,}$/,
  /^gh[pousr]_[A-Za-z0-9]{30,}$/,
  /^github_pat_[A-Za-z0-9_]{40,}$/,
  /^(?:AKIA|ASIA)[0-9A-Z]{16}$/,
  /^xox[abprs]-[A-Za-z0-9-]{10,}$/,
  /^eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}$/
];

const PEM_PRIVATE_KEY_RE = /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/;
const OPAQUE_TOKEN_RE = /^[A-Za-z0-9+=_-]{20,}$/;
// The body alternatives are disjoint (an escape pair, or one non-backslash), so a
// run of backslashes without a closing quote has exactly one reading.
const QUOTED_STRING_RE = /(["'`])((?:\\.|(?!\1)[^\\])*)\1/g;
const SECRET_NAME_ASSIGN_RE =
  /(?:password|secret|api[_-]?key|token|private[_-]?key)["']?\s*[:=]\s*(["'])([^"'\n]*)\1/gi;

/**
 * Bits per character above which an opaque, separator-free string mixing
 * letters and digits reads as generated key material rather than a word or a
 * snake_case identifier.
 * @provenance prior
 */
const OPAQUE_SECRET_MIN_ENTROPY = 3.5;

function shannonBitsPerChar(text: string): number {
  const counts = new Map<string, number>();
  for (const char of text) counts.set(char, (counts.get(char) ?? 0) + 1);
  let bits = 0;
  for (const count of counts.values()) {
    const p = count / text.length;
    bits -= p * Math.log2(p);
  }
  return bits;
}

function isOpaqueHighEntropy(value: string): boolean {
  if (!OPAQUE_TOKEN_RE.test(value)) return false;
  const classes = [/[a-z]/, /[A-Z]/, /[0-9]/].filter((re) => re.test(value)).length;
  return (
    classes >= 2 && /[0-9]/.test(value) && shannonBitsPerChar(value) >= OPAQUE_SECRET_MIN_ENTROPY
  );
}

/** True when the value itself is a known credential shape (name-independent). */
export function isKnownCredentialValue(value: string): boolean {
  return PEM_PRIVATE_KEY_RE.test(value) || KNOWN_CREDENTIAL_RES.some((re) => re.test(value));
}

/**
 * A source line that holds a credential: a string literal of a known token
 * shape, or a string assigned to a secret-named key that is opaque,
 * high-entropy key material. A name alone proves nothing — labels, token
 * names and placeholders under such a key are not reported.
 */
export function lineHoldsCredential(valueLine: string): boolean {
  for (const match of valueLine.matchAll(QUOTED_STRING_RE)) {
    if (isKnownCredentialValue(match[2] ?? "")) return true;
  }
  for (const match of valueLine.matchAll(SECRET_NAME_ASSIGN_RE)) {
    if (isOpaqueHighEntropy(match[2] ?? "")) return true;
  }
  return false;
}
