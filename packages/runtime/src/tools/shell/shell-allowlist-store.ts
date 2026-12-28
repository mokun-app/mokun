/**
 * The shell allowlist on disk: the prefixes the user added for every project,
 * the ones they added for one, and the shipped ones they removed, never the
 * shipped list itself. A removed shipped prefix therefore stays removed, and a
 * change of the shipped list reaches every installation.
 */

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { defaultSettings } from "../../settings/default-settings.js";
import { updateFileAtomic } from "../../utils/atomic-write.js";
import { canonicalizePath } from "../../utils/canonical-path.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { isRecord } from "../../utils/unknown-record.js";
import { mergeAllowedCommands, normalizeAllowedCommands } from "./shell-allowlist-policy.js";

const ALLOWED_COMMANDS_FILE = "shell-allowed-commands.json";

/**
 * What a file without `removedShipped` holds beside the user's own prefixes:
 * the shipped list was written into it whole, so none of these is a choice.
 */
const WRITTEN_WITH_THE_SHIPPED_LIST = new Set(
  (
    "npm npx node yarn pnpm bun git gh ls cat echo pwd find grep head tail wc mkdir cp mv touch " +
    "tsc eslint prettier cargo rustc python python3 pip pip3 go gofmt brew curl wget make cmake " +
    "docker docker-compose swift swiftc ruby gem bundle java javac mvn gradle cd"
  ).split(" ")
);

/**
 * `allowedCommands` holds the user's own prefixes; the name is the one older
 * builds read. A shipped prefix among them is one the user allowed everywhere.
 * `projects`: the prefixes allowed in one project only, by its canonical folder.
 */
type StoredAllowlist = {
  allowedCommands: string[];
  removedShipped: string[];
  projects: Record<string, string[]>;
};

const NOTHING_STORED: StoredAllowlist = { allowedCommands: [], removedShipped: [], projects: {} };

function shippedCommands(): string[] {
  return defaultSettings.allowedCommands;
}

function parseProjects(raw: unknown): Record<string, string[]> {
  if (!isRecord(raw)) return {};
  return Object.fromEntries(
    Object.entries(raw)
      .map(([root, prefixes]) => [root, normalizeAllowedCommands(prefixes)] as const)
      .filter(([, prefixes]) => prefixes.length > 0)
  );
}

function parseStored(text: string | undefined): StoredAllowlist {
  if (text === undefined) return NOTHING_STORED;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    noteSuppressedError("shell-allowlist-store.parseStored", error);
    return NOTHING_STORED;
  }
  const listed = normalizeAllowedCommands(isRecord(raw) ? raw.allowedCommands : raw);
  if (isRecord(raw) && Array.isArray(raw.removedShipped)) {
    return {
      allowedCommands: listed,
      removedShipped: normalizeAllowedCommands(raw.removedShipped),
      projects: parseProjects(raw.projects)
    };
  }
  return {
    allowedCommands: listed.filter((prefix) => !WRITTEN_WITH_THE_SHIPPED_LIST.has(prefix)),
    removedShipped:
      listed.length === 0 ? [] : shippedCommands().filter((prefix) => !listed.includes(prefix)),
    projects: {}
  };
}

function readStored(file: string): StoredAllowlist {
  try {
    return parseStored(existsSync(file) ? readFileSync(file, "utf8") : undefined);
  } catch (error) {
    noteSuppressedError("shell-allowlist-store.readStored", error);
    return parseStored(undefined);
  }
}

/** The prefixes that run without asking: the shipped ones the user kept, then their own. */
export function loadAllowedCommands(configDir: string): string[] {
  const stored = readStored(path.join(configDir, ALLOWED_COMMANDS_FILE));
  const kept = shippedCommands().filter((prefix) => !stored.removedShipped.includes(prefix));
  return mergeAllowedCommands(kept, stored.allowedCommands);
}

function storeAllowlist({ projects, ...app }: StoredAllowlist): string {
  const perProject = Object.keys(projects).length > 0 ? { projects } : {};
  return JSON.stringify({ schemaVersion: 2, ...app, ...perProject }, null, 2);
}

