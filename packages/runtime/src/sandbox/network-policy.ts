/**
 * Network rules for OS shell containment.
 *
 * Seatbelt inline profiles cannot filter by hostname, so the registry host
 * list is enforced by a local proxy (`registry-proxy.ts`). An offline macOS
 * profile admits loopback outbound only: that reaches the proxy (bound to
 * 127.0.0.1) and a local dev server the agent tests with curl, while every
 * external host stays denied. Linux keeps `--unshare-net` and reaches the
 * same proxy through a bound Unix socket and an in-sandbox loopback bridge
 * (`linux-registry-bridge.ts`); Windows reaches it through the loopback
 * ports its egress fence permits (all of loopback once the install opened it). Full network stays a per-command `escalate`.
 */

import { isLoopbackHttpUrl } from "../utils/loopback-host.js";

/**
 * Hosts package managers DOWNLOAD from — matched exactly, never by suffix:
 * a subdomain match admitted `api.github.com` / `gist.github.com` /
 * `uploads.github.com`, i.e. write APIs that turn an auto-approved sandboxed
 * shell into an exfiltration channel. A redirect target a download needs
 * (release assets, plugin artifacts) is listed by name.
 * The list is not an exfiltration barrier: a CONNECT shows only the host, and
 * github.com (git push with a token in the URL) stays open, so it limits the
 * channels without closing them. `network-policy.test.ts` holds one
 * justification per host.
 */
export const PACKAGE_REGISTRY_HOSTS = [
  // npm / yarn
  "registry.npmjs.org",
  "registry.yarnpkg.com",
  // Python
  "pypi.org",
  "files.pythonhosted.org",
  // git fetch, tarballs, raw files and release downloads
  "github.com",
  "codeload.github.com",
  "objects.githubusercontent.com",
  "release-assets.githubusercontent.com",
  "raw.githubusercontent.com",
  // Go
  "proxy.golang.org",
  "sum.golang.org",
  // Rust
  "crates.io",
  "static.crates.io",
  "index.crates.io",
  // JVM / Android
  "repo.maven.apache.org",
  "repo1.maven.org",
  "services.gradle.org",
  "downloads.gradle.org",
  "plugins.gradle.org",
  "plugins-artifacts.gradle.org",
  "dl.google.com",
  // Ruby
  "rubygems.org",
  "index.rubygems.org",
  // .NET (NuGet service index, packages and the vulnerability feed of a restore)
  "api.nuget.org",
  "globalcdn.nuget.org",
  // PHP (Composer metadata; package archives come from codeload.github.com)
  "repo.packagist.org",
  // Debian/Ubuntu archives
  "archive.ubuntu.com",
  "security.ubuntu.com",
  "ports.ubuntu.com",
  // Fedora / RPMFusion canonical endpoints. Stock repo files resolve their
  // metalink to a geographically-local mirror by name, and those mirror hosts
  // are not enumerable here — dnf through the proxy may still land on an
  // unlisted mirror and get the proxy's 403, which the shell surface already
  // reports with an escalate offer. Rewrite the repo URLs to a listed host to
  // install offline-sandboxed.
  "mirrors.fedoraproject.org",
  "download.fedoraproject.org",
  "dl.fedoraproject.org",
  "kojipkgs.fedoraproject.org",
  "mirrors.rpmfusion.org",
  "download1.rpmfusion.org",
  "download2.rpmfusion.org",
  // R (CRAN's default CDN mirror, the main site install scripts use, Posit's binary packages)
  "cloud.r-project.org",
  "cran.r-project.org",
  "packagemanager.posit.co"
] as const;

/**
 * The entry that stands for all of `PACKAGE_REGISTRY_HOSTS` among the hosts a
 * user allowed: one yes covers a project's installs, whichever registry they
 * reach. `.invalid` never resolves, so no real host shares the name.
 */
export const PACKAGE_DOWNLOADS = "package-registries.invalid";

