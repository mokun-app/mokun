/**
 * The provenance "ask" — turn a data-flow hit into a permission question.
 *
 * The high-risk guard hard-blocks an action whose text reuses untrusted content
 * (shingle or semantic overlap). When a dialog channel exists, the user should
 * answer for it instead of the run failing closed: this reuses the SAME
 * assessment the guard runs and returns the catalog phrase the permission
 * middleware asks with. One assessment, two call sites (guard admits, middleware
 * asks) — never a second detector.
 */

import type {
  ProviderMessage,
  ProviderToolCall
} from "../../provider/openai-compatible-gateway.js";
import type { DisplayPhrase } from "../../contracts/presentation-types.js";
import { joinedPhrase, phrase, textPhrase } from "../../display-catalog/render-phrase.js";
import { parseShellCommandFromToolCall } from "./verification-pre-guards.js";
import type {
  OfferedSources,
  ResultOrigin,
  UntrustedContentLedger
} from "./untrusted-content-ledger.js";
import { runnerTargets } from "./shell-retrieval.js";
import { lineInstallsPackages } from "./shell-network-clients.js";
import type { EmbeddingProvider } from "../../embeddings/embedding-provider.js";
import {
  assessShellHighRiskAction,
  closedSandboxReaches,
  LOCAL_SHELL_REUSE_KEY,
  mayReuseAllowedContent,
  shellCallHeldBySandbox,
  shellSemanticOverlap,
  shellTextToJudge
} from "./shell-high-risk-action.js";
import { PROVENANCE_NEAR_MISS_FLOOR, type HighRiskAssessment } from "./high-risk-action-guard.js";
import {
  assessWriteHighRiskAction,
  buildPersistentWriteOverlap
} from "./write-high-risk-action.js";
import { standingTextPreview } from "./persistent-instruction-sinks.js";
import { assessEgressAction, assessFileEgress } from "./egress-destination-policy.js";
import {
  embedProvenanceQuery,
  SEMANTIC_PROVENANCE_NEAR_MISS_FLOOR
} from "./semantic-provenance.js";

export interface UntrustedFlowAskInput {
  ledger: UntrustedContentLedger;
  provider: EmbeddingProvider | undefined;
  trustedMessages: ProviderMessage[];
  toolCall: ProviderToolCall;
  /** The workspace a scheme-less browser address is looked up in. */
  workspaceRoot?: string | undefined;
  /** The chat's working folder: the write tools resolve relative paths there. */
  workingFolder?: string | null | undefined;
  /** Told the scores a question rests on, so a wrong question can be diagnosed from the trace. */
  onAsk?: ((hit: { subject: string; assessment: HighRiskAssessment }) => void) | undefined;
  /** The OS sandbox is closed for this chat's shell: a shell hit it holds is not asked. */
  shellSandboxClosed?: boolean | undefined;
  /** The OS sandbox is active with its network closed (it may hold widenings): a yes may cover later contained commands. */
  shellNetworkClosed?: boolean | undefined;
  /** Hosts the user opened for this chat's shell (its widening): they count as hosts the user gave. */
  grantedHosts?: readonly string[] | undefined;
  /** Origins this chat's own running servers listen on. */
  ownServerOrigins?: readonly string[] | undefined;
  /** Told a shell hit the sandbox held instead of the user answering. */
  onHeld?: ((hit: { subject: string; assessment: HighRiskAssessment }) => void) | undefined;
}

/** The data-flow check of one call, told whether the chat's shell runs in the closed OS sandbox. */
export type UntrustedFlowCheck = (
  toolCall: ProviderToolCall,
  facts: {
    shellSandboxClosed: boolean;
    shellNetworkClosed: boolean;
    ownServerOrigins?: readonly string[];
  }
) => Promise<DisplayPhrase | undefined>;

/** Where a reused text came from, as a phrase that follows "from": the page, the tool, or web / tool results at large. */
export function sourcePhrase(origin: ResultOrigin | undefined): DisplayPhrase {
  if (origin?.url) return textPhrase(origin.url);
  return origin
    ? phrase("result.provenance.source_tool", { tool: textPhrase(origin.tool) })
    : phrase("result.provenance.source_unknown");
}

/** The expand-only line of a write card that reused untrusted text. */
export function reusedLinePhrase(origin: ResultOrigin | undefined): DisplayPhrase {
  return phrase("result.provenance.reused", { source: sourcePhrase(origin) });
}

/** The one source a yes would allow, or the general phrase when it covers several or an unnamed one. */
function offeredSourcePhrase(offered: OfferedSources): DisplayPhrase {
  const [first] = offered.origins;
  const single =
    offered.unattributed === 0 &&
    first !== undefined &&
    offered.origins.every((o) => o.tool === first.tool && o.url === first.url);
  return sourcePhrase(single ? first : undefined);
}

