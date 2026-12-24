/**
 * The user's credential stores, the one list every adapter hides from a
 * sandboxed command (Seatbelt denies read+write, bubblewrap masks what exists,
 * Windows denies the ACEs): keys, cloud and CLI tokens, agent and editor auth
 * files, shell histories (which hold pasted secrets), keychains and browser
 * profiles (cookies, saved passwords). A sandboxed command never needs them;
 * one that does (git over SSH, a cloud deploy) runs with `escalate` after a
 * permission prompt. On macOS the home's dot-entries are unreadable as a class
 * (`home-read-confinement.ts`); this list is the second layer for the entries
 * that stay readable on purpose (`~/.cache`, `~/.local`, `~/.cargo`) and the
 * only layer on Linux/Windows paths outside that class.
 */

import { existsSync } from "node:fs";
import path from "node:path";

/**
 * Directories and files of the home that hold credentials, on every platform. The kind matters:
 * an adapter masks a directory another way than a file, and Windows creates a missing one.
 */
const HOME_CREDENTIAL_DIRECTORIES = [
  ".ssh",
  ".aws",
  ".gnupg",
  ".kube",
  ".azure",
  ".config/gh",
  ".config/gcloud",
  ".config/glab-cli",
  ".config/rclone",
  ".config/op",
  ".op",
  ".config/netlify",
  ".config/doctl",
  ".config/heroku",
  ".config/flyctl",
  ".fly",
  ".foundry/keystores",
  ".config/configstore",
  ".config/.wrangler",
  ".wrangler",
  ".vercel",
  ".local/share/com.vercel.cli",
  ".local/share/opencode",
  ".huggingface",
  ".config/huggingface",
  ".codex",
  ".terraform.d/plugin-cache-credentials",
  ".zsh_sessions",
  ".docker/contexts/tls",
  ".orbstack/ssh",
  ".local/share/atuin",
  ".local/share/python_keyring",
  ".gradle/init.d",
  ".docker/tls"
] as const;

const HOME_CREDENTIAL_FILES = [
  ".netrc",
  ".git-credentials",
  ".docker/config.json",
  ".docker/ca.pem",
  ".docker/cert.pem",
  ".docker/key.pem",
  ".gradle/init.gradle",
  ".nuget/NuGet/NuGet.Config",
  ".conan/.conan.db",
  ".julia/logs/repl_history.jl",
  ".platformio/appstate.json",
  ".cabal/config",
  // Package-registry and vault tokens: user-level config only, a project's own
  // `.npmrc` / `pip.conf` stay readable.
  ".npmrc",
  ".yarnrc",
  ".yarnrc.yml",
  ".pypirc",
  ".config/pip/pip.conf",
  ".pip/pip.conf",
  ".gradle/gradle.properties",
  ".m2/settings.xml",
  ".m2/settings-security.xml",
  ".cargo/credentials",
  ".cargo/credentials.toml",
  ".config/composer/auth.json",
  ".composer/auth.json",
  ".vault-token",
  ".pgpass",
  ".my.cnf",
  ".terraform.d/credentials.tfrc.json",
  ".claude.json",
  ".claude.json.backup",
  ".cache/huggingface/token",
  ".cache/huggingface/stored_tokens",
  // Token files inside toolchain homes that home-read-confinement opens.
  ".gem/credentials",
  ".pub-cache/credentials.json",
  ".ivy2/.credentials",
  ".sbt/.credentials",
  ".hex/hex.config",
  ".rye/credentials",
  ".pulumi/credentials.json",
  // Shell and REPL histories carry pasted tokens and connection strings.
  ".zsh_history",
  ".bash_history",
  ".python_history",
  ".psql_history",
  ".mysql_history",
  ".node_repl_history",
  ".lesshst",
  ".local/share/fish/fish_history",
  // adb's private key; its `.pub` half stays readable.
  ".android/adbkey"
] as const;

