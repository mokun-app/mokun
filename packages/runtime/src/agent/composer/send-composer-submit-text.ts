/**
 * The text of one submit: the typed command (builtin, skill, MCP prompt or
 * command file), the `/goal` pin, and the transcript / model forms of the text.
 */

import {
  commandFileHint,
  findCommandFile,
  renderCommandFile,
  splitCommandFile,
  type CommandFile
} from "../command-files.js";
import type { ImageAttachment } from "../../image/types.js";
import type { ReadmitFailure } from "../../attachments/attachment-types.js";
import type { AgentState } from "../store/agent-store.js";
import type { SessionMessageOrigin } from "../../contracts/store-message.js";
import type { SubmitUntrustedInput } from "../provenance/untrusted-content-ledger.js";
import {
  composerCommandFromInput,
  parseComposerInput,
  parseGoalPin,
  parseMcpPromptCommand,
  resolveComposerCommandHint,
  stripComposerCommand,
  type ComposerCommandHint
} from "../commands.js";
import {
  buildResumePrompt,
  attachmentOnlyText,
  type DocumentAttachmentContext
} from "./composer-resume.js";
import { resolveTypedSkillCommand } from "./send-composer-skill-command.js";
import { awaitSubmitReadiness } from "../submit-readiness.js";
import type { SendComposerHost } from "./send-composer-host.js";
import {
  settleRenderedCommand,
  isWorkspaceCommand,
  type RenderedPromptCommand
} from "../prompt-command-origin.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";

export interface SendComposerOptions {
  isResume?: boolean;
  imageAttachments?: ImageAttachment[];
  documentAttachments?: DocumentAttachmentContext[];
  commandHint?: ComposerCommandHint;
  /** MCP server ids enabled for this message (overrides settings). */
  chatMcpServers?: string[];
  /** Language-free /goal pin (composer chip / IPC). */
  goal?: boolean;
  /** Attachments that could not be (re)admitted — surfaced to the model, never dropped. */
  attachmentFailures?: ReadmitFailure[];
  /** Another conversation sent this message (`agent/session/session-messages.ts`). */
  fromSession?: SessionMessageOrigin;
  /** Outside content the starter declares (an agent run's folder files / external text): noted untrusted. */
  untrustedInput?: SubmitUntrustedInput;
}

/** The submit text with a `/goal` pin taken off it. */
export function pinGoal(
  input: string,
  goalOption: boolean | undefined
): { goal: boolean; trimmed: string } {
  const goalParse = parseGoalPin(input);
  return {
    goal: goalOption === true || goalParse.goal,
    trimmed: (goalParse.goal ? goalParse.text : input).trim()
  };
}

/** What the typed text names as a command, and the text left after it. */
export interface SubmitCommand {
  commandHint: ComposerCommandHint | undefined;
  commandInput: string;
  goalPinned: boolean;
  commandFiles: readonly CommandFile[];
}

/** Builtin command, skill slash, MCP prompt or command file — in that order — for the typed text. */
export function resolveSubmitCommand(
  host: SendComposerHost,
  trimmed: string,
  goal: boolean,
  explicitCommandHint: ComposerCommandHint | undefined,
  isResume: boolean
): SubmitCommand {
  const surface = host.deps.skillService?.getSurfaceMode?.() ?? "code";
  const staticCommandHint =
    resolveComposerCommandHint(explicitCommandHint, surface) ??
    composerCommandFromInput(trimmed, surface) ??
    (!isResume ? parseMcpPromptCommand(trimmed)?.hint : undefined);
  const skillSlashResult =
    !staticCommandHint && !isResume ? host.deps.skillService?.resolveSlash(trimmed) : undefined;
  const typedSkillCommand = resolveTypedSkillCommand(trimmed, skillSlashResult);
  const skillCommandHint = typedSkillCommand?.hint;
  // A typed `/name` of a markdown command file (after builtins and skills).
  const commandFiles = host.deps.loadCommandFiles?.() ?? [];
  const typedCommandFile =
    !staticCommandHint && !skillCommandHint && !isResume
      ? findCommandFile(commandFiles, /^\s*\/([^\s]+)/.exec(trimmed)?.[1])
      : undefined;
  const commandHintRaw =
    staticCommandHint ??
    skillCommandHint ??
    (typedCommandFile ? commandFileHint(typedCommandFile) : undefined);
  const goalFromHint = commandHintRaw?.id === "goal";
  const commandHint = goalFromHint ? undefined : commandHintRaw;
  const commandInput =
    typedSkillCommand && commandHint === skillCommandHint
      ? typedSkillCommand.arguments
      : commandHint
        ? stripComposerCommand(trimmed, commandHint)
        : trimmed;
  return { commandHint, commandInput, goalPinned: goal || goalFromHint, commandFiles };
}