/** Where a stored source must be to count as what an asked text reused. */
const REUSE_FLOORS = {
  lexical: PROVENANCE_NEAR_MISS_FLOOR,
  semantic: SEMANTIC_PROVENANCE_NEAR_MISS_FLOOR
};

/**
 * The question names what the command does that is worth the user's answer:
 * it runs a file fetched from untrusted content, installs packages, or reaches
 * a host that only web or tool results named. Any other hit is the generic
 * reuse question.
 */
function shellRiskQuestion(
  ledger: UntrustedContentLedger,
  command: string,
  assessment: HighRiskAssessment
): DisplayPhrase {
  const detail = textPhrase(command);
  if (runnerTargets(command).some((target) => ledger.hasTaintedPath(target))) {
    return phrase("ask.permission.untrusted_shell_download_run", { detail });
  }
  if (lineInstallsPackages(command))
    return phrase("ask.permission.untrusted_shell_install", { detail });
  const hosts = assessment.foreignHosts ?? [];
  return hosts.length > 0
    ? phrase("ask.permission.untrusted_shell_host", { host: hosts.join(", "), detail })
    : phrase("ask.permission.untrusted_data_flow", { detail });
}

/**
 * The question for a shell command that reuses untrusted content. A yes keeps
 * the hosts it named for the chat (`settleOffer`), and for a local command also
 * the sources it reused; the question says so.
 */
async function shellAskPhrase(
  input: UntrustedFlowAskInput,
  command: string,
  networkContained: boolean,
  assessment: HighRiskAssessment
): Promise<DisplayPhrase> {
  const parts: [DisplayPhrase, ...DisplayPhrase[]] = [
    shellRiskQuestion(input.ledger, command, assessment)
  ];
  const hosts = assessment.foreignHosts ?? [];
  if (hosts.length > 0) {
    input.ledger.offerEgressHosts(input.toolCall.id, hosts);
    parts.push(phrase("ask.permission.untrusted_host_grant", {}));
  }
  if (mayReuseAllowedContent(command, input.ledger, networkContained)) {
    const judged = shellTextToJudge(command);
    const vectors = input.provider ? await embedProvenanceQuery(input.provider, judged) : null;
    await input.ledger.offerContentReuse(
      input.toolCall.id,
      { path: LOCAL_SHELL_REUSE_KEY, text: judged },
      vectors ?? [],
      REUSE_FLOORS
    );
    parts.push(phrase("ask.permission.untrusted_shell_reuse_grant", {}));
  }
  return joinedPhrase("ask.layout.paragraphs", parts);
}

/** The question for a blocked shell command; undefined when the shell check lets it pass. */
async function shellFlowAsk(
  input: UntrustedFlowAskInput,
  command: string,
  networkContained: boolean
): Promise<DisplayPhrase | undefined> {
  const semanticOverlap = await shellSemanticOverlap(
    input.provider,
    input.ledger,
    command,
    networkContained
  );
  const shell = assessShellHighRiskAction({
    command,
    trustedMessages: input.trustedMessages,
    ledger: input.ledger,
    heldBySandbox: shellCallHeldBySandbox(input.toolCall, input.shellSandboxClosed === true),
    networkContained,
    ...(input.ownServerOrigins ? { ownServerOrigins: input.ownServerOrigins } : {}),
    ...(semanticOverlap !== undefined ? { semanticOverlap } : {})
  });
  if (shell.heldBySandbox) input.onHeld?.({ subject: "shell-command", assessment: shell });
  if (shell.shouldBlock) {
    input.onAsk?.({ subject: "shell-command", assessment: shell });
    return await shellAskPhrase(input, command, networkContained, shell);
  }
  return undefined;
}

/** The question for an unverified destination the user may allow. */
function egressFlowAsk(
  input: UntrustedFlowAskInput,
  networkContained: boolean
): DisplayPhrase | undefined {
  const egress = assessEgressAction({
    toolName: input.toolCall.function.name,
    argumentsJson: input.toolCall.function.arguments,
    trustedMessages: input.trustedMessages,
    ledger: input.ledger,
    workspaceRoot: input.workspaceRoot,
    ...(networkContained ? { unreachable: (host: string) => !closedSandboxReaches(host) } : {})
  });
  // The destination is the question: the user sees it, and a yes allows its host for this chat
  // (`settleEgressOffer`, told by the permission decision).
  if (egress.shouldBlock && egress.askable) {
    input.ledger.offerEgressHosts(
      input.toolCall.id,
      egress.unverified.map((entry) => entry.host),
      egress.unverified.map((entry) => entry.url)
    );
    return phrase("ask.permission.untrusted_destination", {
      detail: textPhrase(egress.unverified.map((entry) => entry.url).join("\n"))
    });
  }
  return undefined;
}

