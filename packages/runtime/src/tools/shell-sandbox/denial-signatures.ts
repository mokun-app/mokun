/**
 * What a denial by one OS-sandbox adapter looks like in a command's output —
 * the single owner of that question, and of the escalate guidance the model
 * reads next to it. Texts are the measured output of the adapter's own tools
 * and runtimes (`touch`, `curl`, `ssh`, Node, cmd), not natural language.
 *
 * Two kinds of evidence stay out on purpose: a refused connection
 * (`ECONNREFUSED`) and a timeout say a local server is not running or a host is
 * slow, never that the sandbox blocked it.
 *
 * `DENIAL_SHAPES` is a list of literal texts other clients print, not a
 * classifier: it promises no coverage of a client or locale it does not name,
 * and a match says the output looks like a denial, never why the program
 * failed (a mistyped host name resolves no better offline). A network shape
 * counts only under an offline containment; a filesystem or credential shape
 * counts under any. The refused host an escalate ask offers comes from the
 * registry proxy's own refusals (`sandboxDenialFacts`), never from these texts.
 */
import { statSync } from "node:fs";
import path from "node:path";
import { isCredentialFileName, isCredentialTemplateName } from "../../replay/redaction.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { grantableCredentialFile } from "./credential-deny.js";
import { holdsGitRepository } from "./git-protected-paths.js";
import { segmentCommandWord, splitShellCommandSegments } from "../shell-command-segments.js";
import type { OsSandboxHelper } from "./os-sandbox-readiness.js";
import { windowsLoopbackClosed } from "./windows-sandbox.js";
import type { ReadOnlyDocument, SandboxWidening, ShellContainment } from "./types.js";

/**
 * A program that starts its own Seatbelt sandbox (SwiftPM compiling
 * Package.swift, other build tools) cannot apply it inside this one.
 */
const NESTED_SANDBOX_DENIAL = /\bsandbox_apply: Operation not permitted\b/;

/**
 * The registries stay reachable from the sandbox, so a NuGet source that will
 * not load there failed its certificate check, as the first two say outright.
 */
const TRUST_SERVICE_TLS_DENIAL =
  /\bCSSM_ModuleLoad\(\)|\bbad certificate format\b|\bNU1900\b[^\n]*Unable to load the service index/;

/**
 * The iOS simulator's launchd services (CoreSimulatorService, simdiskimaged)
 * are not granted to the sandbox: `xcodebuild` with a simulator destination
 * and `simctl` fail with these lines, however the build itself went.
 */
const SIMULATOR_SERVICE_DENIAL =
  /\bCoreSimulatorService connection (?:became )?invalid\b|\bCould not kickstart simdiskimaged\b|not connected to CoreSimulatorService\b/;

/**
 * Windows' own TLS stack (Schannel) cannot complete a handshake under the
 * sandbox's restricted token: libcurl prints the credential failure, other
 * Schannel clients the status name or code (their message text is localized).
 */
const SCHANNEL_TLS_DENIAL =
  /\bschannel: AcquireCredentialsHandle failed\b|\bSEC_E_NO_CREDENTIALS\b|\b0x8009030E\b/i;

/** R's refusal to install into a user library the shell may not write (`lib = "…" is not writable`). */
const R_LIBRARY_NOT_WRITABLE = /'lib = "[^"\n]+"' is not writable\b/;

/** NuGet's vulnerability audit (NU1900): it fetches advisory data over HTTPS on every restore. */
const NUGET_AUDIT_FAILURE = /\bNU1900\b/;

/**
 * What the spawn plan prints, with exit 126, instead of running a command that
 * starts an application or `open` (see `launchesWithheldServiceClient`): they
 * need services the Seatbelt profile withholds, and an application aborts
 * without them, which macOS shows the user as a crash dialog.
 */
export const WITHHELD_LAUNCH_REFUSAL =
  "Not run: the macOS shell sandbox closes the window server and LaunchServices, which an application needs to start (and `open` needs to launch one), so launching it here would crash it.";

const LAUNCH_REFUSAL_SHAPE = /Not run: the macOS shell sandbox closes the window server\b/;

/** The executable of an application bundle, as a launcher prints the path it started. */
const APP_BUNDLE_EXECUTABLE = /[^\n/]+\.app\/Contents\/MacOS\//;
/** An abort as launchers word it: Node / Playwright / Python name the signal, sh and bash the trap. */
const ABORTED_PROCESS = /\bSIGABRT\b|\bAbort trap: 6\b/;

