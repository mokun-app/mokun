/**
 * The app-wide shell allowlist on disk: the prefixes the user added and the
 * shipped ones they removed, never the shipped list itself. A removed shipped
 * prefix therefore stays removed, and a change of the shipped list reaches
 * every installation.
 */

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { defaultSettings } from "../../settings/default-settings.js";
import { updateFileAtomic } from "../../utils/atomic-write.js";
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
 */
type StoredAllowlist = { allowedCommands: string[]; removedShipped: string[] };

function shippedCommands(): string[] {
  return defaultSettings.allowedCommands;
}

function parseStored(text: string | undefined): StoredAllowlist {
  if (text === undefined) return { allowedCommands: [], removedShipped: [] };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    noteSuppressedError("shell-allowlist-store.parseStored", error);
    return { allowedCommands: [], removedShipped: [] };
  }
  const listed = normalizeAllowedCommands(isRecord(raw) ? raw.allowedCommands : raw);
  if (isRecord(raw) && Array.isArray(raw.removedShipped)) {
    return {
      allowedCommands: listed,
      removedShipped: normalizeAllowedCommands(raw.removedShipped)
    };
  }
  return {
    allowedCommands: listed.filter((prefix) => !WRITTEN_WITH_THE_SHIPPED_LIST.has(prefix)),
    removedShipped:
      listed.length === 0 ? [] : shippedCommands().filter((prefix) => !listed.includes(prefix))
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

function storeAllowlist(stored: StoredAllowlist): string {
  return JSON.stringify({ schemaVersion: 2, ...stored }, null, 2);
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
      allowedCommands: mergeAllowedCommands(stored.allowedCommands, named),
      removedShipped: stored.removedShipped.filter((prefix) => !named.includes(prefix))
    });
  });
}

/** Shipped prefixes answer for the project only again (a reset to defaults). */
export function keepShippedInside(configDir: string): void {
  if (loadShippedEverywhere(configDir).length === 0) return;
  updateFileAtomic(path.join(configDir, ALLOWED_COMMANDS_FILE), (current) => {
    const stored = parseStored(current);
    return storeAllowlist({
      ...stored,
      allowedCommands: stored.allowedCommands.filter((prefix) => !isShipped(prefix))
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
