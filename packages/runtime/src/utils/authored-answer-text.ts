/**
 * An answer's text as it was authored. The stored `text` of an assistant row is
 * what the user sees, citation links included; `modelText` keeps the text before
 * the links whenever they differ. Everything that hands a stored answer to a
 * model reads it here.
 */
export function authoredAnswerText(message: {
  role: string;
  text: string;
  modelText?: unknown;
}): string {
  return message.role === "assistant" && typeof message.modelText === "string"
    ? message.modelText
    : message.text;
}
