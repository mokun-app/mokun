/**
 * The guidance the model reads next to a sandbox denial: what the adapter
 * withholds, what works inside it, and when to escalate.
 */
import type { OsSandboxHelper } from "./os-sandbox-readiness.js";
import { PACKAGE_DOWNLOADS } from "./network-policy.js";
import { windowsLoopbackClosed } from "./windows-sandbox-session.js";
import { splitShellCommandSegments, segmentCommandWord } from "./shell/shell-command-segments.js";
import type { SandboxWidening, ReadOnlyDocument } from "./types.js";
import { SWIFT_IN_SANDBOX_FLAG, XCODE_IN_SANDBOX_SETTING } from "./in-sandbox-switches.js";
import {
  SCHANNEL_TLS_DENIAL,
  LAUNCH_REFUSAL_SHAPE,
  showsChildLaunchCrash,
  deniedResourceOf,
  NUGET_AUDIT_FAILURE,
  SIMULATOR_SERVICE_DENIAL,
  NESTED_SANDBOX_DENIAL
} from "./denial-signatures.js";
import {
  deniedCredentialFile,
  deniedRepositoryFolder,
  deniedSocketPaths,
  deniedReadOnlyDocuments,
  deniedToolHomeFixes,
  FILESYSTEM_DENIAL_LINE_RE
} from "./denial-targets.js";

const NEUTRAL_FACTS = [
  "writes stay in the workspace, temp folders and toolchain caches",
  "the user's folders outside the project are closed until the user opens one",
  "credential folders such as ~/.ssh are hidden",
  "outbound network reaches at most the package registries, once the user allowed downloads in this project, unless Settings allows full network"
];

const ADAPTER_FACTS: Record<OsSandboxHelper, string[]> = {
  "sandbox-exec": [
    "local ports of proxies, model servers and Mokun itself are closed",
    "launching applications, through `open` or their own binary, is closed",
    "certificate checks through the macOS trust service (Go and .NET HTTPS) are closed"
  ],
  bwrap: [
    "files outside the workspace are read-only",
    "the network namespace is private, so a dev server is not reachable from the browser pane"
  ],
  "srt-win": [
    "the shell runs as a separate sandbox account: it reads the user's profile only when the sandbox setup granted that (credential stores never), and writes only the workspace, temp folders and toolchain caches",
    "clients built on Windows' own TLS (Schannel) cannot make HTTPS requests"
  ]
};

/** What the adapter withholds; on Windows the installed fence decides whether localhost is among it. */
function adapterFacts(helper: OsSandboxHelper | undefined): string[] {
  if (!helper) return [];
  return helper === "srt-win" && windowsLoopbackClosed()
    ? [...ADAPTER_FACTS[helper], "servers on localhost are not reachable"]
    : ADAPTER_FACTS[helper];
}

const FETCH_CLIENTS = new Set(["curl", "wget"]);

/**
 * A sandboxed `curl` / `wget` that was denied (or any client whose Schannel
 * handshake failed) is a fetch the runtime's own
 * tools can do without leaving the sandbox. Names only tools in `offered`: with
 * no offered set (or none of the two in it) the steer is silent.
 */
function fetchSteer(
  command: string | undefined,
  output: string | undefined,
  offered: ReadonlySet<string> | undefined
): string {
  if (!offered) return "";
  const fetches =
    (output !== undefined && SCHANNEL_TLS_DENIAL.test(output)) ||
    (command !== undefined &&
      splitShellCommandSegments(command).some((segment) =>
        FETCH_CLIENTS.has(segmentCommandWord(segment))
      ));
  const tools = ["web_fetch", "download_file"].filter((tool) => offered.has(tool));
  if (!fetches || tools.length === 0) return "";
  const names = tools.map((tool) => `\`${tool}\``).join(" / ");
  return `For a page or file fetch, use ${names} first — they are not bound by the shell's network policy; escalate only if they cannot do it. `;
}

const PAGE_VIEW_TOOLS = ["workspace_browser_verify", "browser"];