/**
 * A program the command started launched an application itself (a test script
 * its browser), which the spawn plan cannot see: the application aborted
 * without the withheld services. Its output names the bundle and the abort.
 */
function showsChildLaunchCrash(output: string): boolean {
  return ABORTED_PROCESS.test(output) && APP_BUNDLE_EXECUTABLE.test(output);
}

interface InSandboxSwitch {
  flag: string;
  subcommands: readonly string[];
  /** The argv already carries a switch of this kind (the harness adds none then). */
  has: (args: readonly string[]) => boolean;
  /** Said up front to a contained command that lacks the switch: it hangs instead of failing. */
  silentHang?: (args: readonly string[]) => string | undefined;
}

const MSBUILD_NODE_SWITCH = /^(?:-{1,2}|\/)(?:m|maxcpucount)(?::(\d+))?$/i;

/**
 * Programs that need a switch of their own inside this Seatbelt sandbox.
 * SwiftPM starts a sandbox of its own, which cannot nest (it fails at once).
 * MSBuild hands a parallel build to worker nodes over sockets it creates in
 * `/tmp`; the sandbox keeps `/tmp` sockets closed (connecting there would
 * also reach nodes started outside it), so the build waits on its nodes
 * until it is killed, without one line of output. One node needs no socket.
 */
const IN_SANDBOX_SWITCHES: Readonly<Record<string, InSandboxSwitch>> = {
  swift: {
    flag: "--disable-sandbox",
    subcommands: ["build", "test", "run", "package"],
    has: (args) => args.includes("--disable-sandbox")
  },
  dotnet: {
    flag: "-m:1",
    subcommands: ["build", "test", "run", "pack", "publish", "msbuild"],
    has: (args) => args.some((arg) => MSBUILD_NODE_SWITCH.test(arg)),
    silentHang: (args) =>
      args.some((arg) => MSBUILD_NODE_SWITCH.exec(arg)?.[1] === "1")
        ? undefined
        : "In this sandbox `dotnet` needs `-m:1`: MSBuild's worker nodes talk over sockets in /tmp, which the sandbox keeps closed, so without it the build waits on them until it is killed, printing nothing. Pass `-m:1` (one node, no socket); no escalate needed."
  }
};

/**
 * `argv` with the program's own switch for running inside Seatbelt, for a
 * command the harness itself runs there (a verify build, the Done gate's test
 * run): without it the program fails before it starts or hangs.
 */
export function withInSandboxSwitch(argv: readonly string[]): string[] {
  const [program, subcommand, ...rest] = argv;
  const entry = program ? IN_SANDBOX_SWITCHES[path.basename(program)] : undefined;
  if (!entry || !subcommand || !entry.subcommands.includes(subcommand)) return [...argv];
  if (entry.has(rest)) return [...argv];
  return [program!, subcommand, entry.flag, ...rest];
}

/**
 * The note for a contained shell command whose program hangs in Seatbelt
 * without its switch; "" when no segment of `command` is one.
 */
export function inSandboxSwitchNote(
  helper: OsSandboxHelper | undefined,
  command: string | undefined
): string {
  if (helper !== "sandbox-exec" || !command) return "";
  for (const segment of splitShellCommandSegments(command)) {
    const program = segmentCommandWord(segment);
    const entry = IN_SANDBOX_SWITCHES[program];
    if (!entry?.silentHang) continue;
    const words = segment.trim().split(/\s+/);
    const at = words.findIndex((word) => path.basename(word).toLowerCase() === program);
    const args = words.slice(at + 1);
    if (at < 0 || !entry.subcommands.includes(args[0] ?? "")) continue;
    const note = entry.silentHang(args.slice(1));
    if (note) return note;
  }
  return "";
}

/** A plain `permission denied` (docker socket, Java-style clients) and Node's `connect EPERM` on a denied port. */
const SHARED_FILESYSTEM_DENIAL = /\bpermission denied\b|\bconnect EPERM\b/i;

/** Seatbelt denies a syscall with EPERM, which every libc words `strerror(EPERM)`. */
const SEATBELT_DENIAL_TEXT = /\boperation not permitted\b/i;

/**
 * A "Permission denied" line naming a file in `Microsoft\\WindowsApps` (either
 * separator): an App Execution Alias, a per-user placeholder for the Store
 * that no other account can run. The sandbox did not refuse it.
 */
