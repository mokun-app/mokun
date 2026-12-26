/**
 * One identifier as the languages of the symbol index spell it: letters,
 * digits, `_` and `$`, with a private or verbatim lead (`#`, `@`), a
 * predicate or bang tail (`?`, `!`) or escaping backticks.
 */
const IDENTIFIER_NAME_RE =
  /^(?:[#@]?[\p{ID_Start}$_][\p{ID_Continue}$\u200c\u200d]*[?!]?|`[\p{ID_Start}_][\p{ID_Continue}]*`)$/u;

export function isIdentifierName(name: string): boolean {
  return IDENTIFIER_NAME_RE.test(name);
}
