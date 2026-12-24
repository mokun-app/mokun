/** Tokens that are shell operators/redirections, not package names. */
export function isShellSyntaxToken(token: string): boolean {
  const t = token.trim();
  if (!t) return true;
  if (/^[|&;]+$/.test(t)) return true;
  if (t === "&" || t === "|") return true;
  // 2>&1, >&1, 2>/dev/null
  if (/^\d*>&/.test(t)) return true;
  // 2>, 2>>, >file, >>file
  if (/^\d*>>?/.test(t)) return true;
  if (/^<<?/.test(t)) return true;
  return false;
}