/** Chromium-family browsers under `Application Support` (macOS). */
const DARWIN_BROWSER_DIRECTORIES = [
  ["Google", "Chrome"],
  ["Google", "Chrome Beta"],
  ["Google", "Chrome Canary"],
  ["Chromium"],
  ["Firefox"],
  ["BraveSoftware"],
  ["Microsoft Edge"],
  ["Arc"],
  ["Vivaldi"],
  ["com.operasoftware.Opera"],
  ["Orion"],
  ["zen"],
  ["Zen"]
] as const;

/** Browser profile roots under `~/.config` (Linux). */
const LINUX_BROWSER_DIRECTORIES = [
  ".config/google-chrome",
  ".config/google-chrome-beta",
  ".config/google-chrome-unstable",
  ".config/chromium",
  ".config/BraveSoftware",
  ".config/microsoft-edge",
  ".config/vivaldi",
  ".config/opera",
  ".mozilla",
  ".zen",
  ".local/share/keyrings",
  // snap and flatpak keep browser profiles in their own homes.
  "snap/firefox/common/.mozilla",
  "snap/chromium/common/chromium",
  ".var/app/org.mozilla.firefox",
  ".var/app/com.google.Chrome",
  ".var/app/org.chromium.Chromium",
  ".var/app/com.brave.Browser",
  ".var/app/com.microsoft.Edge"
] as const;

const WINDOWS_LOCAL_BROWSERS = [
  ["Google", "Chrome", "User Data"],
  ["Google", "Chrome Beta", "User Data"],
  ["Google", "Chrome SxS", "User Data"],
  ["Chromium", "User Data"],
  ["Microsoft", "Edge", "User Data"],
  ["BraveSoftware"],
  ["Vivaldi", "User Data"]
] as const;

export interface CredentialStorePaths {
  directories: string[];
  files: string[];
}

export function credentialStorePaths(
  homeDir: string,
  platform: NodeJS.Platform,
  appData: string | undefined,
  localAppData: string | undefined
): CredentialStorePaths {
  const home = (rel: string) => path.join(homeDir, ...rel.split("/"));
  const directories = HOME_CREDENTIAL_DIRECTORIES.map(home);
  const files = HOME_CREDENTIAL_FILES.map(home);
  const library = (...parts: string[]) => path.join(homeDir, "Library", ...parts);
  if (platform === "darwin") {
    const support = (...parts: string[]) => library("Application Support", ...parts);
    directories.push(
      library("Keychains"),
      library("Cookies"),
      library("Safari"),
      ...DARWIN_BROWSER_DIRECTORIES.map((parts) => support(...parts))
    );
    files.push(support("Claude", "config.json"));
  } else if (platform === "win32") {
    if (localAppData) {
      directories.push(...WINDOWS_LOCAL_BROWSERS.map((parts) => path.join(localAppData, ...parts)));
    }
    if (appData) {
      directories.push(
        path.join(appData, "Mozilla", "Firefox"),
        path.join(appData, "Opera Software"),
        path.join(appData, "zen")
      );
      files.push(path.join(appData, "Claude", "config.json"));
    }
  } else {
    directories.push(...LINUX_BROWSER_DIRECTORIES.map(home));
    files.push(home(".config/Claude/config.json"));
  }
  return { directories, files };
}

/**
 * Environment that points a tool at a stand-in for a hidden credential store it
 * reads on every run. NuGet reads the user's `NuGet.Config` (which may hold
 * package-source passwords) on every restore and fails on the denial, so every
 * `dotnet build` would need an escalate: inside the sandbox the .NET CLI gets
 * its own empty home under `tmpDir`, where NuGet writes a default config, and
 * keeps the user's package folder. Values the caller's env already sets win.
 */
export function credentialStoreStandInEnv(
  env: NodeJS.ProcessEnv,
  tmpDir: string,
  homeDir: string
): Record<string, string> {
  if (env.DOTNET_CLI_HOME || !existsSync(path.join(homeDir, ".nuget", "NuGet", "NuGet.Config"))) {
    return {};
  }
  return {
    DOTNET_CLI_HOME: path.join(tmpDir, "dotnet-home"),
    NUGET_PACKAGES: env.NUGET_PACKAGES || path.join(homeDir, ".nuget", "packages")
  };
}
