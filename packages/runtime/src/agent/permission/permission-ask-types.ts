/**
 * Shapes of the permission-ask preflight: the dialog payload, the verdict and
 * the host context every caller supplies.
 */

import type {
  PermissionRejectCode,
  PermissionResolution
} from "../../permissions/permission-resolution.js";
import type { ApprovalMode } from "../../permissions/approval-mode.js";
import type { OwnedResource } from "../../tools/approval/owned-resource-commands.js";
import type { SandboxWidening } from "../../sandbox/types.js";
import type { BrowserApprovalPage } from "../presentation/formatters/tool-labels-browser-approval.js";
import type { McpToolFacts } from "../../mcp/mcp-tool-ownership.js";
import type { ToolSentences } from "../presentation/mcp-tool-sentences.js";
import type { DisplayPhrase } from "../../contracts/presentation-types.js";
import type { PermissionFieldPhrases } from "../../contracts/permission-presentation.js";
import type {
  ShellReach,
  ShellSafetyLevel,
  ShellSafetyVerdict
} from "../../tools/shell/shell-safety-policy.js";
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";

export type PermissionAskPrompt = {
  toolName: string;
  command: string;
  commandSegments: string[];
  displayReason: string;
  /** The catalog phrase `displayReason` renders (runtime-only; the dialog shows it per UI language). */
  displayReasonPhrase: DisplayPhrase;
  /** Why the call is asked although the approval mode would run it, for a card that shows the call itself. */
  whyPhrase?: DisplayPhrase;
  suggestedPrefixes: string[];
  /** The wide choice: every command of these programs. Empty when it would be the narrow one again. */
  programPrefixes: string[];
  /** No command rule can cover this line (it writes a file or holds another command), so nothing is offered. */
  asksEachTime?: true;
  /** A yes runs the command outside the sandbox: the card asks for exactly that. */
  leavesSandbox?: true;
  /** The chat belongs to no project of the user. */
  generalChats?: true;
  safety: ShellSafetyVerdict;
  safetyWarning: string;
  /** The catalog phrase `safetyWarning` renders (runtime-only). */
  safetyWarningPhrase: DisplayPhrase | undefined;
  safetyLevel: ShellSafetyLevel | undefined;
  rememberPathPrefix: string | undefined;
  flagged: boolean;
  /** Browser allow rules a plain "Allow" of this ask grants for the rest of the chat. */
  chatSiteRules?: string[];
  /**
   * The model's stated reason for the call (`tool-call-purpose.ts`), shown
   * attributed to the agent below `displayReason` — never instead of it.
   */
  purpose: string | undefined;
  /** The call's arguments as read-only form fields, for a tool whose preview is no command (an MCP tool). */
  fields?: PermissionFieldPhrases[];
  /** What the call does in one sentence per language, the call's values filled in. */
  sentences?: ToolSentences;
  /**
   * A settings allow rule the dialog may offer as "always" (`label` names its
   * scope for the button). The client can send back only this exact rule.
   */
  rememberRule: PermissionRememberRule | undefined;
};

export type PermissionRememberRule = { rule: string; label: string };

export type PermissionAskPreflight =
  | { kind: "allow" }
  | { kind: "deny"; resolution: Extract<PermissionResolution, { allowed: false }> }
  | {
      kind: "ask";
      prompt: PermissionAskPrompt;
      /**
       * The rejection code a deny of this ask should carry (the dialog's plain
       * "user denied" would leave the model without the steer the ask showed
       * the human — e.g. workspace_read over a shell `cat`).
       */
      denyCode?: PermissionRejectCode;
    };

/** The pull request a chat looks after, as a push of its branch reads it. */
export interface PullRequestPush {
  number: number;
  branch: string;
  /** The user allowed pushes to it without a question. */
  granted: boolean;
  /** Keeps that answer. */
  allow(): void;
}

export type PermissionAskHostContext = {
  osSandboxActive: boolean;
  shellAutoApprove: boolean;
  allowedCommands: string[];
  /** Shipped commands the user allowed everywhere themselves (`shell-allowlist-store.ts`). */
  shippedEverywhere?: readonly string[];
  /** The chat belongs to no project of the user: a grant "in this project" is one for the general chats. */
  generalChats?: boolean;
  /** Session approval mode (`permissions/approval-mode.ts`); default accept-edits. */
  approvalMode?: ApprovalMode;
  /**
   * Bridged MCP tools the server declared read-only (`readOnlyHint` / host
   * declaration). Plan mode lets only those MCP calls through; absent → none.
   */
  isMcpToolReadOnly?: (toolName: string) => boolean;
  /**
   * What the owning server declared about a bridged MCP tool (annotations,
   * input schema): which question an MCP call owes and how the dialog shows
   * its arguments. Absent → nothing declared.
   */
  mcpToolFacts?: (toolName: string) => McpToolFacts | undefined;
  /** The sentence templates learned for a bridged MCP tool (`mcp-tool-sentences.ts`), by language. */
  mcpToolSentences?: (toolName: string) => ToolSentences | undefined;
  /**
   * The session's open browser page: a `browser` ask names the page it acts on,
   * and host rules (`browser(domain:…)`) match it (`extractPermissionFacts`).
   */
  browserPage?: BrowserApprovalPage;
  chromeBrowserPage?: BrowserApprovalPage;
  /**
   * Local origins this conversation's running dev servers announced
   * (`browser-pane-dev-origins.ts`): browser actions on those pages need no
   * dialog — the user's own app under test.
   */
  devServerOrigins?: readonly string[];
  /**
   * Containers, networks and volumes this conversation created itself
   * (`tools/approval/session-owned-resources.ts`): removing one of those is not
   * flagged as destructive. Absent → none.
   */
  ownedResources?: readonly OwnedResource[];
  /** This conversation's scratch folder (`session-scratch.ts`): an `rm` inside it is not flagged. */
  ownScratchFolder?: string;
  /** Commits need no question of their own: the user ordered them, or nobody is there to ask. */
  commitsAllowed?: boolean;
  /** Absent when the chat looks after no pull request. */
  pullRequestPush?: PullRequestPush;
  /** Where the chat's shell starts and what it may write beyond the workspace; the middleware fills it from the chat's grants. */
  shellReach?: ShellReach;
};