const STORE_PLACEHOLDER_DENIAL_LINE =
  /^.*[\\/]Microsoft[\\/]WindowsApps[\\/][^\n]*permission denied.*$|^.*permission denied[^\n]*[\\/]Microsoft[\\/]WindowsApps[\\/].*$/gim;

function withoutStorePlaceholderLines(output: string): string {
  return output.replace(STORE_PLACEHOLDER_DENIAL_LINE, "");
}

/** The one-line hint for an alias placeholder that was "denied", or "" when the output has none. */
export function storePlaceholderNote(output: string): string {
  return new RegExp(STORE_PLACEHOLDER_DENIAL_LINE.source, "im").test(output)
    ? "That name is a Windows Store placeholder (an App Execution Alias), not a program, and not a sandbox denial: call the real interpreter or tool by its other name (`python` instead of `python3`) rather than escalating."
    : "";
}

/** One output line that is exactly a Seatbelt denial (a command that never ran prints nothing else). */
export function isSeatbeltDenialLine(line: string): boolean {
  return SEATBELT_DENIAL_TEXT.test(line);
}

const FILESYSTEM_DENIAL: Partial<Record<OsSandboxHelper, RegExp>> = {
  "sandbox-exec": SEATBELT_DENIAL_TEXT,
  // bubblewrap mounts everything outside the workspace read-only.
  bwrap: /\bread-only file system\b|\bEROFS\b/i,
  // The sandbox account has no ACL on the user's other files.
  "srt-win": /\baccess is denied\b|\bEACCES:/i
};

/**
 * An offline containment fails name resolution and routing instead of
 * refusing: DNS failure codes and texts, unreachable networks, and the
 * Windows firewall fence (`connect EACCES`, WinSock "forbidden by its access
 * permissions"). Through the offline proxy a refused tunnel is `curl: (56)
 * CONNECT tunnel failed, response 403`.
 */
const OFFLINE_NETWORK_DENIAL =
  /\b(?:EAI_AGAIN|ENOTFOUND|ENETUNREACH|EHOSTUNREACH)\b|\bconnect EACCES\b|could not resolve host|temporary failure in name resolution|network is unreachable|in a way forbidden by its access permissions|CONNECT tunnel failed, response 403/i;

type DeniedResource = "network" | "filesystem" | "credential" | "service";

/** A service shape counts only under the adapter whose policy withholds that service. */
type DenialShape = { pattern: Pick<RegExp, "test"> } & (
  | { denied: Exclude<DeniedResource, "service"> }
  | { denied: "service"; helper: OsSandboxHelper }
);

/** Literal output of the named tool (libc `gai_strerror`, Go `net`, JDK, `tunnel`, urllib3, undici, libcurl, git, RubyGems, R). */
const DENIAL_SHAPES: readonly DenialShape[] = [
  // getaddrinfo EAI_NONAME on macOS (Python `socket.gaierror`, curl, ssh), the JDK and Go resolvers.
  { pattern: /nodename nor servname provided, or not known/i, denied: "network" },
  { pattern: /\bjava\.net\.UnknownHostException\b/, denied: "network" },
  { pattern: /\bdial tcp\b[^\n]*\blookup\b[^\n]*\bno such host\b/i, denied: "network" },
  // A refused proxy tunnel as npm (`tunnel`), pip (urllib3), undici and libcurl-based git word it.
  { pattern: /tunneling socket could not be established, statusCode=403/i, denied: "network" },
  { pattern: /\bTunnel connection failed: 403\b/i, denied: "network" },
  { pattern: /\bProxy response \(403\)/i, denied: "network" },
  { pattern: /\bReceived HTTP code 403 from proxy after CONNECT\b/i, denied: "network" },
  // The credential stores are hidden, so a credential helper finds nothing and git cannot prompt.
  {
    pattern:
      /could not read (?:Username|Password) for '[^']*': (?:terminal prompts disabled|Device not configured)/i,
    denied: "credential"
  },
  // ssh finds `~/.ssh` hidden (or denied) when it loads the key.
  {
    pattern: /\bload key\b[^\n]*: (?:no such file or directory|operation not permitted)/i,
    denied: "credential"
  },
  { pattern: /You don't have write permissions for the .+ directory/i, denied: "filesystem" },
  { pattern: R_LIBRARY_NOT_WRITABLE, denied: "filesystem" },
  // Go's macOS verifier asks the trust daemon, a service the Seatbelt profile withholds
  // (errSecInternalComponent), so every HTTPS request from Go fails its certificate check.
  { pattern: /\bx509: OSStatus -26276\b/, denied: "service", helper: "sandbox-exec" },
  // .NET on macOS checks certificates through the same trust service: the Security
  // framework fails to load (`CSSM_ModuleLoad()`), NuGet reports the TLS failure.
  { pattern: TRUST_SERVICE_TLS_DENIAL, denied: "service", helper: "sandbox-exec" },
  { pattern: SIMULATOR_SERVICE_DENIAL, denied: "service", helper: "sandbox-exec" },
  { pattern: NESTED_SANDBOX_DENIAL, denied: "service", helper: "sandbox-exec" },
  { pattern: LAUNCH_REFUSAL_SHAPE, denied: "service", helper: "sandbox-exec" },
  { pattern: { test: showsChildLaunchCrash }, denied: "service", helper: "sandbox-exec" },
  // The restricted token of the Windows sandbox has no Schannel credentials.
  { pattern: SCHANNEL_TLS_DENIAL, denied: "service", helper: "srt-win" }
];

