/**
 * What the header of a folded tool-rail group prints (`contracts/rail-header.json`, shared with the
 * Mac/Companion clients): the title parts, the running thought's clock after them, the text that trails, whether the summed diff
 * trails beside it and the chips line under an opened header. Pure; the group header component only draws it.
 */

export interface RailHeaderChip {
  key: string;
  text: string;
  failed?: boolean;
}

export interface RailHeaderPart {
  text: string;
  failed: boolean;
}

export interface RailHeaderInput {
  /** The group's headline (plan item or the model's description); blank counts as none. */
  headlineText?: string | undefined;
  chips: readonly RailHeaderChip[];
  /** The client's own clock text for a thought in flight; null when none runs. */
  runningThoughtLabel: string | null;
  expanded: boolean;
  /** Rows of the group sit behind the "N earlier steps" row; the chips line then summarizes them. */
  hasFoldedRows: boolean;
}

export interface RailHeader {
  title: RailHeaderPart[];
  /** A thought in flight: its clock, drawn right after the title. */
  clock: string | null;
  trailing: string | null;
  /** The header draws the summed diff of its steps: not once every row is visible and shows its own. */
  showsDiff: boolean;
  chipsLine: RailHeaderPart[];
}

const TIME_KEYS: ReadonlySet<string> = new Set([
  "collapse.worked",
  "collapse.thought_for",
  "collapse.thought_for_minutes",
  "collapse.thought_briefly"
]);
/** The time chips that are a thought's own duration: a visible thought row already says it. */
const THOUGHT_TIME_KEYS: ReadonlySet<string> = new Set([
  "collapse.thought_for",
  "collapse.thought_for_minutes",
  "collapse.thought_briefly"
]);
const RUNNING_THOUGHT_KEY = "collapse.thinking";

const part = (text: string, failed = false): RailHeaderPart => ({ text, failed });

export function railHeader(input: RailHeaderInput): RailHeader {
  const time = input.chips.find((chip) => TIME_KEYS.has(chip.key));
  const activity = input.chips
    .filter((chip) => chip.key !== RUNNING_THOUGHT_KEY && !TIME_KEYS.has(chip.key))
    .map((chip) => part(chip.text, chip.failed === true));
  const thoughtRowsShown = input.expanded && !input.hasFoldedRows;
  const timeText =
    time && !(thoughtRowsShown && THOUGHT_TIME_KEYS.has(time.key)) ? time.text : null;
  const clock = input.runningThoughtLabel;
  // The clock says the time while a thought runs; the time chip trails otherwise.
  const trailing = clock === null ? timeText : null;
  const headline = input.headlineText?.trim();
  const showsDiff = !input.expanded || input.hasFoldedRows;
  if (headline) {
    return {
      title: [part(headline), ...activity.filter((chip) => chip.failed)],
      clock,
      trailing,
      showsDiff,
      chipsLine: input.expanded && input.hasFoldedRows ? activity : []
    };
  }
  if (activity.length > 0) return { title: activity, clock, trailing, showsDiff, chipsLine: [] };
  const lone = clock ?? timeText;
  return {
    title: lone === null ? [] : [part(lone)],
    clock: null,
    trailing: null,
    showsDiff,
    chipsLine: []
  };
}
