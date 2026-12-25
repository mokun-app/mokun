/**
 * Scalar/plural twins — a tool that takes one value (`query`) or a list of them
 * (`queries`). A call naming both asked for all of them: the airlock folds the
 * scalar into the list (`agent/airlock/declared-argument-rules.ts`), and an
 * in-band call repeating the scalar fills the list (`agent/dialect`). Only
 * tools whose plural is safe to widen to belong here: `workspace_delete` is
 * left out, so a repeated delete target is asked again. Every twin is a target
 * group of the same tool, checked in `tool-arg-targets.inventory.test.ts`.
 */
export const TOOL_PLURAL_TWINS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  workspace_read: { path: "paths" },
  web_search: { query: "queries" },
  web_fetch: { url: "urls" },
  web_collect: { url: "urls" }
};
