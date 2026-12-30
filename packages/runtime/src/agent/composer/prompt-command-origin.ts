import path from "node:path";

import type { CommandFile } from "../command-files.js";
import type { SendComposerOptions } from "./send-composer.js";
import { COMMAND_ARGUMENTS_MARKER, wrapOutsideContent } from "../provenance/user-authored-text.js";

/** A rendered prompt command; `outside` when its text is not the user's own (server- or repo-controlled). */
export interface RenderedPromptCommand {
  text: string;
  outside: boolean;
  /** The outside text without the user's arguments filled in; absent where it is all of `text`. */
  template?: string;
  /** The user's typed arguments of an outside command, sent as their own text after the tagged block. */
  args?: string;
}

/** Whether a command file lives in the workspace, i.e. is content a cloned repository controls. */
export function isWorkspaceCommand(command: CommandFile, workspaceRoot: string): boolean {
  const relative = path.relative(workspaceRoot, command.path);
  return relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative);
}

/**
 * The model text of a prompt command and the submit options that carry it. An
 * MCP server's prompt and a workspace command file are outside content: the
 * text is tagged in the model-facing message, declared as the submit's
 * untrusted input (noted in the ledger, stored on the row) and so never counts
 * as the user's own words (`user-authored-text.ts`). Declared is the template:
 * arguments filled into it are the user's and must not become outside text.
 */
export function settleRenderedCommand(
  options: SendComposerOptions,
  rendered: RenderedPromptCommand | undefined
): { text: string | undefined; options: SendComposerOptions } {
  if (!rendered) return { text: undefined, options };
  if (!rendered.outside) return { text: rendered.text, options };
  const declared = options.untrustedInput;
  const outside = rendered.template ?? rendered.text;
  // A re-send already carries the text its first send declared.
  const text = declared?.text?.includes(outside)
    ? declared.text
    : [declared?.text, outside].filter(Boolean).join("\n\n");
  const wrapped = wrapOutsideContent("command_content", rendered.text);
  return {
    text: rendered.args ? `${wrapped}\n\n${COMMAND_ARGUMENTS_MARKER} ${rendered.args}` : wrapped,
    options: { ...options, untrustedInput: { ...declared, text } }
  };
}
