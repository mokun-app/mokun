import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { getGlobalConfigDir } from "@mokun/core";
import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, describe, expect, it, vi } from "vitest";

import { canonicalizeSandboxPath, resolveSandboxSecretDenyPaths } from "./cache-paths.js";
import { credentialStorePaths } from "../workspace/credential-stores.js";
import {
  HOME_READABLE_ENTRIES,
  homeReadMaskTargets,
  homeReadableRoots
} from "./home-read-confinement.js";
import { buildHomeContainmentRules } from "./home-containment.js";
import { buildHomeContainmentBindArgs, buildBwrapArgv } from "./linux-bwrap.js";
import { PROCESS_ENV_ISOLATION_RULES, buildSeatbeltProfile } from "./profile-generator.js";
import { windowsProjectDenies } from "./windows-project-denies.js";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

/** Entries of Mokun's config dir no sandboxed command may read. */
const SECRET_CONFIG_ENTRIES = [
  "mcp.json",
  "memories.db",
  "sessions",
  "incognito",
  "mcp-project-trust.json",
  "provider-settings.json",
  "mcp-oauth"
];
/** Entries a sandboxed command legitimately reads. */
const READABLE_CONFIG_ENTRIES = ["skills", "skills-chat", "lsp", "office-pack"];

/** Config files of other tools that run code the next time that tool starts, relative to the home. */
const CODE_EXEC_PATHS = [
  ".claude/settings.json",
  ".claude/commands/x.md",
  ".codex/config.toml",
  ".cursor/mcp.json",
  ".vscode/extensions/ext/extension.js",
  "Library/Application Support/Code/User/settings.json",
  ".config/opencode/opencode.json",
  ".yarnrc.yml",
  ".config/pip/pip.conf",
  ".gradle/gradle.properties",
  ".config/direnv/direnvrc",
  ".nvm/nvm.sh",
  ".cargo/env",
  ".oh-my-zsh/oh-my-zsh.sh",
  ".sdkman/bin/sdkman-init.sh",
  ".asdf/asdf.sh",
  ".zshrc",
  ".brand-new-dotfile"
];

function seed() {
  const home = canonicalizeSandboxPath(makeTempDirSync("mokun-confine-"));
  vi.spyOn(os, "homedir").mockReturnValue(home);
  const configDir = getGlobalConfigDir({ platform: process.platform, homeDir: home });
  fs.mkdirSync(configDir, { recursive: true });
  for (const name of [...SECRET_CONFIG_ENTRIES, ...READABLE_CONFIG_ENTRIES]) {
    const file = path.join(configDir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, "x");
  }
  for (const rel of CODE_EXEC_PATHS.filter((p) => p !== ".brand-new-dotfile")) {
    const file = path.join(home, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, "x");
  }
  fs.mkdirSync(path.join(home, ".npm"), { recursive: true });
  const project = path.join(home, "work", "proj");
  fs.mkdirSync(project, { recursive: true });
  return { home, configDir, project };
}

type Verdict = "allow" | "deny";

/**
 * Last-match evaluation of the subpath / literal / regex rules of a Seatbelt
 * profile for one operation. A rule naming `file-read-data` outranks any
 * wildcard `file-read*` rule whatever their order (measured with sandbox-exec).
 */
