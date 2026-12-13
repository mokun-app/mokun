/**
 * SQL LIKE pattern escaping.
 *
 * A topic label like "auth_module_location" contains `_`, which LIKE treats
 * as a single-char wildcard — the naive `%${topic}%` wrap widened the
 * duplicate scan and the LIKE fallback to over-broad matches. Callers that
 * embed user/model-provided text into a LIKE pattern must escape through
 * this helper and declare `ESCAPE '\'` on the clause.
 */
export function escapeLikePattern(text: string): string {
  return text.replace(/[\\%_]/g, (char) => `\\${char}`);
}
