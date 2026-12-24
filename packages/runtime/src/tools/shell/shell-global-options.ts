/**
 * Global options of a program: the ones that come BEFORE its subcommand and
 * change where or how it runs, not what it does (`git -C sub push`,
 * `kubectl -n prod delete`).
 *
 * Every plane that judges a command by its subcommand (permission rules, the
 * destructive-command table) reads the argv through this one declaration, so
 * `git -C . push` is `git push` for all of them. Command and option names are
 * language-free tokens.
 */

export interface GlobalOptions {
  /** Options that consume the next word (`-C dir`); `--opt=value` is always one word. */
  readonly value: ReadonlySet<string>;
  /** Options that stand alone. */
  readonly flag: ReadonlySet<string>;
  /** The program takes a leading `+toolchain` word (`cargo +nightly publish`). */
  readonly toolchain?: true;
}

const set = (...names: string[]): ReadonlySet<string> => new Set(names);

export const DOCKER_GLOBAL_VALUE_OPTIONS = set(
  "-H",
  "--host",
  "--context",
  "-c",
  "--config",
  "-l",
  "--log-level",
  "--tlscacert",
  "--tlscert",
  "--tlskey"
);

export const KUBECTL_GLOBAL_VALUE_OPTIONS = set(
  "-n",
  "--namespace",
  "--context",
  "--kubeconfig",
  "-s",
  "--server",
  "--cluster",
  "--user",
  "--as",
  "--as-group",
  "--as-uid",
  "--token",
  "--request-timeout",
  "--certificate-authority",
  "--client-certificate",
  "--client-key",
  "--cache-dir",
  "-v",
  "--v",
  "--username",
  "--password",
  "--tls-server-name",
  "--profile",
  "--profile-output"
);

export const HELM_GLOBAL_VALUE_OPTIONS = set(
  "-n",
  "--namespace",
  "--kube-context",
  "--kubeconfig",
  "--kube-apiserver",
  "--kube-token",
  "--kube-as-user",
  "--kube-as-group",
  "--kube-ca-file",
  "--burst-limit",
  "--registry-config",
  "--repository-cache",
  "--repository-config"
);

const GLOBAL_OPTIONS: Readonly<Record<string, GlobalOptions>> = {
  git: {
    value: set(
      "-C",
      "-c",
      "--git-dir",
      "--work-tree",
      "--namespace",
      "--super-prefix",
      "--config-env",
      "--attr-source"
    ),
    flag: set(
      "--no-pager",
      "-p",
      "--paginate",
      "-P",
      "--bare",
      "--no-replace-objects",
      "--literal-pathspecs",
      "--glob-pathspecs",
      "--noglob-pathspecs",
      "--icase-pathspecs",
      "--no-optional-locks",
      "--no-lazy-fetch",
      "--no-advice",
      "--exec-path"
    )
  },
  npm: {
    value: set(
      "--prefix",
      "-C",
      "-w",
      "--workspace",
      "--registry",
      "--cache",
      "--userconfig",
      "--globalconfig",
      "--loglevel",
      "--otp",
      "--tag",
      "--omit",
      "--include",
      "--location"
    ),
    flag: set(
      "--silent",
      "-s",
      "--quiet",
      "-q",
      "--verbose",
      "--json",
      "--no-color",
      "-ws",
      "-g",
      "--global",
      "--ignore-scripts",
      "--workspaces",
      "--offline",
      "--prefer-offline",
      "--dry-run",
      "--legacy-peer-deps",
      "--no-audit",
      "--no-fund",
      "--if-present",
      "--include-workspace-root"
    )
  },
  docker: {
    value: DOCKER_GLOBAL_VALUE_OPTIONS,
    flag: set("--debug", "-D", "--tls", "--tlsverify")
  },
  podman: { value: DOCKER_GLOBAL_VALUE_OPTIONS, flag: set("--debug", "-D") },
  kubectl: { value: KUBECTL_GLOBAL_VALUE_OPTIONS, flag: set("--insecure-skip-tls-verify") },
  helm: { value: HELM_GLOBAL_VALUE_OPTIONS, flag: set("--debug") },
  gh: { value: set("-R", "--repo", "--hostname"), flag: set() },
  terraform: { value: set(), flag: set("-chdir") },
  tofu: { value: set(), flag: set("-chdir") },
  pnpm: {
    value: set("-C", "--dir", "--filter", "-F", "--workspace-dir", "--config", "--loglevel"),
    flag: set("-r", "--recursive", "-w", "--workspace-root", "--silent", "--no-color", "--stream")
  },
  yarn: {
    value: set("--cwd", "--mutex", "--use-yarnrc", "--emoji"),
    flag: set("--silent", "--verbose", "--json", "--offline", "--non-interactive")
  },
  bun: { value: set("--cwd", "-c", "--config"), flag: set("--silent") },
  make: {
    value: set(
      "-C",
      "--directory",
      "-f",
      "--file",
      "--makefile",
      "-I",
      "--include-dir",
      "-o",
      "--old-file",
      "-W",
      "--what-if",
      "-l",
      "--load-average"
    ),
    flag: set(
      "-s",
      "--silent",
      "-k",
      "--keep-going",
      "-n",
      "-B",
      "--always-make",
      "-w",
      "-i",
      "-e",
      "-r",
      "-R",
      "-S",
      "-j",
      "--no-print-directory"
    )
  },
  aws: {
    value: set(
      "--profile",
      "--region",
      "--endpoint-url",
      "--output",
      "--query",
      "--cli-read-timeout",
      "--cli-connect-timeout",
      "--ca-bundle",
      "--color"
    ),
    flag: set(
      "--debug",
      "--no-verify-ssl",
      "--no-paginate",
      "--no-sign-request",
      "--no-cli-pager",
      "--no-cli-auto-prompt"
    )
  },
  gcloud: {
    value: set(
      "--project",
      "--account",
      "--configuration",
      "--format",
      "--impersonate-service-account",
      "--billing-project",
      "--verbosity"
    ),
    flag: set("--quiet", "-q", "--no-user-output-enabled")
  },
  cargo: {
    value: set("-C", "--config", "-Z", "--color"),
    flag: set("--locked", "--offline", "--frozen", "-q", "--quiet", "-v", "--verbose"),
    toolchain: true
  }
};

