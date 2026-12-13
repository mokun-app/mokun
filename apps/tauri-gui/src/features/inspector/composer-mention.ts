/**
 * "Mention in chat": writes `@<relative path> ` at the end of the chat composer's draft and puts
 * the caret there. The composer is a controlled field, so the text goes in through the field's
 * own value setter and an `input` event — the draft state follows like for typing.
 */

import { focusComposer } from "../shell/document-commands.js";

const COMPOSER_FIELD = 'textarea[aria-label="Message"]';

/** The draft with the mention appended, separated from earlier text by one space. */
export function draftWithMention(draft: string, relativePath: string): string {
  const separator = draft.length === 0 || /\s$/u.test(draft) ? "" : " ";
  return `${draft}${separator}@${relativePath} `;
}

/** Appends the mention to the shown composer; false when there is none to take it. */
export function mentionInComposer(relativePath: string, doc: Document = document): boolean {
  const field = doc.querySelector<HTMLTextAreaElement>(COMPOSER_FIELD);
  if (!field || field.disabled) return false;
  const text = draftWithMention(field.value, relativePath);
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
  setter?.call(field, text);
  field.dispatchEvent(new Event("input", { bubbles: true }));
  focusComposer(doc);
  field.setSelectionRange(text.length, text.length);
  return true;
}