/** An application launch that cannot work here is often a headless browser run for a page check. */
function launchSteer(output: string | undefined, offered: ReadonlySet<string> | undefined): string {
  if (!output || !offered) return "";
  if (!LAUNCH_REFUSAL_SHAPE.test(output) && !showsChildLaunchCrash(output)) return "";
  const tools = PAGE_VIEW_TOOLS.filter((tool) => offered.has(tool));
  if (tools.length === 0) return "";
  const names = tools.map((tool) => `\`${tool}\``).join(" / ");
  return `To look at a page or take its screenshot, use ${names} first — they run outside the shell; escalate only if they cannot do it. `;
}

function credentialNote(output: string | undefined, facts: SandboxWidening | undefined): string {
  const file = output ? deniedCredentialFile(output) : undefined;
  if (!file) return "";
  const widenable = (facts?.credentialFiles.length ?? 0) > 0;
  const outcome = widenable
    ? "the user is asked and can allow reading it for this project while the sandbox stays on"
    : "the user is asked and can allow it for this chat, and the run then leaves the sandbox";
  return `\`${file}\` is a credential file: the OS sandbox keeps it closed to the shell, whatever the command is, so a program that loads it fails here. Retry with escalate=true when the command needs it (a dev server reading its \`.env\`): ${outcome}. Otherwise do not read it. `;
}

/** An application a script started aborts without a word about the sandbox: say that nothing is wrong with it. */
function childLaunchNote(helper: OsSandboxHelper | undefined, output: string | undefined): string {
  if (helper !== "sandbox-exec" || !output || !showsChildLaunchCrash(output)) return "";
  return "The application this command started aborted because the sandbox closes the window server and LaunchServices; its installation and version are fine, and another application bundle aborts the same way. ";
}

function hostNote(facts: SandboxWidening | undefined): string {
  if (!facts || facts.hosts.length === 0) return "";
  const hosts = facts.hosts
    .map((host) => (host === PACKAGE_DOWNLOADS ? "the package registries" : `\`${host}\``))
    .join(", ");
  return `The sandbox's proxy refused ${hosts}. Retry with escalate=true when the command needs ${facts.hosts.length === 1 ? "it" : "them"}: the user is asked and can allow ${facts.hosts.length === 1 ? "it" : "them"} for this project while the sandbox stays on. `;
}

function userFolderNote(target: string | undefined): string {
  if (!target) return "";
  return `\`${target}\` lies in the user's folders outside the project, which the shell reads only when the user opens them. If the task needs it, send the command again with the folder spelled out in it (\`ls <folder> && …\` does that for a program that reaches it by itself): the user is asked and can open it once or for this project, and the sandbox stays on. A command that changes something there needs escalate=true instead. `;
}

function repositoryNote(output: string | undefined, cwd: string | undefined): string {
  const folder = output && cwd ? deniedRepositoryFolder(output, cwd) : undefined;
  if (!folder) return "";
  return `\`${folder}\` holds a git repository whose hooks and config the OS sandbox protects, so it cannot be moved or deleted from the shell. Retry with escalate=true when that is intended: the user is asked first. `;
}

function socketNote(
  output: string | undefined,
  cwd: string | undefined,
  pinned: readonly string[] | undefined
): string {
  if (!output || !pinned || pinned.length === 0) return "";
  const { sockets, certain } = deniedSocketPaths(output, cwd, pinned);
  if (sockets.length === 0) return "";
  const names = sockets.map((socket) => `\`${socket}\``).join(", ");
  const holds = `running program holds ${sockets.length === 1 ? "a socket" : "sockets"} at ${names}`;
  const kept = `the sandbox keeps ${sockets.length === 1 ? "it" : "them"} and the folders above in place until that program has stopped`;
  return certain
    ? `A ${holds}: ${kept}. `
    : `If this was a move or delete, a possible cause is that a ${holds}: ${kept}. `;
}

function documentNote(
  output: string | undefined,
  cwd: string | undefined,
  documents: readonly ReadOnlyDocument[] | undefined
): string {
  if (!output || !documents || documents.length === 0) return "";
  const denied = deniedReadOnlyDocuments(output, cwd, documents);
  if (denied.length === 0) return "";
  const names = denied.map((document) => document.name).join(", ");
  return `${names} ${denied.length === 1 ? "is a project document" : "are project documents"} kept In context, which is read-only for Mokun: the shell cannot write, delete or rename ${denied.length === 1 ? "it" : "them"}. Do not escalate to get around that: write the changed version as a new file, or ask the user to take the document out of context in the project's files first. `;
}

