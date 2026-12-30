/** Text piped into a one-shot run, kept apart from the task inside one user message. */

const OPEN = "<stdin>";
const CLOSE = "</stdin>";

/** The task with the piped text behind it, marked so that the model tells the two apart. */
export function promptWithInput(prompt: string, piped: string): string {
  const input = piped.trim();
  if (!input || !prompt) return prompt || input;
  return `${prompt}\n\n${OPEN}\n${input}\n${CLOSE}`;
}

/** A message as people read it: the marks are for the model; the piped text stays. */
export function withoutInputMarks(text: string): string {
  const at = text.endsWith(`\n${CLOSE}`) ? text.indexOf(`\n\n${OPEN}\n`) : -1;
  if (at < 0) return text;
  const input = text.slice(at + OPEN.length + 3, -(CLOSE.length + 1));
  return `${text.slice(0, at)}\n\n${input}`;
}