/** How a question and the list of grants name that entry; proper names, so no translation. */
export const PACKAGE_DOWNLOADS_LABEL = "npm, PyPI, crates.io, GitHub, …";

/** A host entry as a person reads it. */
export const hostLabel = (host: string): string =>
  host === PACKAGE_DOWNLOADS ? PACKAGE_DOWNLOADS_LABEL : host;

/**
 * Loopback services that reach the outside from the user's machine without
 * asking: SOCKS and Tor proxies. A sandboxed command never reaches them even
 * while loopback outbound is open for its own servers. Local databases and
 * caches are NOT here: a project's tests run against its docker-compose
 * Postgres or Redis, and what such a command can read there is what the
 * workspace's own code can already read.
 */
export const PROXY_LOOPBACK_PORTS: readonly number[] = [1080, 9050, 9051];

/**
 * The Docker daemon's TCP API: daemon-level power, so closed unless the user
 * opted into Docker access (the same grant as the socket).
 */
export const DOCKER_TCP_API_PORTS: readonly number[] = [2375, 2376];

export interface OfflineNetworkRuleInput {
  /** The registry proxy's loopback port: never denied, whatever the lists say. */
  registryProxyPort?: number | undefined;
  /**
   * Mokun's own loopback ports (IPC server) and the model servers the user
   * configured (`protectSandboxLoopbackUrl`), on top of the proxy ports.
   */
  protectedPorts?: readonly number[] | undefined;
  /** The user opted into Docker access: its TCP API is no longer denied. */
  dockerAccess?: boolean | undefined;
}

/**
 * Offline Seatbelt: deny default already blocks external network; loopback
 * outbound stays open, because a command that runs its own server, test
 * fixture, dev server or database client must connect (curl, supertest, a
 * browser test, psql against docker-compose). Open minus the protected ports —
 * their deny rules sit after the allow (last match wins). A denied connect is
 * answered with the escalate hint (`appendOsSandboxHint`), so a port the user
 * needs ends in a question. The trade-off, stated in the settings copy:
 * Seatbelt cannot tell which process listens, so any other local service,
 * including an HTTP proxy, stays reachable. Never a bare `(allow
 * network-outbound)`: that was the lie that made `fullNetwork: false` a no-op.
 * IPC auth stays safe because the token files are denied on every profile
 * (`buildSecretDenyRules`).
 */
export function buildOfflineNetworkRules(input: OfflineNetworkRuleInput = {}): string[] {
  const rules = [
    // `sendfile` on a connection a local server accepted asks for an outbound
    // right without a remote address. First, so the port denies below still win;
    // measured on macOS: `(local ip "localhost:*")` alone opens every remote host.
    `(allow network-outbound (require-all (local tcp "localhost:*") (require-not (remote tcp "*:*"))))`,
    `(allow network-outbound (remote ip "localhost:*"))`
  ];
  const protectedPorts = new Set([
    ...PROXY_LOOPBACK_PORTS,
    ...(input.dockerAccess ? [] : DOCKER_TCP_API_PORTS),
    ...(input.protectedPorts ?? [])
  ]);
  for (const port of [...protectedPorts].sort((a, b) => a - b)) {
    if (port === input.registryProxyPort) continue;
    // `(with no-log)` is load-bearing: measured on macOS 26, a plain deny after the
    // broad allow is ignored (same action as the profile default), a modified one wins.
    rules.push(`(deny network-outbound (remote ip "localhost:${port}") (with no-log))`);
  }
  return rules;
}

