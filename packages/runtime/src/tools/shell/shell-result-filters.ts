/**
 * Programs that shorten a result on standard input and do nothing else, for
 * the lines that may run outside the sandbox under a chat's grant.
 */

const COUNT_ARGS = /^(?:-n|-c|-\d+|-n\d+|\d+)$/;
/**
 * Filters a result may be piped into. They read standard input only: a file
 * operand would be read outside the sandbox, so none is covered.
 */
const FILTERS: Readonly<Record<string, (args: readonly string[]) => boolean>> = {
  tail: (args) => args.every((arg) => COUNT_ARGS.test(arg)),
  head: (args) => args.every((arg) => COUNT_ARGS.test(arg)),
  wc: (args) => args.every((arg) => /^-[lwcm]+$/.test(arg)),
  sort: (args) => args.every((arg) => /^-[bdfgnru]+$/.test(arg)),
  uniq: (args) => args.every((arg) => /^-[cdu]+$/.test(arg)),
  cat: (args) => args.length === 0,
  // Options that only shape matching, then exactly one pattern: no `-r`, no `-f`, no file.
  grep: (args) =>
    args.length > 0 &&
    !args.at(-1)!.startsWith("-") &&
    args.slice(0, -1).every((arg) => /^-[ivEFwxnco]+$/.test(arg))
};

/** The words are one of these filters, reading standard input only. */
export function isResultFilter(words: readonly string[]): boolean {
  const name = words[0];
  return name !== undefined && Object.hasOwn(FILTERS, name) && FILTERS[name]!(words.slice(1));
}