/** The declared global options of `program` (basename, lower-case), if any. */
export function globalOptionsOf(program: string): GlobalOptions | undefined {
  return Object.hasOwn(GLOBAL_OPTIONS, program) ? GLOBAL_OPTIONS[program] : undefined;
}

/**
 * `argv` (program first) with the program's leading global options dropped,
 * or `argv` itself when it has none. Stops at the first word that is not a
 * declared global option, so an unknown option is never guessed past —
 * except with `lenient`, the reading a deny / ask rule adds: any leading
 * dashed word counts as a flag (an unknown value-taking option leaves its
 * value behind, which the rule's word-order match covers).
 */
export function withoutGlobalOptions(
  argv: readonly string[],
  options: { readonly lenient?: boolean } = {}
): readonly string[] {
  const program = argv[0] ? (argv[0].split("/").pop() ?? argv[0]).toLowerCase() : "";
  const declared = globalOptionsOf(program);
  if (!declared && !options.lenient) return argv;
  let i = 1;
  while (i < argv.length) {
    const word = argv[i]!;
    const name = word.includes("=") ? word.slice(0, word.indexOf("=")) : word;
    if (declared?.toolchain && word.startsWith("+") && word.length > 1) i += 1;
    else if (declared?.flag.has(word)) i += 1;
    else if (declared && name !== word && (declared.value.has(name) || declared.flag.has(name))) {
      i += 1;
    } else if (declared?.value.has(word)) i += 2;
    else if (options.lenient && word.length > 1 && word.startsWith("-") && word !== "--") i += 1;
    else break;
  }
  return i === 1 ? argv : [argv[0]!, ...argv.slice(i)];
}

/** Management-group spellings that run the same command as the short form. */
const DOCKER_GROUP_VERBS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  container: {
    rm: "rm",
    remove: "rm",
    run: "run",
    stop: "stop",
    kill: "kill",
    start: "start",
    restart: "restart",
    exec: "exec",
    create: "create"
  },
  image: { rm: "rmi", remove: "rmi", ls: "images", list: "images" }
};

/** `argv` (global options already dropped) spelled the other way, if it has one. */
export function aliasedSubcommand(argv: readonly string[]): readonly string[] | undefined {
  const program = argv[0] ? (argv[0].split("/").pop() ?? argv[0]).toLowerCase() : "";
  if (program !== "docker" && program !== "podman") return undefined;
  const group = argv[1] ?? "";
  const verbs = Object.hasOwn(DOCKER_GROUP_VERBS, group) ? DOCKER_GROUP_VERBS[group] : undefined;
  const short = argv[2] ?? "";
  const verb = verbs && Object.hasOwn(verbs, short) ? verbs[short] : undefined;
  return verb ? [argv[0]!, verb, ...argv.slice(3)] : undefined;
}
