/**
 * What a denial by one OS-sandbox adapter looks like in a command's output —
 * the single owner of that question (what a line names is `denial-targets.ts`,
 * the guidance the model reads next to it `escalate-guidance.ts`). Texts are the measured output of the adapter's own tools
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
import type { OsSandboxHelper } from "./os-sandbox-readiness.js";
import type { ShellContainment } from "./types.js";

/**
 * A program that starts its own Seatbelt sandbox (SwiftPM compiling
 * Package.swift, other build tools) cannot apply it inside this one. The Swift
 * compiler starts its macro plugins that way; its error line names only the
 * plugin server, and the refusal itself stands elsewhere in the build log.
 */
export const NESTED_SANDBOX_DENIAL =
  /\bsandbox_apply: Operation not permitted\b|\bswift-plugin-server' produced malformed response\b/;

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
export const SIMULATOR_SERVICE_DENIAL =
  /\bCoreSimulatorService connection (?:became )?invalid\b|\bCould not kickstart simdiskimaged\b|not connected to CoreSimulatorService\b/;

/**
 * Windows' own TLS stack (Schannel) cannot complete a handshake under the
 * sandbox's restricted token: libcurl prints the credential failure, other
 * Schannel clients the status name or code (their message text is localized).
 */
export const SCHANNEL_TLS_DENIAL =
  /\bschannel: AcquireCredentialsHandle failed\b|\bSEC_E_NO_CREDENTIALS\b|\b0x8009030E\b/i;

/** R's refusal to install into a user library the shell may not write (`lib = "…" is not writable`). */
export const R_LIBRARY_NOT_WRITABLE = /'lib = "[^"\n]+"' is not writable\b/;

/** NuGet's vulnerability audit (NU1900): it fetches advisory data over HTTPS on every restore. */
export const NUGET_AUDIT_FAILURE = /\bNU1900\b/;

/**
 * What the spawn plan prints, with exit 126, instead of running a command that
 * starts an application or `open` (see `launchesWithheldServiceClient`): they
 * need services the Seatbelt profile withholds, and an application aborts
 * without them, which macOS shows the user as a crash dialog.
 */
export const WITHHELD_LAUNCH_REFUSAL =
  "Not run: the macOS shell sandbox closes the window server and LaunchServices, which an application needs to start (and `open` needs to launch one), so launching it here would crash it.";

export const LAUNCH_REFUSAL_SHAPE = /Not run: the macOS shell sandbox closes the window server\b/;

/** The executable of an application bundle, as a launcher prints the path it started. */
const APP_BUNDLE_EXECUTABLE = /[^\n/]\.app\/Contents\/MacOS\//;
/** An abort as launchers word it: Node / Playwright / Python name the signal, sh and bash the trap. */
const ABORTED_PROCESS = /\bSIGABRT\b|\bAbort trap: 6\b/;

/**
 * A program the command started launched an application itself (a test script
 * its browser), which the spawn plan cannot see: the application aborted
 * without the withheld services. Its output names the bundle and the abort.
 */
export function showsChildLaunchCrash(output: string): boolean {
  return ABORTED_PROCESS.test(output) && APP_BUNDLE_EXECUTABLE.test(output);
}

/** A plain `permission denied` (docker socket, Java-style clients) and Node's `connect EPERM` on a denied port. */
const SHARED_FILESYSTEM_DENIAL = /\bpermission denied\b|\bconnect EPERM\b/i;

/** Seatbelt denies a syscall with EPERM, which every libc words `strerror(EPERM)`. */
const SEATBELT_DENIAL_TEXT = /\boperation not permitted\b/i;

const STORE_APPS_DIR = /[\\/]Microsoft[\\/]WindowsApps[\\/]/i;
const PERMISSION_DENIED = /permission denied/i;
/** One line of output without its line break. */
const OUTPUT_LINE = /.+/g;

/**
 * A "Permission denied" line naming a file in `Microsoft\\WindowsApps` (either
 * separator): an App Execution Alias, a per-user placeholder for the Store
 * that no other account can run. The sandbox did not refuse it.
 */
function isStorePlaceholderDenial(line: string): boolean {
  const store = STORE_APPS_DIR.exec(line);
  const denial = PERMISSION_DENIED.exec(line);
  if (!store || !denial) return false;
  return (
    PERMISSION_DENIED.test(line.slice(store.index + store[0].length)) ||
    STORE_APPS_DIR.test(line.slice(denial.index + denial[0].length))
  );
}

function withoutStorePlaceholderLines(output: string): string {
  return output.replace(OUTPUT_LINE, (line) => (isStorePlaceholderDenial(line) ? "" : line));
}

/** The one-line hint for an alias placeholder that was "denied", or "" when the output has none. */
export function storePlaceholderNote(output: string): string {
  return output.match(OUTPUT_LINE)?.some(isStorePlaceholderDenial)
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
  { denied: Exclude<DeniedResource, "service"> } | { denied: "service"; helper: OsSandboxHelper }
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
  // gh reads its sign-in from its config folder.
  {
    pattern: /failed to (?:load config|read configuration): open [^\n]*[\\/]gh[\\/][^\n]*:/i,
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