/** The text of one submit in its three forms: as typed, as the model reads it, and its render options. */
export interface SubmitText {
  submittedText: string;
  transcriptText: string;
  modelText: string;
  submitOptions: ReturnType<typeof settleRenderedCommand>["options"];
}

/** Null when there is nothing to send, or a prompt command failed (its error is already shown). */
export async function composeSubmitText(
  host: SendComposerHost,
  input: string,
  options: SendComposerOptions,
  command: SubmitCommand,
  facts: { currentState: AgentState; hasAttachments: boolean; trimmed: string }
): Promise<SubmitText | null> {
  const { isResume = false, imageAttachments = [], documentAttachments = [] } = options;
  const { commandHint, commandInput, goalPinned, commandFiles } = command;
  const parsed = isResume
    ? ({ type: "message", payload: buildResumePrompt(facts.currentState) } as const)
    : commandHint
      ? ({ type: "message", payload: commandInput } as const)
      : parseComposerInput(facts.trimmed);
  if (parsed.type !== "message") return null;
  const userText = parsed.payload ?? "";
  if (!userText && !facts.hasAttachments && !commandHint && !goalPinned) return null;
  const submittedText = userText || (goalPinned ? "/goal" : "");
  // The transcript records the submission as typed (`/whiteboard …`,
  // `/goal …`); command stripping shapes only the model-facing text.
  // Clients reconcile their optimistic row against this text, and regenerate /
  // edit re-send it — a stripped row orphaned the optimistic bubble (shown
  // twice) and dropped the command on regenerate.
  const transcriptText = input.trim() || submittedText;
  // A prompt command (MCP prompt, markdown command file) sends its rendered text.
  const rendered = await renderPromptCommand(host, commandHint, commandInput, commandFiles);
  if (rendered === null) return null;
  const { text: promptCommandText, options: submitOptions } = settleRenderedCommand(
    options,
    rendered
  );
  const modelText =
    promptCommandText ??
    (submittedText ||
      (commandHint
        ? `/${commandHint.id}`
        : attachmentOnlyText(imageAttachments, documentAttachments)));
  return { submittedText, transcriptText, modelText, submitOptions };
}

/**
 * Render a prompt command: `/mcp__server__prompt` through the MCP bridge, a
 * command file from its body. undefined = not a prompt command; null = failed
 * (the error is already shown).
 */
async function renderPromptCommand(
  host: SendComposerHost,
  hint: ComposerCommandHint | undefined,
  argumentText: string,
  commandFiles: readonly CommandFile[]
): Promise<RenderedPromptCommand | undefined | null> {
  if (hint?.source === "command-file") {
    const command = findCommandFile(commandFiles, hint.id);
    if (command) {
      if (!isWorkspaceCommand(command, host.deps.workspaceRoot)) {
        return { text: renderCommandFile(command, argumentText), outside: false };
      }
      const { template, args } = splitCommandFile(command, argumentText);
      return { text: template, outside: true, args };
    }
    host.store.applyNotice("command_unavailable", { command: hint.id });
    return null;
  }
  if (hint?.source !== "mcp-prompt") return undefined;
  // The prompt's server must be up before it can render (bounded, like a run).
  await awaitSubmitReadiness(host.deps.submitReadiness);
  const render = host.deps.renderMcpPrompt;
  if (!render || !hint.mcpServer || !hint.mcpPrompt) {
    host.store.applyNotice("mcp_prompt_unavailable", { command: hint.id });
    return null;
  }
  try {
    const words = argumentText.split(/\s+/).filter(Boolean);
    return {
      text: await render(hint.mcpServer, hint.mcpPrompt, words),
      outside: true,
      args: argumentText.trim()
    };
  } catch (error) {
    host.store.applyNotice("mcp_prompt_failed", {
      command: hint.id,
      error: unknownErrorMessage(error)
    });
    return null;
  }
}
