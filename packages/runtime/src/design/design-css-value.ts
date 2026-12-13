/**
 * What a design edit may write as a CSS value (Edit mode, Tweaks): one piece
 * that cannot close the rule or the style element and whose quotes and
 * parentheses close, since an open one would swallow the rest of the block.
 */

const UNSAFE = /[{}<>;\n\r]|\/\*|\*\//;

export function isSafeCssPiece(value: string): boolean {
  return value.trim().length > 0 && !UNSAFE.test(value);
}

export function isBalancedCssValue(value: string): boolean {
  let quote = "";
  let depth = 0;
  for (let i = 0; i < value.length; i += 1) {
    const char = value[i]!;
    if (char === "\\") i += 1;
    else if (quote) quote = char === quote ? "" : quote;
    else if (char === '"' || char === "'") quote = char;
    else if (char === "(") depth += 1;
    else if (char === ")" && --depth < 0) return false;
  }
  return !quote && depth === 0;
}
