/**
 * What one collapsed tool-rail row prints besides its title (`contracts/rail-row-facts.json`, shared
 * with the Mac/Companion clients): the detail, the program chips and the outcome, each only when the
 * row does not already say it. Pure; the row components only draw it.
 */

export interface RailRowFactsInput {
  title: string;
  /** The row's one-line subtitle / targets; absent = none. */
  detail?: string | null | undefined;
  /** The `program` of each of the row's steps in order; steps without one are left out. */
  programs: readonly string[];
  outcome?: string | null | undefined;
  running: boolean;
  failed: boolean;
  /** The row stands for more than one step. */
  merged: boolean;
}

export interface RailRowFacts {
  detail: string | null;
  programs: string[];
  morePrograms: number;
  outcome: string | null;
}

/** @provenance contract — `maxPrograms` in `contracts/rail-row-facts.json`. */
export const MAX_PROGRAM_CHIPS = 3;

const normalized = (text: string): string => text.replace(/\s+/gu, " ").trim().toLowerCase();

/** Words are maximal runs of letters, digits, `.`, `_` and `-`: no word list, no ASCII-only classes. */
function wordsOf(text: string): Set<string> {
  return new Set(normalized(text).match(/[\p{L}\p{N}._-]+/gu) ?? []);
}

/** Whether `text` already stands inside `title` (case-insensitive, whitespace collapsed). */
export function railRowSays(title: string, text: string): boolean {
  const said = normalized(text);
  return said !== "" && normalized(title).includes(said);
}

export function railRowFacts(input: RailRowFactsInput): RailRowFacts {
  const title = normalized(input.title);
  const detail =
    input.detail?.trim() && !railRowSays(input.title, input.detail) ? input.detail.trim() : null;
  const said = new Set([...wordsOf(input.title), ...(detail ? wordsOf(detail) : [])]);
  const distinct: string[] = [];
  for (const program of input.programs) {
    if (!program.trim()) continue;
    if (!distinct.some((seen) => normalized(seen) === normalized(program))) distinct.push(program);
  }
  const listed = distinct.filter((program) => !said.has(normalized(program)));
  const outcomeText = input.outcome ? normalized(input.outcome) : "";
  const keptDetail = detail ? normalized(detail) : "";
  const outcome =
    input.running ||
    input.failed ||
    input.merged ||
    !outcomeText ||
    title.includes(outcomeText) ||
    keptDetail.includes(outcomeText)
      ? null
      : (input.outcome ?? "").trim();
  return {
    detail,
    programs: listed.slice(0, MAX_PROGRAM_CHIPS),
    morePrograms: Math.max(0, listed.length - MAX_PROGRAM_CHIPS),
    outcome
  };
}
