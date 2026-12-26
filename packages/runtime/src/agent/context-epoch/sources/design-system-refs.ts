// How the design-system notice names its files and bounds its lists.
import type { ProjectDesignSystem } from "../../../design/project-design-system.js";
import path from "node:path";

const MAX_LISTED_NAMES = 24;

// @provenance cap

export const list = (names: readonly string[]): string =>
  names.length > MAX_LISTED_NAMES
    ? `${names.slice(0, MAX_LISTED_NAMES).join(", ")} (+${names.length - MAX_LISTED_NAMES} more)`
    : names.join(", ");

export const isCode = (value: ProjectDesignSystem): boolean => value.codeDir !== undefined;

/** A path relative to the folder holding `DESIGN.md`, as the surface's tools resolve it. */
export const inWorkspace = (value: ProjectDesignSystem, rel: string): string =>
  value.codeDir ? path.posix.join(value.codeDir, rel) : rel;

/**
 * A file of the design-system folder as a page names it: chat — the
 * page-relative link path (never a read path); code — the workspace path.
 */
export const linked = (value: ProjectDesignSystem, file: string): string =>
  inWorkspace(value, `design-system/${file}`);

/** The absolute read path of a file in the project's design-system folder. */
export const readPath = (filesDir: string, file: string): string => path.join(filesDir, file);