/** The prefixes the user allowed in the project at `root` only, oldest first. */
export function loadProjectCommands(configDir: string, root: string): string[] {
  const { projects } = readStored(path.join(configDir, ALLOWED_COMMANDS_FILE));
  return projects[canonicalizePath(root)] ?? [];
}

/** What a command of the project at `root` is checked against: the list for every project, then its own. */
export function allowedCommandsFor(
  configDir: string,
  root: string
): { allowedCommands: string[]; shippedEverywhere: string[] } {
  const own = loadProjectCommands(configDir, root);
  return {
    allowedCommands: mergeAllowedCommands(loadAllowedCommands(configDir), own),
    // The user named these themselves, so they also answer outside the project folder.
    shippedEverywhere: [...loadShippedEverywhere(configDir), ...own.filter(isShipped)]
  };
}

/** Adds and removes prefixes of the project at `root`; every other list stays as the file holds it. */
export function changeProjectCommands(
  configDir: string,
  root: string,
  change: { add?: readonly string[]; remove?: readonly string[] }
): void {
  const key = canonicalizePath(root);
  updateFileAtomic(path.join(configDir, ALLOWED_COMMANDS_FILE), (current) => {
    const stored = parseStored(current);
    const { [key]: before = [], ...others } = stored.projects;
    const next = mergeAllowedCommands(before, [...(change.add ?? [])]).filter(
      (prefix) => !change.remove?.includes(prefix)
    );
    return storeAllowlist({
      ...stored,
      projects: next.length > 0 ? { ...others, [key]: next } : others
    });
  });
}

function isShipped(prefix: string): boolean {
  return shippedCommands().includes(prefix);
}

/** The shipped prefixes the user allowed themselves, so they answer outside the project too. */
export function loadShippedEverywhere(configDir: string): string[] {
  return readStored(path.join(configDir, ALLOWED_COMMANDS_FILE)).allowedCommands.filter(isShipped);
}

/**
 * The user named these prefixes: a shipped one among them now answers
 * everywhere. It is on the list already, so a change of the list cannot say it.
 */
export function allowShippedEverywhere(configDir: string, prefixes: readonly string[]): void {
  const named = prefixes.filter(isShipped);
  if (named.length === 0) return;
  updateFileAtomic(path.join(configDir, ALLOWED_COMMANDS_FILE), (current) => {
    const stored = parseStored(current);
    return storeAllowlist({
      ...stored,
      allowedCommands: mergeAllowedCommands(stored.allowedCommands, named),
      removedShipped: stored.removedShipped.filter((prefix) => !named.includes(prefix))
    });
  });
}

/** Shipped prefixes answer for the project only again: the named ones, or all (a reset to defaults). */
export function keepShippedInside(configDir: string, named?: readonly string[]): void {
  if (loadShippedEverywhere(configDir).length === 0) return;
  updateFileAtomic(path.join(configDir, ALLOWED_COMMANDS_FILE), (current) => {
    const stored = parseStored(current);
    return storeAllowlist({
      ...stored,
      allowedCommands: stored.allowedCommands.filter(
        (prefix) => !isShipped(prefix) || (named !== undefined && !named.includes(prefix))
      )
    });
  });
}

/**
 * Stores what one write changed, on top of what the file holds now: another
 * runtime's older copy of the list neither revives nor drops an entry.
 */
export function updateAllowedCommands(
  configDir: string,
  previous: readonly string[],
  next: readonly string[]
): void {
  const added = next.filter((prefix) => !previous.includes(prefix));
  const removed = previous.filter((prefix) => !next.includes(prefix));
  if (added.length === 0 && removed.length === 0) return;
  const shipped = shippedCommands();
  updateFileAtomic(path.join(configDir, ALLOWED_COMMANDS_FILE), (current) => {
    const stored = parseStored(current);
    const own = added.filter((prefix) => !shipped.includes(prefix));
    return storeAllowlist({
      ...stored,
      allowedCommands: mergeAllowedCommands(stored.allowedCommands, own).filter(
        (prefix) => !removed.includes(prefix)
      ),
      removedShipped: mergeAllowedCommands(
        stored.removedShipped,
        removed.filter((prefix) => shipped.includes(prefix))
      ).filter((prefix) => !added.includes(prefix))
    });
  });
}
