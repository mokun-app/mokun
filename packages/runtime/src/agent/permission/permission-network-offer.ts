/**
 * The network a command's own question opens with it. A command that spells out
 * a host the sandbox refuses would be asked twice: once to run, once more after
 * the refusal. Where the command is asked anyway, the one question names both.
 */

import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import type { PolicyEvaluation } from "../../permissions/policy-engine.js";
import type { SessionShellGrants } from "../../permissions/session-shell-grants.js";
import { approvalModeHoldsShellAsk } from "../../permissions/approval-mode.js";
import { downloadsPackages, offerableHosts } from "../../permissions/command-hosts.js";
import { shellStartDirectory } from "../../permissions/session-shell-escalation.js";
import { hostLabel, PACKAGE_DOWNLOADS } from "../../sandbox/network-policy.js";
import { getShellSandboxRuntimeConfig } from "../../sandbox/sandbox-runtime-config.js";
import { toolCallDownloadsPackages } from "../../tools/tool-effects.js";
import { parseNormalizedToolArguments } from "../dialect/tool-arg-normalize.js";
import type { PolicyRefusal } from "../policy/steering-render.js";
import { allowlistCovers } from "./permission-ask-standing-consent.js";
import type { PermissionAskHostContext } from "./permission-ask-types.js";
import type { OpenedSandbox } from "./permission-user-ask.js";

/** The command of a shell call that stays in the sandbox; undefined for any other call. */
export function sandboxedCommandOf(toolCall: ProviderToolCall): string | undefined {
  const toolName = toolCall.function.name;
  if (toolName !== "shell_exec" && toolName !== "shell_start") return undefined;
  const args = parseNormalizedToolArguments(toolCall.function.arguments ?? "", { toolName });
  const command = typeof args.command === "string" ? args.command.trim() : "";
  return command && args.escalate !== true ? command : undefined;
}

/** The project's allowed commands, as they are now, already answer this call. */
export function commandIsAllowlisted(
  toolCall: ProviderToolCall,
  host: PermissionAskHostContext | undefined,
  workspaceRoot: string
): boolean {
  const args = parseNormalizedToolArguments(toolCall.function.arguments ?? "", {
    toolName: toolCall.function.name
  });
  const command = typeof args.command === "string" ? args.command.trim() : "";
  if (!host || !command) return false;
  const start = shellStartDirectory(workspaceRoot, host.shellReach?.startDirectory, args);
  return allowlistCovers({ ...host, workspaceRoot }, command, start);
}

/** What a yes to a call opens in the sandbox's network. */
export interface NetworkOffer {
  hosts: string[];
  /** Nothing else asks about the call: it is put to the user because it downloads packages. */
  asksForPackages: boolean;
}

/**
 * What the question about this call offers to open. A host only where a mode or
 * rule asks anyway: otherwise the command runs in the closed sandbox, and a
 * denial there raises the question. Package downloads raise it by themselves,
 * so an install does not fail first; a command the user allowed for good (a
 * rule, the project's list) opens them without a question.
 */
export function networkOfferedWith(
  toolCall: ProviderToolCall,
  evaluation: PolicyEvaluation,
  grants: SessionShellGrants,
  host: PermissionAskHostContext | undefined,
  workspaceRoot: string | undefined
): NetworkOffer {
  const nothing: NetworkOffer = { hosts: [], asksForPackages: false };
  if (host?.osSandboxActive !== true || getShellSandboxRuntimeConfig().fullNetwork) return nothing;
  const open = grants.granted().hosts;
  const mayDownload = open.includes(PACKAGE_DOWNLOADS);
  if (toolCallDownloadsPackages(toolCall.function.name, toolCall.function.arguments)) {
    return mayDownload ? nothing : { hosts: [PACKAGE_DOWNLOADS], asksForPackages: true };
  }
  const command = sandboxedCommandOf(toolCall);
  if (!command) return nothing;
  const byRule = evaluation.fromSettingsRule === true;
  const allowed =
    evaluation.decision !== "ask" ||
    (!byRule && commandIsAllowlisted(toolCall, host, workspaceRoot ?? ""));
  const asked =
    !allowed &&
    (byRule ||
      approvalModeHoldsShellAsk({
        ...host,
        toolName: toolCall.function.name,
        toolArgumentsJson: toolCall.function.arguments
      }));
  const downloads = !mayDownload && downloadsPackages(command);
  return {
    hosts: [
      ...(asked ? offerableHosts(command, open) : []),
      ...(downloads ? [PACKAGE_DOWNLOADS] : [])
    ],
    asksForPackages: downloads && !allowed && !asked
  };
}

/** What the model reads for a command that needs hosts the user would not open. */
export function refusedNetworkRefusal(hosts: readonly string[]): PolicyRefusal {
  return {
    code: "refused_network",
    body:
      `The command did not run: it needs the network (${hosts.map(hostLabel).join(", ")}), and the ` +
      "user declined opening it. Do not reach it another way or ask again before the user writes. " +
      "Continue without it, or tell the user what you need from it and why."
  };
}

/** The approved run's sandbox with the offered hosts open, where an earlier yes answered instead of a question. */
export function withOfferedHosts(
  opened: OpenedSandbox | undefined,
  hosts: readonly string[],
  grants: SessionShellGrants
): OpenedSandbox | undefined {
  const granted = opened?.once?.store.granted().hosts ?? grants.granted().hosts;
  if (hosts.every((host) => granted.includes(host))) return opened;
  grants.noteOffered(hosts);
  const store = grants.forOneRun({ credentialFiles: [], hosts: [...hosts] });
  const reads = opened?.once?.store.openedReads;
  const label = [...(opened?.once ? [opened.once.label] : []), ...hosts.map(hostLabel)].join(", ");
  return { once: { store: reads ? { ...store, openedReads: reads } : store, label } };
}
