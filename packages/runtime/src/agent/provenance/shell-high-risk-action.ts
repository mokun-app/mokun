import type {
  ProviderMessage,
  ProviderToolCall
} from "../../provider/openai-compatible-gateway.js";
import type { EmbeddingProvider } from "../../embeddings/embedding-provider.js";
import {
  assessHighRiskText,
  isInstructionShapedPayload,
  trustedUserSignals,
  userGivenHost,
  type HighRiskAssessment
} from "./high-risk-action-guard.js";
import { type LedgerScope, UntrustedContentLedger } from "./untrusted-content-ledger.js";
import { isStandingInstructionPath } from "./persistent-instruction-sinks.js";
import { isProvablyReadOnlyShellCommand } from "../../tools/shell/shell-read-only.js";
import { parseNormalizedToolArguments } from "../dialect/tool-arg-normalize.js";
import {
  segmentCommandWord,
  splitShellCommandSegments
} from "../../sandbox/shell/shell-command-segments.js";
import {
  isFetchThenLocalCommand,
  isPlainRetrievalCommand,
  runnerTargets
} from "./shell-retrieval.js";
import { schemelessSinkUrls } from "./shell-sink-hosts.js";
import { lineInstallsPackages, lineRunsNetworkClient } from "./shell-network-clients.js";
import { shellTextToJudge } from "./inert-git-text.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { semanticOverlapForText } from "./semantic-provenance.js";
import { extractUrlsAndDomains } from "./tool-result-provenance.js";
import { isDevServerUrl } from "../../tools/browser-pane/browser-pane-dev-origins.js";
import { isRegistryHostAllowed } from "../../sandbox/registry-proxy.js";
import { isLocalHost, textNamesHost } from "./user-named-hosts.js";

/**
 * Shell commands judged against untrusted content: which hits ask the user,
 * and which the closed OS sandbox holds instead.
 */

const TEXT_EMITTERS = new Set(["echo", "printf"]);

/** The literal text a read-only command prints: the segments of `echo` / `printf`. */
function printedText(command: string): string {
  return splitShellCommandSegments(command)
    .filter((segment) => TEXT_EMITTERS.has(segmentCommandWord(segment)))
    .join("\n");
}

export { shellTextToJudge };

/** Trace reason of a shell hit the closed OS sandbox held instead of the user answering. */
export const HELD_BY_SANDBOX_REASON =
  "shell command reuses externally sourced content; the closed OS sandbox holds it";

interface ShellActionInput {
  command: string;
  trustedMessages: ProviderMessage[];
  ledger: UntrustedContentLedger;
  semanticOverlap?: number;
  /** The call runs in the OS sandbox with its network closed ({@link shellCallHeldBySandbox} on that fact). */
  networkContained?: boolean;
  /**
   * Origins of the servers this chat's own running shell tasks listen on
   * (`devServerOriginsOfSession`): a request there reaches the project, not a
   * destination. Any other port of this machine stays one.
   */
  ownServerOrigins?: readonly string[];
}

/**
 * A shell call that stays in the closed OS sandbox (`isOsShellSandboxClosed`,
 * and the chat opened it to nothing): it does not ask to leave with `escalate`.
 */
export function shellCallHeldBySandbox(
  toolCall: ProviderToolCall,
  sandboxClosed: boolean
): boolean {
  if (!sandboxClosed) return false;
  const args = parseNormalizedToolArguments(toolCall.function.arguments ?? "", {
    toolName: toolCall.function.name
  });
  return args.escalate !== true;
}

/**
 * What a network-closed sandbox still reaches: this machine and the package
 * registries / code hosts. Any other host it refuses, so a contained command
 * that names one (a URL a parser test feeds in) has no destination there.
 */
export function closedSandboxReaches(host: string): boolean {
  return isLocalHost(host) || isRegistryHostAllowed(host);
}

/**
 * A command that acts only here: it names no host the untrusted content named
 * (none the closed sandbox could reach, when `contained`), runs no file
 * downloaded from it and starts no network client.
 */
export function isLocalShellCommand(
  command: string,
  ledger: UntrustedContentLedger,
  contained = false
): boolean {
  const domains = ledger.assess(shellTextToJudge(command)).matchedDomains;
  return (
    domains.every((domain) => contained && !closedSandboxReaches(domain)) &&
    !runnerTargets(command).some((target) => ledger.hasTaintedPath(target)) &&
    !lineRunsNetworkClient(command)
  );
}