export type PermissionAskPreflightInput = PermissionAskHostContext & {
  toolName: string;
  toolArgumentsJson: string | undefined;
  askReason: string;
  /** The catalog phrase behind `askReason` (a path-boundary verdict's `messagePhrase`). */
  askReasonPhrase?: DisplayPhrase;
  rememberPathPrefix?: string;
  workspaceRoot: string;
  /**
   * The ask is the user's decision for THIS call (a data-flow hit, an egress
   * question, a settings `ask` rule): no auto-approval of any kind answers it —
   * not a control tool, a dev-server page, the sandbox, the allowlist, an
   * approval mode — and no "always" is offered for it, beyond `owedChatRule`.
   * Deny verdicts still apply.
   */
  forced?: boolean;
  /**
   * The chat-scoped answer a forced ask may still offer: its owed ask's own
   * (`OwedAsk.chatRule`), when that ask alone forced the dialog.
   */
  owedChatRule?: PermissionRememberRule;
  /** A deny/ask path rule applies here (`guardsPaths`): an uncontained shell read is asked. */
  pathRulesGuardReads?: boolean;
  /**
   * Prefixes the user allowed for this chat's sandbox escalations
   * (`permissions/session-shell-grants.ts`); held in memory by the chat's
   * permission middleware.
   */
  sessionEscalationPrefixes?: readonly string[];
  /** The `git` tool's commit the user allowed for this chat (`gitGrantKey` values). */
  sessionGitGrants?: readonly string[];
  /** The bridged MCP tools the user allowed for this chat (`sessionMcpRule`). */
  sessionMcpGrants?: readonly string[];
  /** Allow rules for the sites the user already opened to the browser in this chat. */
  sessionBrowserSites?: readonly string[];
  /** The user refused this command, or a near copy of it, since they last wrote: no standing consent answers it. */
  refusedBefore?: (command: string) => boolean;
  /** What denials of this exact command named and the chat has not allowed: offered instead of leaving the sandbox. */
  pendingSandboxWidening?: (command: string) => SandboxWidening;
  /** Hosts the command spells out and the sandbox refuses: a yes to running it opens them with it. */
  offeredHosts?: readonly string[];
  /** The command names folders of the user the sandbox closes: only what answers an outside read answers it. */
  opensFolders?: boolean;
  /** Only the package downloads of the call ask: no standing consent for commands answers it. */
  asksForPackages?: boolean;
  /** The sandbox is open to a credential file here: secret-class findings stay flagged. */
  credentialWidened?: boolean;
  /** Whether the stdin target runs outside the OS sandbox; defaults to the task registry. */
  stdinTargetUnsandboxed?: (workspaceRoot: string, taskId: string) => boolean;
};

/**
 * Controller used by the middleware to resolve "ask" decisions with the user.
 */
export interface PermissionController {
  /**
   * The controller parks one question for several calls (`context.batch`) and
   * answers each of them with it. Without it every call asks for itself.
   */
  readonly parksBatches?: true;
  ask(
    toolCall: ProviderToolCall,
    reason: string,
    lifecycle: { suspend(): void; resume(): void } | undefined,
    context: {
      /**
       * Folder the dialog may offer as "always allow" — set only for a write
       * that left the workspace, which is the case the threat model wants
       * answerable once rather than on every call.
       */
      rememberablePathPrefix?: string;
      /** The sub-agent that made the call — the dialog names it. */
      requestedBy?: { id: string; name: string };
      /** A settings `ask` rule matched: show the dialog even where auto-approval would apply. */
      forceDialog?: boolean;
      /** The catalog phrase behind `reason` (path-boundary asks), for the dialog's UI language. */
      reasonPhrase?: DisplayPhrase;
      /**
       * The plane's own question for this call — its text, safety verdict and
       * the answers it offers (a sandbox widening, a chat grant). A dialog shows
       * it as it is: re-deriving it without the chat's grants offered other answers.
       */
      prompt: PermissionAskPrompt;
      /** The approval mode alone asks (accept-edits would run the call): the dialog may offer switching the chat to it. */
      /** The remembered folder is only read (`AgentState.pendingPermission.readsOutside`). */
      readsOutside?: true;
      modeOnly?: true;
      /** One question for these calls (the first is `toolCall`); `prompt` already lists them. */
      batch?: { toolCallIds: string[] };
      /** Unified diff of what the call changes, shown beside the question. */
      diff?: string;
    }
  ): Promise<boolean | PermissionResolution>;
}
