/**
 * What the user chose on a turn's step groups, kept past the component's life
 * so a chat switch (or a virtualized row remount) does not fold them all back
 * (Swift `TurnGroupExpansion`). A choice made while the group was the live
 * trailing one is dropped when it settles.
 */

interface Choice {
  value: boolean;
  madeLive: boolean;
}

/** @provenance cap Remembered choices; the oldest are forgotten past it (Swift: 400). */
const CAPACITY = 400;

const choices = new Map<string, Choice>();
const REVEAL = "#all";
const BODIES = "#bodies";
const THOUGHT = "#thought";

function recall(key: string, groupIsLive: boolean): boolean | null {
  const choice = choices.get(key);
  return choice && (groupIsLive || !choice.madeLive) ? choice.value : null;
}

function remember(key: string, value: boolean, groupIsLive: boolean): void {
  choices.delete(key);
  choices.set(key, { value, madeLive: groupIsLive });
  if (choices.size > CAPACITY) {
    const oldest = choices.keys().next().value;
    if (oldest !== undefined) choices.delete(oldest);
  }
}

/**
 * Whether a group opens before the user chooses: a settled group with a failure nobody retried
 * (its failed chip) shows it; a live one stays shut until it settles.
 */
export function opensByItself(chips: readonly { failed: boolean }[], live: boolean): boolean {
  return !live && chips.some((chip) => chip.failed);
}

export const turnGroupExpansion = {
  choice: (id: string, groupIsLive: boolean): boolean | null => recall(id, groupIsLive),
  revealsAll: (id: string, groupIsLive: boolean): boolean =>
    recall(id + REVEAL, groupIsLive) ?? false,
  rememberChoice: (id: string, expanded: boolean, groupIsLive: boolean): void =>
    remember(id, expanded, groupIsLive),
  rememberRevealAll: (id: string, groupIsLive: boolean): void =>
    remember(id + REVEAL, true, groupIsLive),
  /** Every row body of the group is open (⌥-click on its header). */
  opensBodies: (id: string, groupIsLive: boolean): boolean =>
    recall(id + BODIES, groupIsLive) ?? false,
  rememberBodies: (id: string, open: boolean, groupIsLive: boolean): void =>
    remember(id + BODIES, open, groupIsLive),
  /** A beat's thought the reader opened (true) or shut (false); it outlives the live group. */
  thoughtOpen: (beatId: string): boolean | null => recall(beatId + THOUGHT, false),
  rememberThought: (beatId: string, open: boolean): void => remember(beatId + THOUGHT, open, false),
  /** The group stopped being the live trailing one: forget what was chosen while it was. */
  settle: (id: string): void => {
    for (const key of [id, id + REVEAL, id + BODIES]) {
      if (choices.get(key)?.madeLive === true) choices.delete(key);
    }
  },
  clear: (): void => choices.clear()
};
