/** Mokun's own state (config dir, `~/.mokun`) as a sandbox protects it. */

import os from "node:os";
import path from "node:path";

import { getGlobalConfigDir, getRuntimeRunDir } from "@mokun/core";
import { canonicalizeSandboxPath } from "./sandbox-canonical-path.js";
import {
  resolveSandboxSecretDenyPaths,
  spellingsOf,
  type SandboxSecretDenyInput,
  type SandboxSecretDenyPaths
} from "./sandbox-deny-paths.js";

/**
 * Entries of Mokun's own state that a sandboxed command legitimately reads:
 * installed skill packages (the Linux/Windows layout keeps them in the config
 * dir), the managed language-server prefix, the document pack, plot caches,
 * design assets, and the approved skill-package copies under `~/.mokun`. Public
 * code and assets, no secrets. Everything else there (MCP config with server
 * credentials, memory and session databases, trust stores) is unreadable.
 */
export const MOKUN_CONFIG_READABLE_ENTRIES = [
  "skills",
  "skills-chat",
  "skills-code",
  "lsp",
  "office-pack",
  "analysis-cache",
  "design-systems",
  "design-fonts",
  "generated-images"
] as const;
export const MOKUN_HOME_READABLE_ENTRIES = ["skill-hook-snapshots"] as const;

/**
 * Mokun's own state, which a write root can contain: the global config dir
 * (permission rules, hooks, trust stores, settings, MCP config, memory and
 * session databases) and `~/.mokun`. Whatever a file there holds is trusted
 * later by a process outside the sandbox, so the shell may not write ANY of
 * it, however a granted root (the home, `~/Library`, `~/.config`) reaches it,
 * and it holds credentials (MCP server env and headers) and other chats, so the
 * shell may not read it either, except `readableInside`.
 * `writableInside` are the write roots strictly inside those directories
 * (skill state, a chat workspace): the adapters keep them writable.
 * `readableInside` = `writableInside` plus {@link MOKUN_CONFIG_READABLE_ENTRIES}
 * and {@link MOKUN_HOME_READABLE_ENTRIES}.
 */
export interface MokunStateProtection {
  directories: string[];
  writableInside: string[];
  readableInside: string[];
}

/** The roots in `candidates` that lie strictly inside one of `directories`, both spellings. */
export function rootsInsideMokunState(
  directories: readonly string[],
  candidates: readonly string[]
): string[] {
  const strictlyInside = (inner: string, outer: string) =>
    inner.startsWith(outer.endsWith(path.sep) ? outer : `${outer}${path.sep}`);
  return [
    ...new Set(
      candidates
        .flatMap(spellingsOf)
        .filter((root) => directories.some((dir) => strictlyInside(root, dir)))
    )
  ];
}

export function resolveMokunStateProtection(
  writable: readonly string[],
  input: SandboxSecretDenyInput = {}
): MokunStateProtection {
  const homeDir = input.homeDir ?? os.homedir();
  const appData = input.appData ?? process.env.APPDATA;
  const configDir = getGlobalConfigDir({
    platform: input.platform ?? process.platform,
    homeDir,
    ...(appData ? { appData } : {})
  });
  const mokunHome = path.dirname(getRuntimeRunDir(homeDir));
  const directories = [...new Set([configDir, mokunHome].flatMap(spellingsOf))];
  const writableInside = rootsInsideMokunState(directories, writable);
  const readable = [
    ...MOKUN_CONFIG_READABLE_ENTRIES.map((name) => path.join(configDir, name)),
    ...MOKUN_HOME_READABLE_ENTRIES.map((name) => path.join(mokunHome, name))
  ].flatMap(spellingsOf);
  return {
    directories,
    writableInside,
    readableInside: [...new Set([...readable, ...writableInside])]
  };
}

/**
 * True when `candidate` is one of the secret paths or lies inside a secret
 * directory — for host-side code that moves bytes on a sandboxed process's
 * behalf (the sub-agent worktree merge) and must apply the same deny list.
 */
export function isSandboxSecretPath(
  candidate: string,
  deny: SandboxSecretDenyPaths = resolveSandboxSecretDenyPaths()
): boolean {
  const spellings = new Set([path.resolve(candidate), canonicalizeSandboxPath(candidate)]);
  for (const spelling of spellings) {
    if (deny.files.includes(spelling)) return true;
    if (
      deny.directories.some((dir) => spelling === dir || spelling.startsWith(`${dir}${path.sep}`))
    ) {
      return true;
    }
  }
  return false;
}
