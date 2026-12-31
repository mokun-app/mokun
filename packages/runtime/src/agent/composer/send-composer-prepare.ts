// Everything a submit settles before its turn is admitted.
import type { SendComposerHost } from "./send-composer-host.js";
import type { ProviderMessage } from "../../provider/openai-compatible-gateway.js";
import { formatHooksNotRun, formatHookList } from "../hooks/project-hooks.js";
import {
  type SubmitCommand,
  resolveSubmitCommand,
  composeSubmitText,
  type SendComposerOptions,
  pinGoal
} from "./send-composer-submit-text.js";
import { prepareSkillHooksWhileGenerating } from "./send-composer-skill-command.js";
import { resolveComposerControlAction } from "../commands.js";
import { handleSlashCommand } from "./slash-handlers.js";
import { slashCommandHostOf } from "./send-composer-seed.js";

/** The user's UserPromptSubmit hook: its notices and context for the turn, or `blocked`. */
async function runPromptSubmitHook(
  host: SendComposerHost,
  modelText: string
): Promise<{ blocked: boolean; messages: ProviderMessage[] }> {
  const messages: ProviderMessage[] = [];
  if (!host.deps.hookRunner) return { blocked: false, messages };
  const promptHook = await host.deps.hookRunner.run("UserPromptSubmit", {
    cwd: host.deps.workspaceRoot,
    prompt: modelText
  });
  // A hook that could not run at all is never silent (its check did not happen).
  const notRun = formatHooksNotRun(promptHook.notRun);
  if (notRun) {
    host.store.applyNotice("hook_not_run", { hooks: formatHookList(promptHook.notRun ?? []) });
    messages.push({ role: "system", content: notRun });
  }
  if (promptHook.blocked) {
    host.store.applyNotice(
      "hook_blocked_prompt",
      promptHook.reason !== undefined ? { reason: promptHook.reason } : {}
    );
    return { blocked: true, messages };
  }
  if (promptHook.additionalContext) {
    messages.push({
      role: "system",
      content: `[PROJECT HOOK CONTEXT]\n${promptHook.additionalContext}`
    });
  }
  return { blocked: false, messages };
}

/**
 * Activate the invoked skill: the prose after `/command` is the invocation's
 * `$ARGUMENTS`; its binding is committed to history by the run entry, never
 * written into the skill body. Same activation seam as `load_skill`:
 * ask about the skill's hooks before its section (and hooks notice) is
 * rendered into this turn's prompt — with the submit already generating, so a
 * send during the question queues.
 */
export async function activateInvokedSkill(
  host: SendComposerHost,
  command: SubmitCommand,
  trimmed: string
): Promise<string | undefined> {
  const { commandHint, commandInput } = command;
  host.deps.skillService?.prepareForPrompt?.({
    maxPromptTokens: host.deps.getMaxPromptTokens?.()
  });
  const skillArgumentBinding =
    commandHint?.source !== "skill"
      ? undefined
      : commandHint.skillId
        ? host.deps.skillService?.activateForCommand?.(commandHint.skillId, commandInput)
        : host.deps.skillService?.activateSlash?.(trimmed).argumentBinding;
  const hookRunner = host.deps.hookRunner;
  if (commandHint?.source === "skill" && hookRunner) {
    await prepareSkillHooksWhileGenerating(host.store, () => hookRunner.prepareSkillHooks());
  }
  return skillArgumentBinding;
}

/** Everything a submit settles before the turn is admitted: the command, the model text and the prompt hook's messages. */
interface PreparedSubmit {
  command: ReturnType<typeof resolveSubmitCommand>;
  currentState: ReturnType<SendComposerHost["store"]["getState"]>;
  trimmed: string;
  text: NonNullable<Awaited<ReturnType<typeof composeSubmitText>>>;
  hookContextMessages: NonNullable<Awaited<ReturnType<typeof runPromptSubmitHook>>>["messages"];
}

/** `undefined` when the submit ends here: a control command, an empty input, or a blocking hook. */
export async function prepareSubmit(
  host: SendComposerHost,
  input: string,
  options: SendComposerOptions
): Promise<PreparedSubmit | undefined> {
  const {
    isResume = false,
    imageAttachments = [],
    documentAttachments = [],
    attachmentFailures = []
  } = options;
  const { goal, trimmed } = pinGoal(input, options.goal);

  // Harness controls (`/clear`, `/compact`) run outside the model turn — never
  // as COMPOSER COMMAND intent injection.
  if (!isResume) {
    const control = resolveComposerControlAction(trimmed, options.commandHint);
    if (control) {
      host.deps.noteCommandUsed?.(control);
      await handleSlashCommand({ type: control }, host.deps, host.store, slashCommandHostOf(host));
      return undefined;
    }
  }

  const command = resolveSubmitCommand(host, trimmed, goal, options.commandHint, isResume);
  const currentState = host.store.getState();
  const hasAttachments =
    imageAttachments.length > 0 || documentAttachments.length > 0 || attachmentFailures.length > 0;
  if (!trimmed && !command.goalPinned && !isResume && !hasAttachments) return undefined;

  const text = await composeSubmitText(host, input, options, command, {
    currentState,
    hasAttachments,
    trimmed
  });
  if (!text) return undefined;
  const used = command.goalPinned ? "goal" : command.commandHint?.id;
  if (used && !isResume) host.deps.noteCommandUsed?.(used);

  const hook = !isResume ? await runPromptSubmitHook(host, text.modelText) : null;
  if (hook?.blocked) return undefined;
  return { command, currentState, trimmed, text, hookContextMessages: hook?.messages ?? [] };
}