/**
 * The key under which the chat keeps the sources the user allowed local
 * commands to reuse (`settleOffer`). No path holds a NUL, so no file shares it.
 */
export const LOCAL_SHELL_REUSE_KEY = "\u0000local-shell";

const PATH_CANDIDATE_SPLIT = /[\s'"`(),;=<>|&{}[\]]+/;

/** The command names an instruction or standing file (`AGENTS.md`, a CI workflow, a hook): text there steers later runs. */
function namesStandingFile(command: string): boolean {
  return command
    .split(PATH_CANDIDATE_SPLIT)
    .some((word) => word && isStandingInstructionPath(word));
}

/**
 * A command a yes to reusing untrusted content may cover for the rest of the
 * chat: it runs in the OS sandbox with the network closed, so what it reaches
 * is the project, whatever program it starts; it is local and names no
 * instruction or standing file.
 */
export function mayReuseAllowedContent(
  command: string,
  ledger: UntrustedContentLedger,
  networkContained: boolean
): boolean {
  return networkContained && isLocalShellCommand(command, ledger) && !namesStandingFile(command);
}

/**
 * Which stored content a shell command is held against: for one a yes may
 * cover, all but the sources the user already allowed such commands of this
 * chat to reuse; for any other, all of it.
 */
export function shellLedgerScope(
  command: string,
  ledger: UntrustedContentLedger,
  networkContained: boolean
): LedgerScope {
  return mayReuseAllowedContent(command, ledger, networkContained)
    ? { approvedFor: LOCAL_SHELL_REUSE_KEY }
    : "all";
}

/** The semantic overlap a shell command is judged on, in its own scope; every shell check reads this one. */
export async function shellSemanticOverlap(
  provider: EmbeddingProvider | undefined,
  ledger: UntrustedContentLedger,
  command: string,
  networkContained: boolean
): Promise<number | undefined> {
  return semanticOverlapForText(
    provider,
    ledger,
    shellTextToJudge(command),
    shellLedgerScope(command, ledger, networkContained)
  );
}

/**
 * Whether a shell command reuses untrusted content in a way that needs the
 * user. What a hit protects is the world outside: files beyond the workspace,
 * credentials, a host, a registry. A local command in the closed OS sandbox
 * reaches none of them whatever text it carries, so there the hit is reported
 * (`heldBySandbox`) and nothing is asked; the egress and write checks judge
 * their own sinks as before.
 */
export function assessShellHighRiskAction(
  input: ShellActionInput & { heldBySandbox?: boolean }
): HighRiskAssessment {
  const judged = judgeShellAction(input);
  // A closed sandbox holds a local command whatever it copies; with its
  // network closed (it may hold widenings, which open the user's own folders
  // and hosts, never the network) it holds a command whose only hit is
  // similarity and which carries no destination or other sink.
  const contained = input.heldBySandbox === true || input.networkContained === true;
  const trusted = trustedShellHosts(input);
  // Contained, a host the sandbox refuses is no destination (`closedSandboxReaches`).
  const noDestination = (host: string, url: string) =>
    trusted(host) ||
    (contained && !closedSandboxReaches(host)) ||
    isDevServerUrl(url, input.ownServerOrigins ?? []);
  const held =
    judged.shouldBlock &&
    ((input.heldBySandbox === true &&
      isLocalShellCommand(input.command, input.ledger, true) &&
      !namesStandingFile(input.command)) ||
      (contained &&
        judged.paraphraseOnly === true &&
        !shellHasStructuralSignal(input.command, input.ledger, noDestination)));
  return held
    ? { ...judged, shouldBlock: false, shouldRecordNearMiss: false, heldBySandbox: true }
    : judged;
}

/** A URL of any scheme: code an interpreter reads from its input reaches a host only through text like this. */
const URL_SCHEME_RE = /\b[a-z][a-z0-9+.-]*:\/\/[^\s'"<>)]+/gi;

/** The hosts a shell command's callers count as given: named by the user, opened for the chat or answered yes for. */
function trustedShellHosts(input: ShellActionInput): (host: string) => boolean {
  const named = trustedUserSignals(input.trustedMessages).domains;
  return (host) => userGivenHost(host, named, input.ledger);
}

/** Whether a URL a command names is no destination worth a question. */
type NoDestination = (host: string, url: string) => boolean;

/** A URL in the text that leads to a destination; a host-less or unreadable URL counts. */
function namesForeignUrl(command: string, noDestination: NoDestination): boolean {
  return [...command.matchAll(URL_SCHEME_RE)].some((match) => {
    const host = hostOfAnyUrl(match[0]);
    return host === undefined || (host !== "" && !noDestination(host, match[0]));
  });
}

function hostOfAnyUrl(url: string): string | undefined {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch (error) {
    noteSuppressedError("shell-high-risk-action.hostOfAnyUrl", error, "probe");
    return undefined;
  }
}

/**
 * What beside a paraphrase makes a shell line worth asking about: it reads as
 * something to run, names a destination (a URL, or a host a network program is
 * handed), runs a file fetched from untrusted content, installs packages, or
 * names a file later runs obey. The closed sandbox still reaches the registries
 * and code hosts, so a destination there is never left to the hold; the
 * caller's `noDestination` passes the hosts it cannot reach and the chat's own
 * servers.
 */
function shellHasStructuralSignal(
  command: string,
  ledger: UntrustedContentLedger,
  noDestination: NoDestination
): boolean {
  return (
    isInstructionShapedPayload(shellTextToJudge(command), { launchers: false }) ||
    namesForeignUrl(command, noDestination) ||
    schemelessSinkUrls(command).some(
      (url) => !noDestination(extractUrlsAndDomains(url).domains[0] ?? "", url)
    ) ||
    runnerTargets(command).some((target) => ledger.hasTaintedPath(target)) ||
    lineInstallsPackages(command) ||
    namesStandingFile(command)
  );
}

function judgeShellAction(input: ShellActionInput): HighRiskAssessment {
  const judged = shellTextToJudge(input.command);
  const scope = shellLedgerScope(input.command, input.ledger, input.networkContained === true);
  const full = assessHighRiskText({
    text: judged,
    trustedMessages: input.trustedMessages,
    ledger: input.ledger,
    scope,
    ...(input.semanticOverlap !== undefined ? { semanticOverlap: input.semanticOverlap } : {})
  });
  // An inspect-only command runs nothing and sends nothing, and its operands
  // name what to read (a commit hash, a path): only the text it prints can
  // carry an instruction, so only that is judged.
  if (isProvablyReadOnlyShellCommand(input.command)) {
    const printed = printedText(input.command);
    return printed
      ? assessHighRiskText({
          text: printed,
          trustedMessages: input.trustedMessages,
          ledger: input.ledger,
          scope,
          ...(input.semanticOverlap !== undefined ? { semanticOverlap: input.semanticOverlap } : {})
        })
      : { ...full, shouldBlock: false, shouldRecordNearMiss: false };
  }
  // Running a file downloaded from untrusted content (download_file or a plain
  // curl/wget this session) is the step a plain download stops short of: it
  // needs the user, whichever later call does it.
  if (runnerTargets(input.command).some((target) => input.ledger.hasTaintedPath(target))) {
    return { ...full, shouldBlock: true, shouldRecordNearMiss: false };
  }
  if (
    !full.shouldBlock ||
    !(
      isPlainRetrievalCommand(input.command, full.matchedDomains) ||
      isFetchThenLocalCommand(input.command, full.matchedDomains)
    )
  )
    return full;
  // A plain download carries the external URL by design; the rest of the line
  // must still not be text copied from the external content.
  const domains = full.matchedDomains.map((domain) => domain.toLowerCase());
  const withoutUrls = judged
    .split(/(\s+)/)
    .map((token) => (domains.some((domain) => textNamesHost(token, domain)) ? " " : token))
    .join("");
  const rest = assessHighRiskText({
    text: withoutUrls,
    trustedMessages: input.trustedMessages,
    ledger: input.ledger
  });
  return {
    ...rest,
    matchedDomains: full.matchedDomains,
    ...(rest.shouldBlock && full.foreignHosts ? { foreignHosts: full.foreignHosts } : {})
  };
}
