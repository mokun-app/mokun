import path from "node:path";
import { extractMentionedPaths } from "../workplan/slice-orchestrator.js";
import { gitChangedFiles } from "../../workspace/workspace-scan-utils.js";
import { getStackProfile } from "../project-map/stack-profiles.js";
import { detectWorkspaceStack } from "../project-map/stack-detection.js";
import type { GraphPersonalization } from "./types.js";

const IMPORTANT_ROOT_FILES = [
  "package.json",
  "pyproject.toml",
  "Cargo.toml",
  "go.mod",
  "README.md",
  "prisma/schema.prisma",
  "middleware.ts",
  "src/middleware.ts"
];

function basenameIdent(relPath: string): string {
  const base = path.posix.basename(relPath.replace(/\\/g, "/"));
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(0, dot) : base;
}

function pathIdents(relPath: string): Set<string> {
  const normalized = relPath.replace(/\\/g, "/");
  const parts = normalized.split("/").filter(Boolean);
  const out = new Set<string>(parts);
  out.add(path.posix.basename(normalized));
  out.add(basenameIdent(normalized));
  return out;
}

export async function buildPersonalization(input: {
  workspaceRoot: string;
  allPaths: string[];
  userMessage: string;
  chatPaths?: readonly string[];
  modifiedPaths?: string[];
  stackId?: string;
}): Promise<GraphPersonalization> {
  const paths = new Set(input.allPaths.map((p) => p.replace(/\\/g, "/")));
  const mentionedPaths = extractMentionedPaths(input.userMessage).filter((p) => paths.has(p));
  const gitPaths = await gitChangedFiles(input.workspaceRoot);
  const chat = (input.chatPaths ?? [])
    .map((p) => p.replace(/\\/g, "/"))
    .filter((p) => paths.has(p));
  const modified = (input.modifiedPaths ?? [])
    .map((p) => p.replace(/\\/g, "/"))
    .filter((p) => paths.has(p));

  const stackId = input.stackId ?? (await detectWorkspaceStack(input.workspaceRoot));
  const canonical = Object.values(getStackProfile(stackId).canonicalPaths);

  const mentionedIdents = new Set<string>();
  for (const token of input.userMessage.match(/[A-Za-z_][\w$]{2,}/g) ?? []) {
    mentionedIdents.add(token);
  }

  const base = paths.size > 0 ? 100 / paths.size : 1;
  const pers: GraphPersonalization = {};

  const boost = (relPath: string, multiplier: number): void => {
    if (!paths.has(relPath)) return;
    pers[relPath] = (pers[relPath] ?? 0) + base * multiplier;
  };

  for (const relPath of paths) {
    if (IMPORTANT_ROOT_FILES.includes(relPath)) boost(relPath, 2);
  }
  for (const relPath of canonical) boost(relPath, 3);
  for (const relPath of mentionedPaths) boost(relPath, 8);
  for (const relPath of gitPaths) boost(relPath, 4);
  for (const relPath of modified) boost(relPath, 6);
  for (const relPath of chat) boost(relPath, 12);

  for (const relPath of paths) {
    const idents = pathIdents(relPath);
    if ([...idents].some((ident) => mentionedIdents.has(ident))) {
      boost(relPath, 6);
    }
  }

  return pers;
}

export function mentionedIdentsFromMessage(userMessage: string): Set<string> {
  const out = new Set<string>();
  for (const token of userMessage.match(/[A-Za-z_][\w$]{2,}/g) ?? []) {
    out.add(token);
  }
  return out;
}
