/**
 * Path-boundary plane, read half — the folders a read tool names outside the
 * workspace. A write is judged in `path-boundary-policy.ts`; here an outside
 * folder is an `ask` the user answers once ("always allow this folder"), and a
 * credential store is a `deny` nobody can answer.
 */

import { realpathSync, statSync } from "node:fs";
import nodePath from "node:path";
import { phrase, renderBasePhrase } from "../../display-catalog/render-phrase.js";
import { parseNormalizedToolArguments } from "../dialect/tool-arg-normalize.js";
import { TOOL_EFFECTS } from "../../tools/tool-effects.js";
import { EXTERNAL_READ_ARGUMENTS } from "../../tools/tool-effects-path-arguments.js";
import { parseDocumentRef } from "../../utils/document-ref.js";
import { resolveWorkspaceToolPath } from "../../workspace/workspace-path-resolve.js";
import { isCredentialReadPath } from "../../tools/approval/external-read-approval.js";
import {
  isCredentialFileName,
  isInCredentialDirectory,
  isCredentialTemplateName
} from "../../utils/redaction.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { renderBlockedRefusal, type PolicyRefusal } from "./steering-render.js";
import type { PathBoundaryVerdict } from "./path-boundary-policy.js";

export function isUnderAllowedPrefix(absPath: string, prefixes: readonly string[]): boolean {
  const normalized = nodePath.resolve(absPath);
  return prefixes.some((prefix) => {
    const root = nodePath.resolve(prefix.trim());
    if (!root) return false;
    return normalized === root || normalized.startsWith(root + nodePath.sep);
  });
}

function buildOutsideReadRefusal(toolName: string, shown: string, asked = false): PolicyRefusal {
  return {
    code: "outside_workspace",
    body:
      `\`${toolName}\` may not read ${shown}: it is outside the project folder ` +
      `and ${noApprovalClause(asked, "you for confirmation")}. ` +
      (asked
        ? "Shell commands may not read it in this chat either. Continue without it, or ask what to do instead."
        : "Ask the user to attach the folder to this chat.")
  };
}

/** The refusal of a call that names a path the user would not open for reading in this chat. */
export function refusedReadRefusal(toolName: string, target: string): PolicyRefusal {
  return {
    code: "refused_read",
    body:
      `\`${toolName}\` did not run: it names \`${target}\`, and opening it for ` +
      "reading in this chat was not approved. Do not reach it another way. Continue without it, or tell the user " +
      "what you need from it and why."
  };
}

/** The refusal a caller that cannot ask returns for a non-`allow` verdict. */
export function boundaryRefusal(verdict: PathBoundaryVerdict): PolicyRefusal {
  return verdict.refusal ?? { code: "path_boundary", body: verdict.message };
}

/** A `deny` verdict: the typed refusal, plus its rendered text for callers that only show `message`. */
export function denyVerdict(refusal: PolicyRefusal, subject: string): PathBoundaryVerdict {
  return { decision: "deny", message: renderBlockedRefusal(refusal), refusal, subject };
}

/** Why the call was not allowed: no channel to ask on, or the question went unapproved. */
export function noApprovalClause(asked: boolean, noChannelTail: string): string {
  return asked
    ? "the request to do so was not approved"
    : `this session has no way to ask ${noChannelTail}`;
}

/**
 * Paths a call names to READ outside its workspace: a row's
 * `externalReadArguments`, else the read tools' `EXTERNAL_READ_ARGUMENTS`
 * (a document address names its file).
 */
export function externalReadPaths(toolName: string, argumentsJson: string): string[] {
  const rowKeys = TOOL_EFFECTS[toolName]?.externalReadArguments;
  const keys = rowKeys ?? EXTERNAL_READ_ARGUMENTS[toolName] ?? [];
  if (keys.length === 0) return [];
  const args = parseNormalizedToolArguments(argumentsJson ?? "", { toolName });
  return keys.flatMap((key) => {
    const value: unknown = args[key];
    const values: unknown[] =
      typeof value === "string" ? [value] : Array.isArray(value) ? (value as unknown[]) : [];
    return values
      .filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0)
      .map((entry) => (rowKeys ? entry.trim() : parseDocumentRef(entry.trim()).file))
      .filter((entry) => entry.length > 0);
  });
}

/**
 * Decide what reading `paths` should do: inside the workspace or a granted
 * folder is fine; anything else is an `ask` — the user approves the folder for
 * this call (or always). Without a permission channel the caller refuses.
 */
export function evaluateReadBoundary(input: {
  paths: readonly string[];
  toolName: string;
  workspaceRoot?: string;
  allowedPathPrefixes?: string[];
}): PathBoundaryVerdict {
  const prefixes = (input.allowedPathPrefixes ?? []).filter((p) => p.trim());
  const outside: string[] = [];
  const named = input.workspaceRoot?.trim() ? input.workspaceRoot : undefined;
  const absolutes = input.paths.map((raw) => {
    if (!named) return { absolute: nodePath.resolve(raw), inside: false };
    const resolved = resolveWorkspaceToolPath(raw, named);
    return resolved.kind === "outside"
      ? { absolute: resolved.absolute, inside: false }
      : { absolute: nodePath.resolve(named, resolved.relative), inside: true };
  });
  for (const { absolute, inside } of absolutes) {
    if (!inside && !isUnderAllowedPrefix(absolute, prefixes)) outside.push(absolute);
  }
  const stores = outside.filter(isCredentialReadPath);
  const credentials = stores.length > 0 ? [] : closedCredentialFiles(absolutes, named, prefixes);
  const ordinaryOutside = outside.filter((entry) => !credentials.includes(entry));
  if (credentials.length > 0) {
    return credentialReadVerdict(credentials, ordinaryOutside, input.toolName);
  }
  if (outside.length === 0)
    return { decision: "allow", message: "", subject: input.paths[0] ?? "" };
  const credential = outside.find(isCredentialReadPath);
  if (credential) {
    return denyVerdict(buildCredentialReadRefusal(credential, input.toolName), credential);
  }
  return outsideReadVerdict(outside, input.toolName);
}

