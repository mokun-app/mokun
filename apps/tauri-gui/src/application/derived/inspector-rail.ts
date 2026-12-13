/**
 * The inspector rail: where the layout has no room for the inspector column (beside a Canvas,
 * browser or editor, or in a narrow window) the inspector stays as a 48 pt rail of its five slot
 * icons instead of disappearing. The rail is a column of its own on the window's right edge, so
 * the rest of the shell resolves against the window minus the rail; `resolveShellLayout` and its
 * shared contract stay as they are.
 */

import {
  SHELL_METRICS,
  resolveShellLayout,
  type ShellLayout,
  type ShellLayoutInput
} from "./shell-layout.js";

/** Width of the rail column: one 36 pt slot button and the card inset. @provenance design */
export const INSPECTOR_RAIL_WIDTH = 48;

export interface RailedLayout {
  layout: ShellLayout;
  /** `INSPECTOR_RAIL_WIDTH` while the rail shows, else 0. */
  railWidth: number;
}

/** The inspector is wanted (shown, or auto with something to show) and the window can hold the rail. */
export function inspectorRailPossible(input: ShellLayoutInput): boolean {
  if (!input.supportsInspector || input.inspectorMode === "hidden") return false;
  if (input.inspectorMode === "auto" && input.inspectorHasContent === false) return false;
  return input.windowWidth >= SHELL_METRICS.minimumWindowWidth;
}

/** Resolves the shell; where the column is wanted but not shown, the rail takes its place. */
export function resolveShellLayoutWithRail(input: ShellLayoutInput): RailedLayout {
  const layout = resolveShellLayout(input);
  if (layout.showsRightInspector || !inspectorRailPossible(input)) return { layout, railWidth: 0 };
  const beside = resolveShellLayout({
    ...input,
    windowWidth: input.windowWidth - INSPECTOR_RAIL_WIDTH
  });
  return beside.showsRightInspector
    ? { layout, railWidth: 0 }
    : { layout: beside, railWidth: INSPECTOR_RAIL_WIDTH };
}