/** The question for a written file or persisted field that reuses untrusted content. */
async function writeFlowAsk(input: UntrustedFlowAskInput): Promise<DisplayPhrase | undefined> {
  const site = input.workspaceRoot
    ? { workspaceRoot: input.workspaceRoot, workingFolder: input.workingFolder }
    : undefined;
  const semanticOverlapFor = await buildPersistentWriteOverlap(
    input.provider,
    input.ledger,
    input.toolCall,
    input.trustedMessages,
    site
  );
  const blockedWrite = assessWriteHighRiskAction({
    toolCall: input.toolCall,
    trustedMessages: input.trustedMessages,
    ledger: input.ledger,
    site,
    ...(semanticOverlapFor ? { semanticOverlapFor } : {})
  }).find((write) => write.assessment.shouldBlock);
  if (!blockedWrite) return undefined;
  input.onAsk?.({ subject: blockedWrite.path, assessment: blockedWrite.assessment });
  const source = sourcePhrase(blockedWrite.assessment.reusedFrom);
  // A sink outlives this chat: the question names it and shows what would be kept;
  // text that is published names the sink and shows the text the same way.
  if (blockedWrite.standingInstruction && !blockedWrite.publishes) {
    return phrase("ask.permission.untrusted_standing_instruction", {
      source,
      detail: textPhrase(`${blockedWrite.path}: ${standingTextPreview(blockedWrite.content)}`)
    });
  }
  if (blockedWrite.publishes) {
    return phrase("ask.permission.untrusted_write_publish", {
      source,
      detail: textPhrase(`${blockedWrite.path}: ${standingTextPreview(blockedWrite.content)}`)
    });
  }
  const args = { source, path: blockedWrite.path };
  const host = blockedWrite.assessment.askedForHost;
  const question = blockedWrite.autoRun
    ? phrase(AUTO_RUN_QUESTION[blockedWrite.autoRun], args)
    : host
      ? phrase("ask.permission.untrusted_write_host", { ...args, host })
      : phrase("ask.permission.untrusted_write_instruction", args);
  if (!blockedWrite.reusable) return question;
  // A yes allows where its text came from for the chat's later writes to this file, and the question says so.
  const vectors = input.provider
    ? await embedProvenanceQuery(input.provider, blockedWrite.judged)
    : null;
  const offered = await input.ledger.offerContentReuse(
    input.toolCall.id,
    { path: blockedWrite.path, text: blockedWrite.judged },
    vectors ?? [],
    REUSE_FLOORS
  );
  return joinedPhrase("ask.layout.paragraphs", [
    question,
    phrase("ask.permission.untrusted_reuse_grant", { source: offeredSourcePhrase(offered) })
  ]);
}

/**
 * The ask phrase when this call reuses untrusted content at a high-risk sink
 * (shell command, written file or persistent-instruction sink), else undefined. Best-effort: a missing model
 * falls back to the shingle signal, exactly like the guard.
 */
export async function assessUntrustedFlowAskReason(
  input: UntrustedFlowAskInput
): Promise<DisplayPhrase | undefined> {
  // A question this call id left unanswered earlier offers nothing to this one.
  input.ledger.settleOffer(input.toolCall.id, false);
  input.ledger.noteGrantedHosts(input.grantedHosts ?? []);
  const shellCommand = parseShellCommandFromToolCall(input.toolCall);
  const networkContained =
    shellCommand !== null &&
    shellCallHeldBySandbox(input.toolCall, input.shellNetworkClosed === true);
  if (shellCommand) {
    const asked = await shellFlowAsk(input, shellCommand, networkContained);
    if (asked) return asked;
  }

  const destination = egressFlowAsk(input, networkContained);
  if (destination) return destination;

  const uploads = assessFileEgress({
    toolName: input.toolCall.function.name,
    argumentsJson: input.toolCall.function.arguments,
    ledger: input.ledger
  });
  if (uploads.length > 0) {
    return phrase("ask.permission.untrusted_upload", { detail: textPhrase(uploads.join("\n")) });
  }

  return writeFlowAsk(input);
}

const AUTO_RUN_QUESTION = {
  ci: "ask.permission.untrusted_write_ci",
  hook: "ask.permission.untrusted_write_hook",
  manifest: "ask.permission.untrusted_write_manifest"
} as const;
