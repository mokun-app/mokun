/** Option tables of the programs a hook command can start: interpreters, launchers, exec wrappers. */

/**
 * How an interpreter reads its command line — the option tokens are language
 * free, the arity is what decides which word is the script.
 * - `valued`: options whose next word is their value (a path-shaped value is
 *   code too: `node -r ./preload.js x.js`);
 * - `script`: options whose value IS the program (`php -f x.php`);
 * - `inline`: options that take code instead of a file (`-c`, `-e`) — nothing
 *   to pin after them;
 * - `flags` / `flagPattern`: the complete set of value-less options. An option
 *   in none of the lists has an unknown arity, so which word is the script is
 *   unknowable and the command cannot be pinned (fail closed).
 * - `plusOptions`: `+o` / `+e` are options too (POSIX shells).
 * - `module`: `-m <module>` runs a module from the working directory.
 */
export interface InterpreterSpec {
  valued: readonly string[];
  script?: readonly string[];
  inline: readonly string[];
  flags: readonly string[];
  flagPattern?: RegExp;
  plusOptions?: boolean;
  module?: boolean;
}

const letters = (sign: string, set: string): string[] => [...set].map((l) => `${sign}${l}`);

const SHELL: InterpreterSpec = {
  valued: ["-o", "+o", "-O", "+O", "--rcfile", "--init-file"],
  inline: ["-c"],
  plusOptions: true,
  flags: [
    ...letters("-", "exuvnfilsprabChmtBEHTPk"),
    ...letters("+", "exuvnf"),
    "--posix",
    "--login",
    "--noprofile",
    "--norc",
    "--restricted",
    "--verbose",
    "--debug",
    "--noediting",
    "--version",
    "--help"
  ]
};
const PYTHON: InterpreterSpec = {
  valued: ["-W", "-X", "--check-hash-based-pycs"],
  inline: ["-c"],
  flags: [...letters("-", "BdEiIOqsSuvxbRPVh"), "-", "--version", "--help"],
  module: true
};
const NODE: InterpreterSpec = {
  valued: [
    "-r",
    "--require",
    "--import",
    "--loader",
    "--experimental-loader",
    "--env-file",
    "--conditions",
    "-C",
    "--input-type",
    "--title",
    "--inspect-port",
    "--watch-path",
    "--test-reporter",
    "--test-name-pattern",
    "--tsconfig",
    "-P",
    "--project",
    "-O",
    "--compiler-options",
    "--unhandled-rejections",
    "--disable-warning",
    "--max-http-header-size",
    "--stack-trace-limit",
    "--dns-result-order",
    "--redirect-warnings",
    "--report-dir",
    "--diagnostic-dir",
    "--icu-data-dir",
    "--openssl-config"
  ],
  inline: ["-e", "--eval", "-p", "--print"],
  flags: [...letters("-", "cihv"), "--version", "--help", "--check", "--interactive"],
  flagPattern:
    /^--(no-|trace-|enable-|experimental-|expose-|use-|harmony|inspect|watch|test|preserve-|abort-|pending-|throw-|zero-|insecure-|allow-)[a-z0-9-]*$/
};

/** Interpreters whose first non-option argument is the program they run. */
export const INTERPRETERS = new Map<string, InterpreterSpec>([
  ...["bash", "sh", "zsh", "dash", "ksh"].map((word) => [word, SHELL] as const),
  ...["python", "python3"].map((word) => [word, PYTHON] as const),
  ...["node", "nodejs", "tsx", "ts-node"].map((word) => [word, NODE] as const),
  [
    "fish",
    {
      valued: ["-C", "--init-command"],
      inline: ["-c", "--command"],
      flags: [...letters("-", "NlinPvh"), "--no-config", "--login", "--private", "--no-execute"]
    }
  ],
  ["source", { valued: [], inline: [], flags: [] }],
  [".", { valued: [], inline: [], flags: [] }],
  [
    "deno",
    {
      valued: ["--config", "-c", "--import-map", "--lock", "--cert", "--location", "--seed"],
      inline: [],
      flags: [...letters("-", "AqrVh"), "--quiet", "--watch", "--check", "--reload"],
      flagPattern: /^--(allow-|deny-|unstable|no-)[a-z-]*$/
    }
  ],
  [
    "bun",
    {
      valued: ["--cwd", "--config", "-c", "--preload", "-r", "--env-file", "--tsconfig-override"],
      inline: ["-e", "--eval", "-p", "--print"],
      flags: [...letters("-", "bh"), "--bun", "--watch", "--hot", "--silent", "--smol"],
      flagPattern: /^--no-[a-z-]*$/
    }
  ],
  [
    "ruby",
    {
      valued: ["-I", "-r", "-C", "-E", "-F"],
      inline: ["-e"],
      flags: letters("-", "wWvdlpnascSxUyh")
    }
  ],
  [
    "perl",
    {
      valued: ["-I", "-M", "-m", "-C"],
      inline: ["-e", "-E"],
      flags: letters("-", "wWXclnpasStTuUvhi")
    }
  ],
  [
    "php",
    {
      valued: ["-c", "-d", "-z", "-B", "-R", "-F", "-E"],
      script: ["-f"],
      inline: ["-r"],
      flags: letters("-", "nqCHvhilmswa")
    }
  ],
  [
    "pwsh",
    {
      valued: [
        "-ExecutionPolicy",
        "-WorkingDirectory",
        "-InputFormat",
        "-OutputFormat",
        "-WindowStyle"
      ],
      script: ["-File", "-file", "-f"],
      inline: ["-Command", "-command", "-c", "-EncodedCommand"],
      flags: ["-NoProfile", "-NoLogo", "-NonInteractive", "-NoExit", "-Login", "-Interactive"]
    }
  ],
  ["osascript", { valued: ["-l"], inline: ["-e"], flags: ["-i", "-s"] }]
]);