/** The ask for reading `outside`, whose folder a yes may open for good. */
export function outsideReadVerdict(
  outside: readonly string[],
  toolName: string
): PathBoundaryVerdict {
  const shown = outside.map((entry) => `\`${entry}\``).join(", ");
  const messagePhrase = phrase("ask.permission.read_outside", {
    tool: toolName,
    paths: shown
  });
  return {
    decision: "ask",
    message: renderBasePhrase(messagePhrase),
    messagePhrase,
    refusal: buildOutsideReadRefusal(toolName, shown),
    declined: buildOutsideReadRefusal(toolName, shown, true),
    subject: outside[0]!,
    readPaths: [...outside],
    ...(outside.length === 1 ? singleReadTarget(outside[0]!) : {})
  };
}

/**
 * Credential files a call names, under whichever root holds them: regular
 * files with a credential file's name or inside a key store folder (templates
 * excluded). A file the user granted on its own (an attached file, a folder
 * inside the project) is theirs to read; a grant that covers a whole root — the
 * workspace, a working folder — is not a decision about this file.
 */
function closedCredentialFiles(
  paths: readonly { absolute: string; inside: boolean }[],
  workspaceRoot: string | undefined,
  prefixes: readonly string[]
): string[] {
  const root = workspaceRoot ? nodePath.resolve(workspaceRoot) : undefined;
  const granted = root ? prefixes.filter((prefix) => !isUnderAllowedPrefix(root, [prefix])) : [];
  const found: string[] = [];
  for (const { absolute, inside } of paths) {
    const closed = [absolute, realPathOf(absolute)].some((candidate) => {
      const name = nodePath.basename(candidate);
      if (isCredentialTemplateName(name)) return false;
      return (
        isCredentialFileName(name) ||
        (candidate === absolute && !inside && isUnderRootCredentialFolder(absolute, prefixes))
      );
    });
    if (!closed) continue;
    if (!isRegularFile(absolute)) continue;
    const ownGrant = inside
      ? isUnderAllowedPrefix(absolute, granted)
      : prefixes.some((prefix) => nodePath.resolve(prefix) === absolute);
    if (!ownGrant) found.push(absolute);
  }
  return found;
}

/** A file inside a key-store folder (`.ssh/…`) of a granted root. */
function isUnderRootCredentialFolder(absolute: string, prefixes: readonly string[]): boolean {
  return prefixes.some((prefix) => {
    const root = nodePath.resolve(prefix);
    if (!isUnderAllowedPrefix(absolute, [root])) return false;
    return isInCredentialDirectory(nodePath.relative(root, absolute));
  });
}

/** Where a link really lands; the path itself when it cannot be resolved (never throws). */
function realPathOf(absolute: string): string {
  try {
    return realpathSync(absolute);
  } catch (error) {
    noteSuppressedError("path-boundary-read.realPathOf", error, "probe");
    return absolute;
  }
}

function isRegularFile(absolute: string): boolean {
  try {
    return statSync(absolute).isFile();
  } catch (error) {
    noteSuppressedError("path-boundary-read.isRegularFile", error, "probe");
    return false;
  }
}

/**
 * A credential file's content would reach the model, so the user answers for
 * this call only (`alwaysAsk`: no stored rule, no remembered folder). Without
 * a permission channel — a sub-agent — the caller returns the refusal.
 */
function credentialReadVerdict(
  credentials: readonly string[],
  outside: readonly string[],
  toolName: string
): PathBoundaryVerdict {
  const shown = credentials.map((entry) => `\`${entry}\``).join(", ");
  const code = "credential_file";
  const refusal: PolicyRefusal = {
    code,
    body:
      `\`${toolName}\` may not read ${shown}: its content would reach the model ` +
      "and this session cannot ask the user. Ask the user for the one value you need, or continue without it."
  };
  if (outside.length > 0) {
    return denyVerdict(
      { code, body: `${refusal.body} Name the credential file in a call of its own.` },
      credentials[0]!
    );
  }
  const messagePhrase = phrase("ask.permission.read_credential", { tool: toolName, paths: shown });
  return {
    decision: "ask",
    alwaysAsk: true,
    message: renderBasePhrase(messagePhrase),
    messagePhrase,
    refusal,
    declined: {
      code,
      body: `\`${toolName}\` may not read ${shown}: the user did not approve it. Ask the user for the one value you need, or continue without it.`
    },
    subject: credentials[0]!,
    path: credentials[0]!
  };
}

/** An existing file is remembered by its folder (the verdict's `path`); anything else by itself. */
function singleReadTarget(absolute: string): Pick<PathBoundaryVerdict, "path" | "rememberPrefix"> {
  try {
    if (statSync(absolute).isFile()) return { path: absolute, rememberPrefix: absolute };
  } catch (error) {
    noteSuppressedError("path-boundary-read.singleReadTarget", error, "probe");
  }
  return { rememberPrefix: absolute };
}

function buildCredentialReadRefusal(absolute: string, toolName: string): PolicyRefusal {
  return {
    code: "credential_store",
    body:
      `\`${toolName}\` may not read \`${absolute}\`: it holds credentials ` +
      "(keys, tokens, dotenv files, browser profiles) and stays closed to the agent outside the project. " +
      "Ask the user for the one value you need, or continue without it."
  };
}
