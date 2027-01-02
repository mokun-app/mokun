/**
 * The permission dialog's content: leading text, remembered-rule offer and the
 * prompt payload of an ask, built from what the preflight classified.
 */

import { shellCommitRememberRule } from "./permission-commit-ask.js";
import type {
  PermissionAskPreflight,
  PermissionAskPreflightInput,
  PermissionAskPrompt
} from "./permission-ask-types.js";
import type { PermissionRememberRule } from "./permission-ask-types.js";
import {
  sessionEscalationRule,
  shellStartDirectory
} from "../../permissions/session-shell-escalation.js";
import {
  gitRememberRule,
  parseWideningRule,
  wideningRule
} from "../../permissions/session-shell-rules.js";
import {
  suggestProgramAllowPrefixes,
  suggestShellCommandAllowPrefixes
} from "../../tools/shell/shell-allow-prefix-policy.js";
import type { classifyWorkspaceShellFileAccess } from "../../tools/shell/shell-file-access.js";
import {
  isShellCommandAllowed,
  shellSegmentsNotAllowed
} from "../../tools/shell/shell-allowlist-policy.js";
import {
  splitShellCommandDisplaySteps,
  splitShellCommandSegments
} from "../../sandbox/shell/shell-command-segments.js";
import { shellAllowSegments } from "../../permissions/shell-rule-match.js";
import { grantedReach, standingConsentAllows } from "./permission-ask-standing-consent.js";
import { readToolCallPurpose } from "../../tools/definitions/tool-call-purpose.js";
import { browserChatSiteRules, browserHostRememberRule } from "./permission-browser-ask.js";
import type { BrowserApprovalPage } from "../presentation/formatters/tool-labels-browser-approval.js";
import {
  joinedPhrase,
  phrase,
  renderBasePhrase,
  textPhrase
} from "../../display-catalog/render-phrase.js";
import type { DisplayPhrase } from "../../contracts/presentation-types.js";
import type { PermissionFieldPhrases } from "../../contracts/permission-presentation.js";
import { mcpArgumentFields } from "../presentation/mcp-argument-fields.js";
import { fillMcpToolSentences, type ToolSentences } from "../presentation/mcp-tool-sentences.js";
import { chatProjectInstructionsLength } from "../../tools/chat-project-instructions.js";
import { nonCommandPermissionReasonPhrase } from "./permission-ask-subject.js";
import { isPermanentlyAllowable } from "../../tools/shell/shell-safety-policy.js";
import type {
  shellSafetyWarningPhrase,
  ShellSafetyVerdict
} from "../../tools/shell/shell-safety-policy.js";