/**
 * Exec wrappers: they run the rest of the line as a command. Their options are
 * skipped by arity like an interpreter's (`timeout -s KILL 5 ./x.sh`); an option
 * in neither list makes the command unpinnable. `positional` words follow the
 * options (`timeout`'s duration).
 */
export interface WrapperSpec {
  valued: readonly string[];
  flags: readonly string[];
  flagPattern?: RegExp;
  positional?: number;
  /** Options that turn the command into a lookup that runs nothing (`command -v`). */
  query?: RegExp;
}
const NPM_RUNNER_FLAGS = ["-y", "--yes", "-q", "--quiet", "-s", "--silent", "--ignore-existing"];
const PYTHON_RUNNER_FLAGS = ["-q", "--quiet", "-v", "--verbose", "--isolated", "--offline"];

/**
 * Launchers: their next word is the actual command (`npx tsx x.ts`,
 * `uv run x.py`). Options before and after the subcommand are skipped by arity
 * like a wrapper's, so `uv run --python 3.12 hooks/x.py` pins `hooks/x.py`.
 */
export const LAUNCHERS = new Map<string, WrapperSpec>([
  [
    "npx",
    {
      valued: ["-p", "--package", "--registry", "--cache", "--userconfig", "--prefix"],
      flags: NPM_RUNNER_FLAGS,
      flagPattern: /^--(no-|prefer-|offline)[a-z-]*$/
    }
  ],
  [
    "pnpx",
    {
      valued: ["-p", "--package", "--registry", "--cache"],
      flags: NPM_RUNNER_FLAGS,
      flagPattern: /^--(no-|prefer-|offline)[a-z-]*$/
    }
  ],
  [
    "bunx",
    {
      valued: ["-p", "--package", "--cwd", "--config", "-c"],
      flags: ["--bun", "-b", "--silent", "--verbose", "--no-install"],
      flagPattern: /^--no-[a-z-]*$/
    }
  ],
  [
    "pnpm",
    {
      valued: ["-C", "--dir", "-F", "--filter", "--workspace-dir", "--reporter", "--loglevel"],
      flags: [
        "-r",
        "--recursive",
        "-w",
        "--workspace-root",
        "--if-present",
        "--parallel",
        "-s",
        "--silent"
      ],
      flagPattern: /^--(no-|filter-prod)[a-z-]*$/
    }
  ],
  [
    "yarn",
    {
      valued: ["--cwd", "--use-yarnrc", "--emoji"],
      flags: ["-s", "--silent", "-q", "--quiet", "--verbose", "--offline", "--json"],
      flagPattern: /^--(no-|prefer-)[a-z-]*$/
    }
  ],
  [
    "uv",
    {
      valued: [
        "-p",
        "--python",
        "--with",
        "--with-editable",
        "--with-requirements",
        "--directory",
        "--project",
        "--package",
        "--env-file",
        "--extra",
        "--group",
        "--only-group",
        "--index",
        "--default-index",
        "--index-url",
        "--config-file",
        "--cache-dir"
      ],
      flags: [...PYTHON_RUNNER_FLAGS, "--frozen", "--locked", "--script", "-s", "--all-extras"],
      flagPattern: /^--(no-|all-|exact|refresh|reinstall|upgrade|native-tls|only-)[a-z-]*$/
    }
  ],
  [
    "uvx",
    {
      valued: [
        "--from",
        "--with",
        "--with-requirements",
        "-p",
        "--python",
        "--index",
        "--default-index",
        "--index-url",
        "--env-file",
        "--directory",
        "--project"
      ],
      flags: PYTHON_RUNNER_FLAGS,
      flagPattern: /^--(no-|refresh|reinstall|upgrade|native-tls)[a-z-]*$/
    }
  ],
  [
    "pipx",
    {
      valued: ["--spec", "--python", "--pip-args", "--index-url"],
      flags: [...PYTHON_RUNNER_FLAGS, "--no-cache", "--system-site-packages"]
    }
  ],
  [
    "poetry",
    {
      valued: ["-C", "--directory", "-P", "--project"],
      flags: ["-q", "--quiet", "-v", "-vv", "-vvv", "-n", "--no-interaction", "--ansi", "--no-ansi"]
    }
  ]
]);

export const WRAPPERS = new Map<string, WrapperSpec>([
  [
    "timeout",
    {
      valued: ["-s", "--signal", "-k", "--kill-after"],
      flags: ["-v", "--verbose", "--foreground", "--preserve-status"],
      positional: 1
    }
  ],
  ["nice", { valued: ["-n", "--adjustment"], flags: [], flagPattern: /^-\d+$/ }],
  ["ionice", { valued: ["-c", "--class", "-n", "--classdata"], flags: ["-t", "--ignore"] }],
  ["setsid", { valued: [], flags: ["-c", "--ctty", "-f", "--fork", "-w", "--wait"] }],
  ["caffeinate", { valued: ["-t", "-w"], flags: letters("-", "dimsu") }],
  ["env", { valued: ["-u", "--unset"], flags: ["-i", "--ignore-environment", "-0", "-v"] }],
  ["command", { valued: [], flags: ["-p"], query: /^-[pvV]*[vV][pvV]*$/ }],
  ["exec", { valued: ["-a"], flags: ["-c", "-l"] }],
  ["nohup", { valued: [], flags: [] }],
  ["time", { valued: ["-f", "--format", "-o", "--output"], flags: ["-p", "-v", "-a"] }],
  [
    "sudo",
    {
      valued: ["-u", "-g", "-h", "-p", "-C", "-D", "-R", "-T", "-U", "-r", "-t"],
      flags: letters("-", "EHnSbkKPA")
    }
  ]
]);