function seatbeltVerdict(profile: string, op: "write" | "read", target: string): Verdict {
  const last: { specific?: Verdict; wild?: Verdict } = {};
  const rule = /\((allow|deny) ([a-z*\- ]+?) \((subpath|literal|regex) (#?"(?:[^"\\]|\\.)*")\)\)/g;
  for (const match of profile.matchAll(rule)) {
    const [, action, ops, filter, raw] = match;
    const names = ops!.split(" ");
    const specific = op === "read" && names.includes("file-read-data");
    const wild = names.includes(op === "write" ? "file-write*" : "file-read*");
    if (!specific && !wild) continue;
    const value = raw!.startsWith("#") ? raw!.slice(2, -1) : JSON.parse(raw!);
    const hit =
      filter === "regex"
        ? new RegExp(value as string).test(target)
        : filter === "literal"
          ? target === value
          : target === value || target.startsWith(`${value as string}/`);
    if (!hit) continue;
    if (specific) last.specific = action as Verdict;
    if (wild) last.wild = action as Verdict;
  }
  return last.specific ?? last.wild ?? (op === "read" ? "allow" : "deny");
}

describe("process environment isolation", () => {
  it("denies foreign process-info after the broad process and sysctl allows", () => {
    const profile = buildSeatbeltProfile({ workspaceRoot: os.tmpdir(), fullNetwork: false });
    const allow = profile.indexOf("(allow sysctl-read)");
    for (const rule of PROCESS_ENV_ISOLATION_RULES) {
      expect(profile.indexOf(rule)).toBeGreaterThan(allow);
    }
    expect(profile).toContain("(deny process-info-pidinfo)");
    expect(profile).toContain("(allow process-info-pidinfo (target same-sandbox))");
  });
});

describe("Mokun config dir is unreadable but for the legitimate entries", () => {
  it("Seatbelt: every secret entry is read-denied, the readable ones and a project inside are not", () => {
    const { configDir, project } = seed();
    const chat = path.join(configDir, "Chat Workspace", "c1");
    fs.mkdirSync(chat, { recursive: true });
    const profile = buildSeatbeltProfile({ workspaceRoot: chat, fullNetwork: false });
    for (const name of SECRET_CONFIG_ENTRIES) {
      expect(seatbeltVerdict(profile, "read", path.join(configDir, name))).toBe("deny");
      expect(seatbeltVerdict(profile, "read", path.join(configDir, name, "x"))).toBe("deny");
    }
    for (const name of READABLE_CONFIG_ENTRIES) {
      expect(seatbeltVerdict(profile, "read", path.join(configDir, name, "f"))).toBe("allow");
    }
    expect(seatbeltVerdict(profile, "read", path.join(chat, "a.txt"))).toBe("allow");
    expect(seatbeltVerdict(profile, "write", path.join(chat, "a.txt"))).toBe("allow");
    const other = buildSeatbeltProfile({ workspaceRoot: project, fullNetwork: false });
    expect(seatbeltVerdict(other, "read", path.join(configDir, "mcp.json"))).toBe("deny");
  });

  it("Seatbelt: a read root or read-only path inside the config dir is readable, not writable", () => {
    const { configDir, project } = seed();
    const pack = path.join(configDir, "staging", "pack");
    fs.mkdirSync(pack, { recursive: true });
    const profile = buildSeatbeltProfile({
      workspaceRoot: project,
      fullNetwork: false,
      extraReadOnlyPaths: [pack]
    });
    expect(seatbeltVerdict(profile, "read", path.join(pack, "run.sh"))).toBe("allow");
    expect(seatbeltVerdict(profile, "write", path.join(pack, "run.sh"))).toBe("deny");
    expect(seatbeltVerdict(profile, "read", path.join(configDir, "staging", "other"))).toBe("deny");
  });

  it("bwrap: the config dir is an empty read-only tmpfs with only the readable entries bound back", async () => {
    const { configDir, project } = seed();
    const bin = makeTempDirSync("mokun-confine-bwrap-");
    fs.writeFileSync(path.join(bin, "bwrap"), "#!/bin/sh\n", { mode: 0o755 });
    vi.stubEnv("MOKUN_BWRAP_PATH", path.join(bin, "bwrap"));
    const { argv } = buildBwrapArgv({ workspaceRoot: project, fullNetwork: false }, ["/bin/sh"]);
    const tmpfs = argv.findIndex((arg, i) => arg === "--tmpfs" && argv[i + 1] === configDir);
    expect(tmpfs).toBeGreaterThan(-1);
    const bound = (name: string) =>
      argv.some(
        (arg, i) => i > tmpfs && arg === "--ro-bind" && argv[i + 1] === path.join(configDir, name)
      );
    for (const name of SECRET_CONFIG_ENTRIES) expect(bound(name)).toBe(false);
    for (const name of READABLE_CONFIG_ENTRIES) expect(bound(name)).toBe(true);
    expect(argv[argv.indexOf("--remount-ro", tmpfs) + 1]).toBe(configDir);
    expect(argv).toContain("--unshare-ipc");
  });

  it("Windows: the secret entries get deny-read ACEs, the readable ones do not", () => {
    const { configDir, project } = seed();
    const { denyRead } = windowsProjectDenies({ workspaceRoot: project, fullNetwork: false });
    for (const name of SECRET_CONFIG_ENTRIES) {
      expect(denyRead).toContain(path.join(configDir, name));
    }
    for (const name of READABLE_CONFIG_ENTRIES) {
      expect(denyRead).not.toContain(path.join(configDir, name));
    }
  });

  it("Windows: an atomic write's temp sibling is no deny target", () => {
    const { configDir, project } = seed();
    const sibling = path.join(configDir, "latency-model.json.3495942bc28b.tmp");
    fs.writeFileSync(sibling, "{}");
    const { denyRead, denyWrite } = windowsProjectDenies({
      workspaceRoot: project,
      fullNetwork: false
    });
    expect(denyRead).not.toContain(sibling);
    expect(denyWrite).not.toContain(sibling);
    expect(denyRead).toContain(path.join(configDir, "mcp.json"));
  });
});

describe("a workspace that is the home denies the code-executing configs as a class", () => {
  it("Seatbelt: every sample path is write-denied; caches, temp and the workspace stay writable", () => {
    const { home } = seed();
    const profile = buildSeatbeltProfile({ workspaceRoot: home, fullNetwork: false });
    for (const rel of CODE_EXEC_PATHS) {
      expect(seatbeltVerdict(profile, "write", path.join(home, rel)), rel).toBe("deny");
    }
    expect(seatbeltVerdict(profile, "write", path.join(home, ".npm", "_cacache", "x"))).toBe(
      "allow"
    );
    expect(seatbeltVerdict(profile, "write", path.join(home, "work", "a.txt"))).toBe("allow");
    expect(seatbeltVerdict(profile, "write", path.join(os.tmpdir(), "x"))).toBe("allow");
  });

  it("Seatbelt: no rule when no write root reaches the home", () => {
    const { home } = seed();
    expect(buildHomeContainmentRules([path.join(home, "work")], home)).toEqual([]);
    expect(buildHomeContainmentRules([path.dirname(home)], home)).not.toEqual([]);
  });

  it("bwrap: existing dot-entries and Library bind read-only before the caches bind back", () => {
    const { home } = seed();
    const args = buildHomeContainmentBindArgs([home], home);
    const targets = args.filter((_, i) => args[i - 1] === "--ro-bind" && i % 3 === 1);
    for (const rel of CODE_EXEC_PATHS.filter((p) => p !== ".brand-new-dotfile")) {
      const top = rel.split("/")[0]!;
      expect(targets, rel).toContain(path.join(home, top));
    }
    expect(buildHomeContainmentBindArgs([path.join(home, "work")], home)).toEqual([]);
  });
});

/** Credential stores that must be read-denied on every platform, whatever the adapter. */
const CREDENTIAL_SAMPLES = [
  ".codex/auth.json",
  ".local/share/opencode/auth.json",
  ".claude.json",
  ".zsh_history",
  ".bash_history",
  ".yarnrc.yml",
  ".config/pip/pip.conf",
  ".gradle/gradle.properties",
  ".m2/settings.xml",
  ".config/rclone/rclone.conf",
  ".config/op/config",
  ".local/share/com.vercel.cli/auth.json",
  ".config/netlify/config.json",
  ".wrangler/config/default.toml",
  ".fly/config.yml",
  ".cache/huggingface/token",
  ".huggingface/token",
  ".cargo/credentials.toml",
  ".npmrc"
];
const DARWIN_BROWSER_SAMPLES = [
  "Library/Application Support/Vivaldi/Default/Cookies",
  "Library/Application Support/com.operasoftware.Opera/Cookies",
  "Library/Application Support/Chromium/Default/Login Data",
  "Library/Application Support/Orion/Defaults/x",
  "Library/Application Support/zen/Profiles/p/cookies.sqlite",
  "Library/Application Support/Google/Chrome Beta/Default/Cookies",
  "Library/Application Support/Google/Chrome Canary/Default/Cookies",
  "Library/Application Support/Claude/config.json"
];
const LINUX_BROWSER_SAMPLES = [
  ".config/vivaldi/Default/Cookies",
  ".config/opera/Default/Cookies",
  ".config/google-chrome-beta/Default/Cookies",
  ".zen/p/cookies.sqlite",
  "snap/firefox/common/.mozilla/firefox/p/logins.json",
  ".var/app/org.mozilla.firefox/.mozilla/firefox/p/logins.json",
  ".var/app/com.google.Chrome/config/google-chrome/Default/Cookies",
  "snap/chromium/common/chromium/Default/Cookies"
];

function coveredBy(stores: { directories: string[]; files: string[] }, target: string): boolean {
  return (
    stores.files.includes(target) ||
    stores.directories.some((dir) => target === dir || target.startsWith(dir + path.sep))
  );
}

describe("credential stores are denied in every adapter", () => {
  it("the shared list covers each sample on its platforms", () => {
    const home = "/home/dev";
    const mac = credentialStorePaths(home, "darwin", undefined, undefined);
    const linux = credentialStorePaths(home, "linux", undefined, undefined);
    for (const rel of [...CREDENTIAL_SAMPLES, ...DARWIN_BROWSER_SAMPLES]) {
      expect(coveredBy(mac, path.join(home, rel)), `darwin ${rel}`).toBe(true);
    }
    for (const rel of [...CREDENTIAL_SAMPLES, ...LINUX_BROWSER_SAMPLES]) {
      expect(coveredBy(linux, path.join(home, rel)), `linux ${rel}`).toBe(true);
    }
    const win = credentialStorePaths(
      "C:\\Users\\dev",
      "win32",
      "C:\\AppData\\Roaming",
      "C:\\AppData\\Local"
    );
    expect(win.directories).toContain(path.join("C:\\AppData\\Local", "Vivaldi", "User Data"));
  });

  it("each opened toolchain home lists its known secret files as credential stores", () => {
    const home = "/home/dev";
    const stores = credentialStorePaths(home, "linux", undefined, undefined);
    const secretsByToolchain: Record<string, string[]> = {
      ".local": [
        ".local/share/atuin/key",
        ".local/share/atuin/history.db",
        ".local/share/python_keyring/x"
      ],
      ".nuget": [".nuget/NuGet/NuGet.Config"],
      ".gradle": [".gradle/init.gradle", ".gradle/init.d/a.gradle", ".gradle/gradle.properties"],
      ".julia": [".julia/logs/repl_history.jl"],
      ".conan": [".conan/.conan.db"],
      ".platformio": [".platformio/appstate.json"],
      ".cabal": [".cabal/config"],
      ".pulumi": [".pulumi/credentials.json"],
      ".foundry": [".foundry/keystores/ab12"],
      ".docker": [".docker/key.pem", ".docker/contexts/tls/abc/docker/key.pem"],
      ".orbstack": [".orbstack/ssh/id_ed25519"]
    };
    for (const [toolchain, files] of Object.entries(secretsByToolchain)) {
      if (toolchain !== ".docker" && toolchain !== ".orbstack") {
        expect(HOME_READABLE_ENTRIES as readonly string[], toolchain).toContain(toolchain);
      }
      for (const rel of files) expect(coveredBy(stores, path.join(home, rel)), rel).toBe(true);
    }
  });

  it("version-manager and toolchain homes are listed readable", () => {
    for (const home of [
      ".nodenv",
      ".jenv",
      ".goenv",
      ".pixi",
      ".elan",
      ".proto",
      ".tfenv",
      ".krew"
    ]) {
      expect(HOME_READABLE_ENTRIES as readonly string[], home).toContain(home);
    }
  });

  it("Seatbelt denies those secret files inside the opened toolchain homes", () => {
    const { home, project } = seed();
    const profile = buildSeatbeltProfile({ workspaceRoot: project, fullNetwork: false });
    for (const rel of [
      ".local/share/atuin/key",
      ".nuget/NuGet/NuGet.Config",
      ".gradle/init.d/a.gradle",
      ".cabal/config",
      ".docker/key.pem"
    ]) {
      expect(seatbeltVerdict(profile, "read", path.join(home, rel)), rel).toBe("deny");
    }
  });

  it("a PATH entry ~/.X/bin never opens ~/.X unless .X is a listed toolchain home", () => {
    const home = "/home/dev";
    const listed = new Set<string>(HOME_READABLE_ENTRIES);
    for (const dir of [".orbstack", ".docker", ".rd", ".lmstudio", ".opencode", ".cargo"]) {
      const roots = homeReadableRoots({
        homeDir: home,
        platform: "linux",
        pathEnv: `${home}/${dir}/bin:/usr/bin`
      });
      expect(roots.includes(path.join(home, dir)), dir).toBe(listed.has(dir));
      expect(roots).toContain(path.join(home, dir, "bin"));
    }
  });

  it("Seatbelt denies reads of every sample, also inside the toolchain entries that stay open", () => {
    const { home, project } = seed();
    const profile = buildSeatbeltProfile({ workspaceRoot: project, fullNetwork: false });
    const samples =
      process.platform === "darwin"
        ? [...CREDENTIAL_SAMPLES, ...DARWIN_BROWSER_SAMPLES]
        : [...CREDENTIAL_SAMPLES, ...LINUX_BROWSER_SAMPLES];
    for (const rel of samples) {
      expect(seatbeltVerdict(profile, "read", path.join(home, rel)), rel).toBe("deny");
    }
  });

  it("Seatbelt closes an unknown dot-entry and Application Support, and opens the toolchains", () => {
    const { home, project } = seed();
    const profile = buildSeatbeltProfile({
      workspaceRoot: project,
      fullNetwork: false,
      pathEnv: `${home}/.somemanager/shims:/usr/bin`
    });
    for (const rel of [
      ".brandnewagent/token",
      ".config/anything/secret",
      "work/readme.md",
      // Application Support is closed for the darwin profile only; Seatbelt never runs elsewhere.
      ...(process.platform === "darwin" ? ["Library/Application Support/AnyApp/db"] : [])
    ]) {
      expect(seatbeltVerdict(profile, "read", path.join(home, rel)), rel).toBe("deny");
    }
    for (const rel of [
      ".gitconfig",
      ".config/git/ignore",
      ".cargo/registry/index",
      ".rustup/toolchains/x",
      ".nvm/versions/node/v22/bin/node",
      ".cache/uv/wheel",
      ".local/bin/uv",
      ".somemanager/shims/tool"
    ]) {
      expect(seatbeltVerdict(profile, "read", path.join(home, rel)), rel).toBe("allow");
    }
  });

  it("bwrap hides every sample and the unknown entries; the toolchains stay", async () => {
    const { home, project } = seed();
    const all = [
      ...CREDENTIAL_SAMPLES,
      ...(process.platform === "linux" ? LINUX_BROWSER_SAMPLES : []),
      ".brandnewagent/token",
      ".config/anything/secret"
    ];
    for (const rel of all) {
      fs.mkdirSync(path.dirname(path.join(home, rel)), { recursive: true });
      fs.writeFileSync(path.join(home, rel), "x");
    }
    fs.mkdirSync(path.join(home, ".config", "git"), { recursive: true });
    fs.writeFileSync(path.join(home, ".gitconfig"), "x");
    const bin = makeTempDirSync("mokun-confine-cred-");
    fs.writeFileSync(path.join(bin, "bwrap"), "#!/bin/sh\n", { mode: 0o755 });
    vi.stubEnv("MOKUN_BWRAP_PATH", path.join(bin, "bwrap"));
    const { argv } = buildBwrapArgv({ workspaceRoot: project, fullNetwork: false }, ["/bin/sh"]);
    // The private /tmp tmpfs covers a home under /tmp (Linux temp dirs) without masking anything of its own.
    const hidden = (target: string) =>
      argv.some(
        (arg, i) =>
          (arg === "--tmpfs" &&
            argv[i + 1] !== "/tmp" &&
            (target === argv[i + 1] || target.startsWith(`${argv[i + 1]}/`))) ||
          (arg === "--ro-bind" && argv[i + 1] === "/dev/null" && argv[i + 2] === target)
      );
    for (const rel of all) expect(hidden(path.join(home, rel)), rel).toBe(true);
    expect(hidden(path.join(home, ".gitconfig"))).toBe(false);
    expect(hidden(path.join(home, ".config", "git"))).toBe(false);
    const targets = homeReadMaskTargets({ homeDir: home });
    expect(targets).toContain(path.join(home, ".brandnewagent"));
    expect(targets).not.toContain(path.join(home, ".config"));
  });

  it("bwrap lays no mount inside Mokun's read-only state tmpfs", () => {
    const platform = Object.getOwnPropertyDescriptor(process, "platform");
    Object.defineProperty(process, "platform", { value: "linux" });
    try {
      const { configDir, project } = seed();
      fs.mkdirSync(path.join(configDir, "host-cwd"));
      const bin = makeTempDirSync("mokun-confine-state-");
      fs.writeFileSync(path.join(bin, "bwrap"), "#!/bin/sh\n", { mode: 0o755 });
      vi.stubEnv("MOKUN_BWRAP_PATH", path.join(bin, "bwrap"));
      const { argv } = buildBwrapArgv(
        {
          workspaceRoot: project,
          fullNetwork: false,
          extraReadOnlyPaths: [path.join(configDir, "lsp")]
        },
        ["/bin/sh"]
      );
      const sealed = argv.findIndex(
        (arg, i) => arg === "--remount-ro" && argv[i + 1] === configDir
      );
      expect(sealed).toBeGreaterThan(0);
      // Only a root bound back into the tmpfs is a mount point a later mask can use.
      const boundBack = READABLE_CONFIG_ENTRIES.map((name) => path.join(configDir, name));
      const later = argv.slice(sealed + 2).filter((arg) => arg.startsWith(`${configDir}/`));
      const outside = later.filter(
        (arg) => !boundBack.some((root) => arg === root || arg.startsWith(`${root}/`))
      );
      expect(outside).toEqual([]);
    } finally {
      if (platform) Object.defineProperty(process, "platform", platform);
    }
  });

  it("bwrap still masks a credential file inside a readable root bound back into the state tmpfs", () => {
    const platform = Object.getOwnPropertyDescriptor(process, "platform");
    Object.defineProperty(process, "platform", { value: "linux" });
    try {
      const { configDir, project } = seed();
      const skill = path.join(configDir, "demo-read-root");
      fs.mkdirSync(skill, { recursive: true });
      fs.writeFileSync(path.join(skill, ".env"), "TOKEN=x");
      const bin = makeTempDirSync("mokun-confine-state-");
      fs.writeFileSync(path.join(bin, "bwrap"), "#!/bin/sh\n", { mode: 0o755 });
      vi.stubEnv("MOKUN_BWRAP_PATH", path.join(bin, "bwrap"));
      const { argv } = buildBwrapArgv(
        { workspaceRoot: project, fullNetwork: false, extraReadOnlyPaths: [skill] },
        ["/bin/sh"]
      );
      const sealed = argv.indexOf("--remount-ro");
      const masks = argv.slice(sealed + 2);
      const at = masks.indexOf(path.join(skill, ".env"));
      expect(at).toBeGreaterThan(0);
      expect(masks.slice(at - 2, at)).toEqual(["--ro-bind", "/dev/null"]);
    } finally {
      if (platform) Object.defineProperty(process, "platform", platform);
    }
  });

  it("Windows reads the same list for its deny-read ACEs", () => {
    const { home } = seed();
    const secrets = resolveSandboxSecretDenyPaths({ homeDir: home, platform: "win32" });
    for (const rel of CREDENTIAL_SAMPLES) {
      expect(coveredBy(secrets, path.join(home, rel)), rel).toBe(true);
    }
  });
});

describe("git includes, docker contexts and small readable entries", () => {
  it("Seatbelt opens .gitconfig* siblings and the include targets, never a credential store", () => {
    const { home, project } = seed();
    fs.writeFileSync(
      path.join(home, ".gitconfig"),
      [
        "[user]",
        "  name = Ada",
        '[includeIf "gitdir:~/work/"]',
        "  path = ~/.gitconfig-work",
        "[include]",
        "  path = ~/.private-git/identity",
        "  path = ~/.netrc"
      ].join("\n")
    );
    const profile = buildSeatbeltProfile({ workspaceRoot: project, fullNetwork: false });
    for (const rel of [".gitconfig-work", ".gitconfig.local", ".private-git/identity"]) {
      expect(seatbeltVerdict(profile, "read", path.join(home, rel)), rel).toBe("allow");
    }
    expect(seatbeltVerdict(profile, "read", path.join(home, ".gitignore-other"))).toBe("deny");
    expect(seatbeltVerdict(profile, "read", path.join(home, ".netrc"))).toBe("deny");
    expect(seatbeltVerdict(profile, "read", path.join(home, ".tool-versions"))).toBe("allow");
    expect(seatbeltVerdict(profile, "read", path.join(home, ".zshenv"))).toBe("deny");
  });

  it("bwrap leaves .gitconfig* and include targets unmasked", () => {
    const { home } = seed();
    fs.writeFileSync(path.join(home, ".gitconfig"), "[include]\n  path = ~/.extra/git\n");
    for (const rel of [".gitconfig-work", ".extra/git", ".zshenv"]) {
      fs.mkdirSync(path.dirname(path.join(home, rel)), { recursive: true });
      fs.writeFileSync(path.join(home, rel), "x");
    }
    const targets = homeReadMaskTargets({ homeDir: home });
    expect(targets).not.toContain(path.join(home, ".gitconfig-work"));
    expect(targets).not.toContain(path.join(home, ".extra"));
    expect(targets).toContain(path.join(home, ".zshenv"));
  });

  it("dockerAccess opens ~/.docker, without it the directory stays closed", () => {
    const { home, project } = seed();
    const contexts = path.join(home, ".docker", "contexts", "meta", "abc", "meta.json");
    const closed = buildSeatbeltProfile({ workspaceRoot: project, fullNetwork: false });
    expect(seatbeltVerdict(closed, "read", contexts)).toBe("deny");
    const open = buildSeatbeltProfile({
      workspaceRoot: project,
      fullNetwork: false,
      dockerAccess: true
    });
    expect(seatbeltVerdict(open, "read", contexts)).toBe("allow");
    expect(seatbeltVerdict(open, "read", path.join(home, ".docker", "cli-plugins", "x"))).toBe(
      "allow"
    );
    fs.mkdirSync(path.join(home, ".docker", "contexts"), { recursive: true });
    expect(homeReadMaskTargets({ homeDir: home })).toContain(path.join(home, ".docker"));
    expect(homeReadMaskTargets({ homeDir: home, dockerAccess: true })).not.toContain(
      path.join(home, ".docker")
    );
  });

  it("generated images are readable in the config dir", () => {
    const { configDir, project } = seed();
    const profile = buildSeatbeltProfile({ workspaceRoot: project, fullNetwork: false });
    expect(
      seatbeltVerdict(profile, "read", path.join(configDir, "generated-images", "a.png"))
    ).toBe("allow");
  });
});