/** What the first matching shape says was denied, whatever the containment. */
export function deniedResourceOf(output: string): DeniedResource | undefined {
  return DENIAL_SHAPES.find((shape) => shape.pattern.test(output))?.denied;
}

function matchesDenialShape(containment: ShellContainment, output: string): boolean {
  return DENIAL_SHAPES.some(
    (shape) =>
      shape.pattern.test(output) &&
      (shape.denied === "service"
        ? shape.helper === containment.helper
        : shape.denied !== "network" || containment.offline)
  );
}

/**
 * Whether the output of a failed command contained by `containment` shows a
 * denial by that adapter.
 */
export function showsSandboxDenial(containment: ShellContainment, output: string): boolean {
  output = withoutStorePlaceholderLines(output);
  if (SHARED_FILESYSTEM_DENIAL.test(output)) return true;
  if (FILESYSTEM_DENIAL[containment.helper]?.test(output)) return true;
  if (containment.offline && OFFLINE_NETWORK_DENIAL.test(output)) return true;
  return matchesDenialShape(containment, output);
}

const NEUTRAL_FACTS = [
  "writes stay in the workspace, temp folders and toolchain caches",
  "credential folders such as ~/.ssh are hidden",
  "outbound network reaches at most the package registries unless Settings allows full network"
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

const DENIAL_LINE_RE =
  /operation not permitted|permission denied|access is denied|\bEPERM\b|\bEACCES\b/i;

/**
 * The credential files a denial line names (`cat: .env: Operation not
 * permitted`, `open '/app/.env'`), by file name alone, as the output spells
 * them. The sandbox closes credential files to the shell whatever the command
 * is spelled like, so a program that needs its `.env` fails with exactly this.
 */
export function deniedCredentialFiles(output: string): string[] {
  const found = new Set<string>();
  for (const line of output.split(/\r?\n/)) {
    if (!DENIAL_LINE_RE.test(line)) continue;
    for (const token of line.split(/[\s'"`:()[\],]+/)) {
      const base = token.split(/[\\/]/).pop() ?? "";
      if (isCredentialFileName(base) && !isCredentialTemplateName(base)) found.add(token);
    }
  }
  return [...found];
}

export function deniedCredentialFile(output: string): string | undefined {
  return deniedCredentialFiles(output)[0];
}

/**
 * What a denial named, as facts a chat's user can widen the sandbox by: the
 * credential files it lists (resolved against `cwd`, existing, inside `roots`),
 * and the hosts the registry proxy refused. A credential folder outside the
 * roots (~/.ssh) is never a fact: no widening opens it.
 */
export function sandboxDenialFacts(input: {
  output: string;
  cwd: string | undefined;
  roots: readonly string[];
  refusedHosts?: readonly string[];
}): SandboxWidening {
  const credentialFiles = new Set<string>();
  for (const token of deniedCredentialFiles(input.output)) {
    const absolute = path.resolve(input.cwd ?? input.roots[0] ?? ".", token);
    const file = grantableCredentialFile(absolute, input.roots);
    if (file && isExistingFile(file)) credentialFiles.add(file);
  }
  return { credentialFiles: [...credentialFiles], hosts: [...(input.refusedHosts ?? [])] };
}

function isExistingFile(file: string): boolean {
  try {
    return statSync(file).isFile();
  } catch (error) {
    noteSuppressedError("denial-signatures.isExistingFile", error, "probe");
    return false;
  }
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
  const hosts = facts.hosts.map((host) => `\`${host}\``).join(", ");
  return `The sandbox's proxy refused ${hosts}. Retry with escalate=true when the command needs ${facts.hosts.length === 1 ? "it" : "them"}: the user is asked and can allow ${facts.hosts.length === 1 ? "that host" : "those hosts"} for this project while the sandbox stays on. `;
}

/**
 * The first folder a denial line names that holds a git repository, resolved
 * against `cwd`. The Seatbelt profile keeps such a folder (and its parents up
 * to the workspace) in place so a repository's hooks and config cannot be moved
 * aside and recreated; a `mv` / `rm -r` of it fails with a bare EPERM.
 */
export function deniedRepositoryFolder(output: string, cwd: string): string | undefined {
  for (const line of output.split(/\r?\n/)) {
    if (!DENIAL_LINE_RE.test(line)) continue;
    for (const token of line.split(/[\s'"`:()[\],]+/)) {
      if (!token || DENIAL_LINE_RE.test(token)) continue;
      const target = path.resolve(cwd, token);
      try {
        if (statSync(target).isDirectory() && holdsGitRepository(target)) return token;
      } catch (error) {
        noteSuppressedError("denial-signatures.deniedRepositoryFolder", error, "probe");
      }
    }
  }
  return undefined;
}

function repositoryNote(output: string | undefined, cwd: string | undefined): string {
  const folder = output && cwd ? deniedRepositoryFolder(output, cwd) : undefined;
  if (!folder) return "";
  return `\`${folder}\` holds a git repository whose hooks and config the OS sandbox protects, so it cannot be moved or deleted from the shell. Retry with escalate=true when that is intended: the user is asked first. `;
}

/**
 * The project documents a denial line names, by path or, for a relative
 * spelling, by resolving against `cwd`. The sandbox keeps them read-only
 * inside the folder that holds them, so the failure is the same bare EPERM as
 * any other denial; the model must learn which file it was.
 */
export function deniedReadOnlyDocuments(
  output: string,
  cwd: string | undefined,
  documents: readonly ReadOnlyDocument[]
): ReadOnlyDocument[] {
  const found = new Set<ReadOnlyDocument>();
  for (const line of output.split(/\r?\n/)) {
    if (!FILESYSTEM_DENIAL_LINE_RE.test(line)) continue;
    for (const token of line.split(/[\s'"`:()[\],]+/)) {
      if (!token) continue;
      const target = cwd ? path.resolve(cwd, token) : path.resolve(token);
      for (const document of documents) {
        if (target === path.resolve(document.path)) found.add(document);
      }
    }
  }
  return [...found];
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

/**
 * Toolchain homes the shell may not write (`resolveToolchainCachePaths` names
 * why), keyed on the denied PATH in the output, with the setting that moves
 * that state into the workspace and needs no escalate.
 */
const TOOL_HOME_FIXES: readonly { home: RegExp; fix: string; denial?: RegExp }[] = [
  {
    home: /[\\/]\.cache[\\/]node[\\/]corepack(?:[\\/]|$)/,
    fix: "set `COREPACK_HOME` to a folder in the workspace"
  },
  {
    home: /[\\/]\.local[\\/]share[\\/]uv[\\/]python(?:[\\/]|$)/,
    fix: "set `UV_PYTHON_INSTALL_DIR` to a folder in the workspace"
  },
  {
    home: /[\\/]ms-playwright(?:[\\/]|$)/,
    fix: "set `PLAYWRIGHT_BROWSERS_PATH` to a folder in the workspace"
  },
  {
    home: /[\\/]pypoetry[\\/]virtualenvs(?:[\\/]|$)/,
    fix: "set `POETRY_VIRTUALENVS_IN_PROJECT=1` so the environment is created in the project"
  },
  {
    home: /[\\/](?:\.gem|\.local[\\/]share[\\/]gem|Library[\\/]Ruby[\\/]Gems)(?:[\\/]|$)/,
    fix: "install into the project with `BUNDLE_PATH=vendor/bundle` (or `bundle config set --local path vendor/bundle`)"
  },
  {
    // R's user library (Windows `AppData/Local/R/win-library/<ver>`, macOS
    // `Library/R/<arch>/<ver>/library`, Linux `R/<platform>-library/<ver>`) is
    // closed on purpose: what is installed there runs later outside the sandbox.
    home: /[\\/](?:AppData[\\/]Local[\\/]R[\\/]win-library|Library[\\/]R[\\/](?:[^\\/]+[\\/])?\d[\d.]*[\\/]library|R[\\/][\w.-]+-library)(?:[\\/]|$)/,
    denial: R_LIBRARY_NOT_WRITABLE,
    fix: "install into a project library (`renv::init()`, then `renv::install(...)`), or set `R_LIBS_USER` to a folder in the workspace and create that folder first (R ignores a missing one)"
  }
];

const LOCAL_DATABASE_SOCKET = /\/\.s\.PGSQL\.\d+|\/(?:mysql|mysqld)\.sock\b/;
const FILESYSTEM_DENIAL_LINE_RE =
  /operation not permitted|permission denied|read-only file system|\bEROFS\b|\bEPERM\b|\bEACCES\b|don't have write permissions/i;

function deniedToolHomeFixes(output: string): string[] {
  const fixes = new Set<string>();
  for (const line of output.split(/\r?\n/)) {
    const denied = FILESYSTEM_DENIAL_LINE_RE.test(line);
    for (const token of line.split(/[\s'"`:()[\],]+/)) {
      for (const entry of TOOL_HOME_FIXES) {
        if ((denied || entry.denial?.test(line)) && entry.home.test(token)) fixes.add(entry.fix);
      }
    }
  }
  return [...fixes];
}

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
  return `git found no credentials it may use: the sandbox hides credential stores such as ~/.git-credentials and the gh config. Retry with escalate=true when the command needs them: the user is asked first. `;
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

/** Simulator runs have no in-sandbox form: they need the user's permission to leave it. */
function simulatorNote(helper: OsSandboxHelper | undefined, output: string | undefined): string {
  if (helper !== "sandbox-exec" || !output || !SIMULATOR_SERVICE_DENIAL.test(output)) return "";
  return "The iOS simulator services are closed in this sandbox, so a build or test with a simulator destination cannot run here. Run the same xcodebuild command again with escalate=true: the user is asked first. A parse-only check (`swiftc -parse`) does not type-check the change. ";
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
  const swift = IN_SANDBOX_SWITCHES.swift!;
  return `The program tried to start its own macOS sandbox, which cannot run inside this one; no escalate needed: run it again with its switch for that (SwiftPM: \`swift build ${swift.flag}\`, the same for \`swift test\` and \`swift run\`). The shell stays contained. `;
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
  }
): string {
  const facts = [...NEUTRAL_FACTS, ...adapterFacts(helper)];
  const steer = `${fetchSteer(fetch?.command, fetch?.output, fetch?.offeredTools)}${launchSteer(fetch?.output, fetch?.offeredTools)}`;
  const inSandbox = `${nestedSandboxNote(helper, fetch?.output)}${nugetAuditNote(helper, fetch?.output)}${schannelNote(helper, fetch?.output)}${toolHomeNote(fetch?.output)}${databaseSocketNote(helper, fetch?.output)}`;
  // A note about what was denied already says whether and how to escalate (or
  // that escalating is wrong, for a read-only document): the generic sentence
  // beside it would contradict it.
  const specific = `${simulatorNote(helper, fetch?.output)}${credentialNote(fetch?.output, fetch?.facts)}${hostNote(fetch?.facts)}${documentNote(fetch?.output, fetch?.cwd, fetch?.readOnlyDocuments)}${repositoryNote(fetch?.output, fetch?.cwd)}${credentialHelperNote(fetch?.output)}${gitConfigNote(fetch?.output)}`;
  const escalate = specific
    ? ""
    : inSandbox
      ? "Only if that does not work, retry with escalate=true to leave the sandbox after a permission prompt. "
      : "Retry with escalate=true to leave the sandbox after a permission prompt — e.g. git push over SSH. ";
  return `${inSandbox}${childLaunchNote(helper, fetch?.output)}OS sandbox denied a path, device, or network (${facts.join("; ")}). ${specific}${steer}${escalate}Stay inside the project; do not treat the shell tool as unavailable.`;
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