/** Escape a path for SBPL string literals. */
export function escapeSeatbeltPath(value: string): string {
  return `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
}

/**
 * Seatbelt rules that let a sandboxed command run a local server. Measured on
 * macOS 26: `listen` needs both `network-bind` and
 * `network-inbound`; Seatbelt accepts only `*` or `localhost` as host and
 * `localhost` does not stop a bind to 0.0.0.0, so a server that binds all
 * interfaces is reachable from the LAN like one the user starts. Outbound
 * connections stay as the profile's other rules say.
 */
export function buildLocalServerRules(): string[] {
  return [
    `(allow network-bind (local ip "localhost:*"))`,
    `(allow network-inbound (local ip "localhost:*"))`
  ];
}

/** Seatbelt network-outbound rules when the user opts into full network. */
export function buildFullNetworkRules(): string[] {
  return ["(allow network-outbound)"];
}

/**
 * Unix-domain sockets in one directory: dev tools (tsx watch, Vite HMR)
 * coordinate through an IPC pipe that one process binds and another connects
 * to — `listen`/`connect` are network verbs, so `deny default` returned EPERM
 * and `npm run …:dev` could not start sandboxed at all. Measured on macOS 26:
 * both verbs accept a `unix-socket` filter with a `subpath` matcher; the bare
 * `(local unix-socket)` also works but is unscoped, and `network-bind-unix`
 * does not exist. The directories are the shell's own `TMPDIR`
 * (`sandboxSocketDirFor`) and the writable project tree, where a project's
 * own servers put their sockets (a test suite's `tests/tmp/<server>/socket`);
 * never the shared temp roots, so the user's tmux, Postgres, podman and editor
 * sockets there refuse a connect at their own paths. The rule judges where a
 * socket is when the command connects, and the temp roots are writable;
 * the pins of `socketPathsToPin` narrow moving one into these directories.
 * Gated with the local-server rules.
 */
export function buildUnixSocketRules(socketDirs: readonly string[]): string[] {
  return socketDirs.flatMap((dir) => {
    const subpath = escapeSeatbeltPath(dir);
    return [
      `(allow network-bind (local unix-socket (subpath ${subpath})))`,
      `(allow network-outbound (remote unix-socket (subpath ${subpath})))`
    ];
  });
}

/**
 * Reach the Docker daemon through its socket (opt-in `dockerAccess`).
 * Measured on macOS 26: `connect` matches the RESOLVED target — `/var/run/
 * docker.sock` is a symlink (into `~/.docker/run/` for Docker Desktop, into
 * `~/.orbstack/run/` or `~/.colima/<profile>/` for the others), so the filter
 * must name the real path; only the network rule is needed (no file access on
 * the socket itself) and `regex` and `literal` filters are both accepted.
 * Docker Desktop's two layouts are matched by pattern, because its socket may
 * not exist yet when the profile is built; every other daemon's socket is the
 * exact path `resolveDockerSocketPaths` found.
 */
export function buildDockerAccessRules(socketPaths: readonly string[] = []): string[] {
  return [
    `(allow network-outbound (remote unix-socket (regex "^/private/var/run/docker\\.sock$")))`,
    `(allow network-outbound (remote unix-socket (regex "^/Users/[^/]+/\\.docker/run/docker\\.sock$")))`,
    ...socketPaths.map(
      (socketPath) =>
        `(allow network-outbound (remote unix-socket (literal ${escapeSeatbeltPath(socketPath)})))`
    )
  ];
}

/** Mokun's own loopback ports (IPC server, model server): never reachable from a sandboxed shell. */
const protectedLoopbackPorts = new Set<number>();

export function protectSandboxLoopbackPort(port: number): void {
  if (Number.isInteger(port) && port > 0 && port <= 65_535) protectedLoopbackPorts.add(port);
}

/** The protected ports, for a profile that denies them. */
export function sandboxProtectedLoopbackPorts(): number[] {
  return [...protectedLoopbackPorts];
}

export function isSandboxLoopbackPortProtected(port: number): boolean {
  return protectedLoopbackPorts.has(port);
}

/** Protect the port of a loopback service URL (a local model server); other hosts are ignored. */
export function protectSandboxLoopbackUrl(rawUrl: string): void {
  if (!isLoopbackHttpUrl(rawUrl)) return;
  const parsed = new URL(rawUrl);
  protectSandboxLoopbackPort(Number(parsed.port || (parsed.protocol === "https:" ? 443 : 80)));
}
