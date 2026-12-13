/**
 * What a builder is told about turning designed pages into the codebase's own
 * screens — in the hand-off's `HANDOFF.md` and in the code skill's mockup flow
 * (staged by `scripts/design-pack-code-skill.mjs`). Hard-wrapped lines.
 */
export const BUILD_FROM_MOCKUP_BRIEF: readonly string[] = [
  "Rebuild the screens with the codebase's own stack and components; keep the copy and the",
  "layout. Example data in the mockups is placeholder content — wire real data instead."
];

/** The heading of the section a repeated hand-off adds to `HANDOFF.md`. */
export const HANDOFF_DELTA_HEADING = "What changed since the last hand-off";

/**
 * What a builder is told about a repeated hand-off: the screens exist already,
 * so only the listed paths are work. Hard-wrapped lines.
 */
export const HANDOFF_DELTA_BRIEF: readonly string[] = [
  "The screens listed here were built from the previous hand-off. Apply only what is listed:",
  "update, add or remove those screens and leave the rest of the build as it is. Remove a screen",
  "for a removed page only when nothing else in the codebase uses it."
];

/** The Code composer's prompt for a first hand-off. */
export function handoffPrompt(shown: string, hasSystem: boolean): string {
  return (
    `Implement the design hand-off in \`${shown}\` in this codebase. Start with its HANDOFF.md` +
    (hasSystem ? ", follow its DESIGN.md" : "") +
    " and rebuild the pages in its pages/ folder with this project's own stack and components."
  );
}

/** The Code composer's prompt for a hand-off that replaced an earlier one: only the listed changes. */
export function handoffDeltaPrompt(shown: string, hasSystem: boolean): string {
  return (
    `The design hand-off in \`${shown}\` was updated. Read the "${HANDOFF_DELTA_HEADING}" section of its` +
    " HANDOFF.md" +
    (hasSystem ? " (DESIGN.md is the current design system)" : "") +
    " and apply only those changes to this codebase's screens; leave everything else as it is."
  );
}
