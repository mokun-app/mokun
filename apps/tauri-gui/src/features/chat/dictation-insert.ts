/** Where dictated text goes in the draft: at the caret (or over the selection), set off by a space from the words around it. */

export interface DictationInsert {
  value: string;
  /** The caret after the inserted text. */
  caret: number;
}

export function insertDictation(
  draft: string,
  text: string,
  selectionStart: number,
  selectionEnd: number
): DictationInsert {
  const start = Math.max(0, Math.min(selectionStart, draft.length));
  const end = Math.max(start, Math.min(selectionEnd, draft.length));
  const before = draft.slice(0, start);
  const after = draft.slice(end);
  const lead = before !== "" && !/\s$/u.test(before) ? " " : "";
  const trail = after !== "" && !/^\s/u.test(after) ? " " : "";
  const inserted = `${lead}${text}${trail}`;
  return {
    value: `${before}${inserted}${after}`,
    caret: before.length + lead.length + text.length
  };
}