const LOCAL_DATABASE_SOCKET = /\/\.s\.PGSQL\.\d+|\/(?:mysql|mysqld)\.sock\b/;

function toolHomeNote(output: string | undefined): string {
  const fixes = output ? deniedToolHomeFixes(output) : [];
  if (fixes.length === 0) return "";
  return `That folder is not writable from the shell; no escalate needed: ${fixes.join("; ")}. `;
}

/** A denied unix socket of a local database: on macOS loopback TCP is open to the shell. */
function databaseSocketNote(
  helper: OsSandboxHelper | undefined,
  output: string | undefined
): string {
  if (helper !== "sandbox-exec" || !output) return "";
  if (!LOCAL_DATABASE_SOCKET.test(output) || !FILESYSTEM_DENIAL_LINE_RE.test(output)) return "";
  return "The shell cannot use that unix socket, but loopback TCP works: connect to 127.0.0.1 with the server's port instead. ";
}

/** git's own words when the config file of a repository is closed to it. */
const GIT_CONFIG_DENIED_RE =
  /could not (?:write|lock) config file .*(?:Operation not permitted|Permission denied|Read-only file system)/i;

/**
 * The sandbox keeps a repository's config closed; git then skips that write
 * and often still finishes the rest (`git switch` moves the branch and only
 * the upstream is missing), so the model must not read the denial as "nothing
 * happened".
 */
function gitConfigNote(output: string | undefined): string {
  if (!output || !GIT_CONFIG_DENIED_RE.test(output)) return "";
  return "git could not write `.git/config`, which the sandbox keeps closed because that file also names programs git runs; whatever else the command does was not held back, so check its state before repeating it. To write the missing entry (a branch upstream, a remote), run that one git command again with escalate=true: the user is asked first. An author identity needs no entry and no escalate: give it to the commit itself (`git -c user.name='…' -c user.email='…' commit …`). ";
}

function credentialHelperNote(output: string | undefined): string {
  if (!output || deniedResourceOf(output) !== "credential") return "";
  return `The command found no sign-in it may use: the sandbox hides the keychain and credential stores such as ~/.git-credentials and the gh config, and opening the network does not change that. Retry the plain command with escalate=true when it needs them: the user is asked first. Do not read or pass a token yourself. `;
}

/**
 * A restore whose packages are all in the local cache only goes online for the
 * vulnerability audit; turning the audit off keeps that build inside the sandbox.
 */
function nugetAuditNote(helper: OsSandboxHelper | undefined, output: string | undefined): string {
  if (helper !== "sandbox-exec" || !output) return "";
  if (!NUGET_AUDIT_FAILURE.test(output)) return "";
  return "NuGet's vulnerability audit fetches its data over HTTPS, and the sandbox closes the macOS trust service that checks certificates; no escalate needed when the packages are already in the local cache: add `-p:NuGetAudit=false` to the dotnet command. ";
}

/**
 * Simulator runs have no in-sandbox form: they need the user's permission to leave it.
 * Compiling has one, so a build that got as far as the compiler is not sent out of the sandbox
 * for the service lines `xcodebuild` prints beside it.
 */
function simulatorNote(helper: OsSandboxHelper | undefined, output: string | undefined): string {
  if (helper !== "sandbox-exec" || !output || !SIMULATOR_SERVICE_DENIAL.test(output)) return "";
  if (NESTED_SANDBOX_DENIAL.test(output)) return "";
  return "The iOS simulator services are closed in this sandbox, so a test, or a build for one named simulator, cannot run here. To only compile, no escalate is needed: `xcodebuild build -destination 'generic/platform=iOS Simulator'`. To run on a simulator, run the same command again with escalate=true: the user is asked first. A parse-only check (`swiftc -parse`) does not type-check the change. ";
}

/** Windows' TLS stack has no in-sandbox form; clients with their own TLS do. */
function schannelNote(helper: OsSandboxHelper | undefined, output: string | undefined): string {
  if (helper !== "srt-win" || !output || !SCHANNEL_TLS_DENIAL.test(output)) return "";
  return "Windows' own TLS stack (Schannel) cannot complete a handshake in this sandbox, so a client built on it (System32 `curl.exe`, PowerShell `Invoke-WebRequest`, .NET `HttpClient` / NuGet, winget, cargo's libcurl) fails on every HTTPS host. Use a client with its own TLS (Python, Node, git) instead; a libcurl build with several TLS backends already runs with `CURL_SSL_BACKEND=openssl`. ";
}

