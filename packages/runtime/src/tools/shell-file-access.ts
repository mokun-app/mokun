/**
 * Which shell commands touch workspace files the way `workspace_read` /
 * `workspace_search` would: an in-workspace pager read, or a content search.
 * Paths outside the workspace never classify (neither airlock objects to them).
 *
 * Such a command is an ordinary command for the permission plane (credential
 * files it names are flagged by the safety plane); its result carries
 * {@link SHELL_FILE_ACCESS_NOTE}. Without containment and without standing
 * consent the ask names the shape and steers to the workspace tools.
 */

import { checkShellFileReadPolicy } from "./shell-file-read-policy.js";
import { checkShellFileSearchPolicy } from "./shell-file-search-policy.js";

export function classifyWorkspaceShellFileAccess(
  command: string,
  workspaceRoot: string
): "read" | "search" | null {
  if (!checkShellFileReadPolicy(command, workspaceRoot).allowed) return "read";
  if (!checkShellFileSearchPolicy(command, workspaceRoot).allowed) return "search";
  return null;
}

export const SHELL_FILE_ACCESS_NOTE =
  "Note: this ran. For workspace files, `workspace_read` (numbered lines, paging) and " +
  "`workspace_search` (ranked matches) are cheaper in context than `cat` / `grep` through the shell.";
