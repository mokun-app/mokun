/**
 * Groups shaped like the runtime's `buildTurnGroups` output for test turns: one group per run of
 * non-answer steps, id anchored on the first step, folding from two tool steps on, no chips.
 */
/** What the runtime computed for a group's header: set on every group of the test turn. */
export interface GroupHeaderFixture {
  headlineText?: string;
  chips?: { phrase: { key: string }; text: string; failed?: boolean }[];
}

export function turnGroups(steps: readonly unknown[], header: GroupHeaderFixture = {}): unknown[] {
  const groups: unknown[] = [];
  let run: { id: unknown; kind: unknown }[] = [];
  const flush = (): void => {
    if (run.length === 0) return;
    groups.push({
      id: `group_${String(run[0]?.id)}`,
      stepIds: run.map((step) => step.id),
      collapses: run.filter((step) => step.kind === "tool").length >= 2,
      chips: [],
      ...header
    });
    run = [];
  };
  for (const step of steps as { id: unknown; kind: unknown }[]) {
    if (step.kind === "answer") flush();
    else run.push(step);
  }
  flush();
  return groups;
}

/** A wire turn with the groups the runtime would have sent for its steps. */
export function withGroups<T extends { steps: readonly unknown[] }>(
  turn: T,
  header: GroupHeaderFixture = {}
): T & { groups: unknown[] } {
  return { ...turn, groups: turnGroups(turn.steps, header) };
}