/** A nested Seatbelt sandbox has a switch that keeps the run inside this one. */
function nestedSandboxNote(
  helper: OsSandboxHelper | undefined,
  output: string | undefined
): string {
  if (helper !== "sandbox-exec" || !output || !NESTED_SANDBOX_DENIAL.test(output)) return "";
  return `The program tried to start its own macOS sandbox, which cannot run inside this one; no escalate needed: run it again with its switch for that (SwiftPM: \`swift build ${SWIFT_IN_SANDBOX_FLAG}\`, the same for \`swift test\` and \`swift run\`; Xcode: add \`${XCODE_IN_SANDBOX_SETTING}\` to \`xcodebuild build\`). The shell stays contained. Only your own calls need the switch: the user's terminal does not, so keep it out of the project's scripts and docs. `;
}

/**
 * The escalate guidance; the adapter's facts join it when the containment is
 * known. A fix that works inside the sandbox leads, and escalate is then the
 * fallback.
 */
export function sandboxEscalateHint(
  helper?: OsSandboxHelper,
  fetch?: {
    command?: string;
    offeredTools?: ReadonlySet<string>;
    output?: string;
    cwd?: string;
    /** What this denial named (`sandboxDenialFacts`), when the caller could resolve it. */
    facts?: SandboxWidening;
    /** Project documents this spawn kept read-only. */
    readOnlyDocuments?: readonly ReadOnlyDocument[];
    /** `ShellContainment.pinnedSocketPaths` of this spawn. */
    pinnedSocketPaths?: readonly string[];
    /** The path of a closed user folder the run could not read (`unreadableUserPath`). */
    unreadablePath?: string;
  }
): string {
  const facts = [...NEUTRAL_FACTS, ...adapterFacts(helper)];
  const steer = `${fetchSteer(fetch?.command, fetch?.output, fetch?.offeredTools)}${launchSteer(fetch?.output, fetch?.offeredTools)}`;
  const inSandbox = `${nestedSandboxNote(helper, fetch?.output)}${nugetAuditNote(helper, fetch?.output)}${schannelNote(helper, fetch?.output)}${toolHomeNote(fetch?.output)}${databaseSocketNote(helper, fetch?.output)}`;
  // A note about what was denied already says whether and how to escalate (or
  // that escalating is wrong, for a read-only document): the generic sentence
  // beside it would contradict it.
  const specific = `${userFolderNote(fetch?.unreadablePath)}${simulatorNote(helper, fetch?.output)}${credentialNote(fetch?.output, fetch?.facts)}${hostNote(fetch?.facts)}${documentNote(fetch?.output, fetch?.cwd, fetch?.readOnlyDocuments)}${repositoryNote(fetch?.output, fetch?.cwd)}${credentialHelperNote(fetch?.output)}${gitConfigNote(fetch?.output)}`;
  const escalate = specific
    ? ""
    : inSandbox
      ? "Only if that does not work, retry with escalate=true to leave the sandbox after a permission prompt. "
      : "Retry with escalate=true to leave the sandbox after a permission prompt — e.g. git push over SSH. ";
  return `${inSandbox}${childLaunchNote(helper, fetch?.output)}OS sandbox denied a path, device, or network (${facts.join("; ")}). ${specific}${socketNote(fetch?.output, fetch?.cwd, fetch?.pinnedSocketPaths)}${steer}${escalate}Stay inside the project; do not treat the shell tool as unavailable.`;
}

/**
 * The note for a command that did not fail although the proxy refused it these
 * hosts: which ones, how the user can open them, and which tool fetches without
 * the shell.
 */
export function refusedHostsHint(
  hosts: readonly string[],
  fetch: { command?: string; offeredTools?: ReadonlySet<string> }
): string {
  const steer = fetchSteer(fetch.command, undefined, fetch.offeredTools);
  return `${hostNote({ credentialFiles: [], hosts: [...hosts] })}${steer}`.trimEnd();
}
