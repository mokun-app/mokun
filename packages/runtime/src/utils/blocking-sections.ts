/**
 * Synchronous sections that ended since the event-loop monitor last looked,
 * summed per label. Sections (`timeSessionOp`, SQLite statements) feed it; the
 * monitor drains it on every tick, so a `loop.block` line names the label
 * that spent the most time inside its own window — a loop of a thousand 0.1 ms
 * inserts is a 100 ms cause, not a 0.1 ms one. Only fed while the
 * session-timing diagnostic is on.
 */

export interface BlockingSection {
  label: string;
  /** Summed duration of the label's sections in the window. */
  ms: number;
  /** How many sections the sum covers. */
  count: number;
}

let window = new Map<string, BlockingSection>();

/** Records a finished synchronous section under its label. */
export function noteBlockingSection(label: string, ms: number): void {
  const entry = window.get(label);
  if (entry) {
    entry.ms += ms;
    entry.count += 1;
  } else {
    window.set(label, { label, ms, count: 1 });
  }
}

/** Returns the label with the largest summed time since the previous call and clears the window. */
export function takeHeaviestBlockingSection(): BlockingSection | null {
  let heaviest: BlockingSection | null = null;
  for (const entry of window.values()) {
    if (heaviest === null || entry.ms > heaviest.ms) heaviest = entry;
  }
  window = new Map();
  return heaviest;
}