/** What "always" grants when the offered rule is the full-control one. */
function controlGrantPhrase(rule: PermissionRememberRule | undefined): DisplayPhrase | undefined {
  return rule && /^browser\((chrome-)?control:/.test(rule.rule)
    ? phrase("ask.permission.browser_control_grant", { host: rule.label })
    : undefined;
}

/** The ask's leading text, with what a private-network or full-control "always" would grant. */
function withBrowserGrantNotes(
  reason: DisplayPhrase,
  notes: { privateHosts: readonly string[]; rememberRule: PermissionRememberRule | undefined }
): DisplayPhrase {
  const lead =
    notes.privateHosts.length > 0
      ? phrase("ask.permission.private_network", {
          hosts: notes.privateHosts.join(", "),
          detail: reason
        })
      : reason;
  const grant = controlGrantPhrase(notes.rememberRule);
  return grant ? joinedPhrase("ask.layout.paragraphs", [lead, grant]) : lead;
}

function askRememberRule(
  toolName: string,
  args: Record<string, unknown>,
  browserPage: BrowserApprovalPage | undefined,
  workspaceRoot: string
): PermissionRememberRule | undefined {
  return toolName === "browser"
    ? browserHostRememberRule(args, browserPage, workspaceRoot)
    : gitRememberRule(toolName, args);
}

/** The dialog's leading text: what kind of step this is, around the plain reason. */
function askDisplayPhrase(
  reason: DisplayPhrase,
  ask: {
    toolName: string;
    escalate: boolean;
    workspaceFileAccess: "read" | "search" | null;
    privateHosts: readonly string[];
    rememberRule: PermissionRememberRule | undefined;
  }
): DisplayPhrase {
  if (ask.escalate) {
    // Either yes to a widening keeps the sandbox on; the card says what it opens.
    return ask.rememberRule && parseWideningRule(ask.rememberRule.rule)
      ? reason
      : phrase("ask.permission.leave_sandbox", { detail: reason });
  }
  if (ask.workspaceFileAccess) {
    return phrase("ask.permission.shell_file_access", { detail: reason });
  }
  return ask.toolName === "browser" ? withBrowserGrantNotes(reason, ask) : reason;
}

/** The asked reason's phrase when it still renders that reason; else the reason as data. */
function askReasonPhraseOf(input: PermissionAskPreflightInput): DisplayPhrase {
  const known = input.askReasonPhrase;
  return known && renderBasePhrase(known) === input.askReason ? known : textPhrase(input.askReason);
}

type AllowOffer = Pick<
  PermissionAskPrompt,
  "suggestedPrefixes" | "programPrefixes" | "asksEachTime"
>;

const NO_ALLOW_OFFER: AllowOffer = { suggestedPrefixes: [], programPrefixes: [] };

/** With the network open the command would run without a question, so only the network is worth remembering. */
function onlyNetworkAsks(
  input: PermissionAskPreflightInput,
  facts: AskFacts,
  startDirectory: string
): boolean {
  return (
    facts.escalate &&
    standingConsentAllows(input, {
      command: facts.command,
      executesShellCommand: true,
      isStdinDelivery: false,
      flagged: facts.safetyFlagged,
      escalate: false,
      startDirectory
    })
  );
}

/**
 * What "always allow" offers: the command as narrow as it can be named, and
 * every command of its programs. Nothing for a forced ask, a flagged command
 * (one that leaves the sandbox is, one the ask keeps inside it is not)
 * or a path-guarded read, and never a choice that would leave this same
 * command asking again (a redirection into a file, a subshell).
 */
function offeredAllowPrefixes(
  input: PermissionAskPreflightInput,
  facts: AskFacts,
  staysInSandbox: boolean
): AllowOffer {
  const { command, parsedArgs } = facts;
  const flagged = staysInSandbox ? facts.safetyFlagged : facts.flagged;
  if (!command || facts.forced || facts.workspaceFileAccess !== null) return NO_ALLOW_OFFER;
  // Allowing the command for good would not answer the question about the folder or the downloads.
  if (input.opensFolders || input.asksForPackages) return NO_ALLOW_OFFER;
  const eachTime =
    shellAllowSegments(command) === undefined ? { asksEachTime: true as const } : undefined;
  if (flagged) return { ...NO_ALLOW_OFFER, ...eachTime };
  const { allowedCommands, workspaceRoot } = input;
  const start = shellStartDirectory(workspaceRoot, input.shellReach?.startDirectory, parsedArgs);
  if (onlyNetworkAsks(input, facts, start)) return NO_ALLOW_OFFER;
  const reach = grantedReach(input, start);
  const unanswered = shellSegmentsNotAllowed(
    splitShellCommandSegments(command.trim()),
    allowedCommands,
    workspaceRoot,
    reach
  );
  const answering = (prefixes: string[]): string[] => {
    const stored = [...allowedCommands, ...prefixes];
    const everywhere = [...(reach.everywhere ?? []), ...prefixes];
    return isShellCommandAllowed(command, stored, workspaceRoot, { ...reach, everywhere })
      ? prefixes
      : [];
  };
  const suggestedPrefixes = answering(suggestShellCommandAllowPrefixes(command, unanswered));
  const programs = answering(suggestProgramAllowPrefixes(unanswered));
  const widens = programs.some((program) => !suggestedPrefixes.includes(program));
  return {
    suggestedPrefixes,
    programPrefixes: widens ? programs : [],
    ...(suggestedPrefixes.length === 0 ? eachTime : undefined)
  };
}

/** The ask for a write into a consent-bearing config: it always reaches the user. */
export function consentWriteAsk(
  toolName: string,
  consentWrite: { message: string; messagePhrase?: DisplayPhrase },
  parsedArgs: Record<string, unknown>
): Extract<PermissionAskPreflight, { kind: "ask" }> {
  return {
    kind: "ask",
    prompt: {
      toolName,
      command: "",
      commandSegments: [],
      displayReason: consentWrite.message,
      displayReasonPhrase: consentWrite.messagePhrase ?? textPhrase(consentWrite.message),
      ...NO_ALLOW_OFFER,
      safety: { level: "none", scope: "unknown", matched: "", reason: "" },
      safetyWarning: "",
      safetyWarningPhrase: undefined,
      safetyLevel: undefined,
      rememberPathPrefix: undefined,
      flagged: true,
      purpose: readToolCallPurpose(toolName, parsedArgs),
      rememberRule: undefined
    }
  };
}

/** What the classification of one call settled, handed to the dialog builder. */
export interface AskFacts {
  toolName: string;
  policyToolName: string;
  parsedArgs: Record<string, unknown>;
  command: string;
  forced: boolean;
  escalate: boolean;
  safety: ShellSafetyVerdict;
  flagged: boolean;
  /** `flagged` without the wish to leave the sandbox. */
  safetyFlagged: boolean;
  workspaceFileAccess: ReturnType<typeof classifyWorkspaceShellFileAccess> | null;
  privateHosts: string[];
  safetyWarningPhrase: ReturnType<typeof shellSafetyWarningPhrase>;
}

/** The dialog's plain reason: the asked reason, the command, or what the tool does. */
function plainReasonPhrase(
  input: PermissionAskPreflightInput,
  facts: AskFacts,
  rememberPathPrefix: string | undefined
): DisplayPhrase {
  // A forced ask leads with the reason it was forced for (the data-flow or
  // egress phrase): the command, if any, stays visible in its own field.
  const leadsWithAskReason =
    input.askReason &&
    (rememberPathPrefix || input.opensFolders || (facts.forced && input.askReasonPhrase));
  if (leadsWithAskReason) return askReasonPhraseOf(input);
  if (facts.command) return textPhrase(facts.command);
  return nonCommandPermissionReasonPhrase(facts.policyToolName, facts.parsedArgs, {
    ...(input.browserPage ? { browserPage: input.browserPage } : {}),
    ...(facts.policyToolName === "update_project_instructions" && input.workspaceRoot
      ? { replacedInstructionsChars: chatProjectInstructionsLength(input.workspaceRoot) }
      : {})
  });
}

/** The "always" offer: a widening keeps the sandbox on and answers no later call, so a forced ask offers it as the narrower yes. */
function offeredRememberRule(
  input: PermissionAskPreflightInput,
  facts: AskFacts
): PermissionRememberRule | undefined {
  const { toolName, parsedArgs, command, forced, escalate, safety } = facts;
  const offered = { credentialFiles: [], hosts: [...(input.offeredHosts ?? [])] };
  const rememberable = command !== "" && isPermanentlyAllowable(safety);
  const shellRule = !rememberable
    ? undefined
    : escalate
      ? sessionEscalationRule(
          command,
          input.pendingSandboxWidening?.(command),
          input.workspaceRoot,
          shellStartDirectory(input.workspaceRoot, input.shellReach?.startDirectory, parsedArgs)
        )
      : (wideningRule(offered) ??
        shellCommitRememberRule(
          input,
          command,
          shellStartDirectory(input.workspaceRoot, input.shellReach?.startDirectory, parsedArgs)
        ));
  if (input.asksForPackages && !shellRule) return wideningRule(offered);
  if (forced) {
    return shellRule && parseWideningRule(shellRule.rule) ? shellRule : input.owedChatRule;
  }
  return askRememberRule(toolName, parsedArgs, input.browserPage, input.workspaceRoot) ?? shellRule;
}

/** The dialog for a call no standing consent answered. */
export function buildAskVerdict(
  input: PermissionAskPreflightInput,
  facts: AskFacts
): PermissionAskPreflight {
  const { toolName, parsedArgs, command, forced, escalate, safety, flagged } = facts;
  const { workspaceFileAccess, privateHosts, safetyWarningPhrase } = facts;
  const safetyWarning = safetyWarningPhrase ? renderBasePhrase(safetyWarningPhrase) : "";
  const rememberPathPrefix = escalate ? undefined : input.rememberPathPrefix;
  const rememberRule = offeredRememberRule(input, facts);
  // A forced ask (untrusted data, a rule that says ask) answers this call only.
  const sites =
    toolName === "browser" && !forced
      ? browserChatSiteRules(parsedArgs, input.browserPage, input.workspaceRoot)
      : undefined;
  const leading = askDisplayPhrase(plainReasonPhrase(input, facts, rememberPathPrefix), {
    toolName,
    escalate,
    workspaceFileAccess,
    privateHosts,
    rememberRule
  });
  const displayReasonPhrase = sites?.hosts.length
    ? joinedPhrase("ask.layout.paragraphs", [
        leading,
        phrase("ask.permission.browser_chat_grant", { hosts: sites.hosts.join(", ") })
      ])
    : leading;
  return {
    kind: "ask",
    ...(workspaceFileAccess ? { denyCode: "workspace_file_access" as const } : {}),
    prompt: {
      toolName,
      command,
      commandSegments: command ? splitShellCommandDisplaySteps(command) : [],
      displayReason: renderBasePhrase(displayReasonPhrase),
      displayReasonPhrase,
      ...(sites?.rules.length ? { chatSiteRules: sites.rules } : {}),
      ...offeredAllowPrefixes(input, facts, !!parseWideningRule(rememberRule?.rule ?? "")),
      ...(input.generalChats ? { generalChats: true as const } : {}),
      safety,
      safetyWarning,
      safetyWarningPhrase,
      safetyLevel: safetyWarning ? safety.level : undefined,
      rememberPathPrefix,
      flagged,
      purpose: readToolCallPurpose(toolName, parsedArgs),
      ...mcpFieldsOf(input, toolName, parsedArgs),
      rememberRule,
      ...(escalate && command && !parseWideningRule(rememberRule?.rule ?? "")
        ? { leavesSandbox: true as const }
        : {})
    }
  };
}

/**
 * An MCP call's arguments as the form the dialog shows, read through the
 * tool's input schema, and the tool's sentence with the call's values.
 */
function mcpFieldsOf(
  input: PermissionAskPreflightInput,
  toolName: string,
  parsedArgs: Record<string, unknown>
): { fields?: PermissionFieldPhrases[]; sentences?: ToolSentences } {
  if (!toolName.startsWith("mcp_")) return {};
  const fields = mcpArgumentFields(parsedArgs, input.mcpToolFacts?.(toolName)?.inputSchema);
  const sentences = fillMcpToolSentences(input.mcpToolSentences?.(toolName), parsedArgs);
  return { ...(fields.length > 0 ? { fields } : {}), ...(sentences ? { sentences } : {}) };
}
