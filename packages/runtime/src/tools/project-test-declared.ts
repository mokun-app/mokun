/**
 * The test commands a project's instruction file lists: which ones the harness
 * may run, and whether this machine can run them.
 */

import { existsSync } from "node:fs";
import path from "node:path";
import { detectPackageManager } from "./project-tooling-probe.js";
import { binaryOnPath, isExecutable, resolveNodeBin } from "./project-test-binaries.js";
import {
  hasPythonTestMarker,
  isPythonInterpreter,
  resolvePytestBinary
} from "./project-test-python.js";
import type { ResolvedProjectTest } from "./project-test-resolve.js";

const ALLOWLIST_PREFIXES = [
  "npm run test",
  "pnpm run test",
  "npm test",
  "pnpm test",
  "yarn test",
  "bun test",
  "cargo test",
  "go test",
  "tsc --noemit",
  "vitest",
  "pytest"
] as const;

/** Watch / UI modes never finish — a check must run once and exit. */
const WATCH_MODE = /(?:^|\s)(?:--watch(?:All)?|-w|watch|--ui)(?=\s|=|$)/;

/** The command watches files instead of ending. */
export function watchesFiles(command: string): boolean {
  return WATCH_MODE.test(command);
}

/** The words of a plain command without its watch mode: the same run, once. */
export function oneShotWords(command: string): string[] {
  return command.split(/\s+/).filter((word) => word && !watchesFiles(word));
}

function isRejectedDeclaredCommand(command: string): boolean {
  const c = command.trim();
  if (/\b(curl|wget|sudo)\b/i.test(c)) return true;
  if (/(^|\s)rm(\s|$)/i.test(c)) return true;
  if (/\|[ \t]*(ba)?sh\b/i.test(c)) return true;
  return watchesFiles(c);
}

function normalizeDeclaredCommand(raw: string): string {
  let command = raw.trim().replace(/^\$\s+/, "");
  if (/^npx\s+(vitest|tsc)\b/i.test(command)) {
    command = command.replace(/^npx\s+/i, "");
  }
  return command;
}

function matchAllowlistPrefix(command: string): string | undefined {
  const lower = command.toLowerCase();
  for (const prefix of ALLOWLIST_PREFIXES) {
    if (lower === prefix || lower.startsWith(`${prefix} `) || lower.startsWith(`${prefix}\t`)) {
      return prefix;
    }
  }
  return undefined;
}

function hasNodeTestWorkspace(workspaceRoot: string): boolean {
  return (
    existsSync(path.join(workspaceRoot, "package.json")) &&
    existsSync(path.join(workspaceRoot, "node_modules"))
  );
}

async function canRunPackageManager(
  workspaceRoot: string,
  pm: "npm" | "pnpm" | "yarn" | "bun"
): Promise<boolean> {
  if (!hasNodeTestWorkspace(workspaceRoot)) return false;
  if (pm === "npm") return true;
  if (pm === "pnpm") {
    return detectPackageManager(workspaceRoot) === "pnpm" || Boolean(await binaryOnPath("pnpm"));
  }
  if (pm === "yarn") {
    return detectPackageManager(workspaceRoot) === "yarn" || Boolean(await binaryOnPath("yarn"));
  }
  return (
    existsSync(path.join(workspaceRoot, "bun.lock")) ||
    existsSync(path.join(workspaceRoot, "bun.lockb")) ||
    Boolean(await binaryOnPath("bun"))
  );
}

export async function tryAllowlistedTestCommand(
  workspaceRoot: string,
  raw: string
): Promise<ResolvedProjectTest | null> {
  if (isRejectedDeclaredCommand(raw)) return null;
  const command = normalizeDeclaredCommand(raw);
  const prefix = matchAllowlistPrefix(command);
  if (!prefix) return null;
  const tokens = command.split(/\s+/).filter(Boolean);
  const args = tokens.slice(1);

  if (prefix === "pnpm test" || prefix === "pnpm run test") {
    if (!(await canRunPackageManager(workspaceRoot, "pnpm"))) return null;
    return { command: "pnpm", args, label: "agents-md-pnpm-test" };
  }
  if (prefix === "npm test" || prefix === "npm run test") {
    if (!(await canRunPackageManager(workspaceRoot, "npm"))) return null;
    return { command: "npm", args, label: "agents-md-npm-test" };
  }
  if (prefix === "yarn test") {
    if (!(await canRunPackageManager(workspaceRoot, "yarn"))) return null;
    return { command: "yarn", args, label: "agents-md-yarn-test" };
  }
  if (prefix === "bun test") {
    if (!(await canRunPackageManager(workspaceRoot, "bun"))) return null;
    return { command: "bun", args, label: "agents-md-bun-test" };
  }
  if (prefix === "vitest") {
    const bin = resolveNodeBin(workspaceRoot, "vitest");
    if (!bin) return null;
    return { command: bin, args, label: "agents-md-vitest" };
  }
  if (prefix === "pytest") {
    if (!hasPythonTestMarker(workspaceRoot)) return null;
    const bin = await resolvePytestBinary(workspaceRoot);
    if (!bin) return null;
    if (isPythonInterpreter(bin)) {
      return { command: bin, args: ["-m", "pytest", ...args], label: "agents-md-pytest" };
    }
    return { command: bin, args, label: "agents-md-pytest" };
  }
  if (prefix === "cargo test") {
    if (!existsSync(path.join(workspaceRoot, "Cargo.toml"))) return null;
    const cargo = (await isExecutable(path.join(workspaceRoot, ".cargo", "bin", "cargo")))
      ? path.join(workspaceRoot, ".cargo", "bin", "cargo")
      : await binaryOnPath("cargo");
    if (!cargo) return null;
    return { command: cargo, args, label: "agents-md-cargo-test" };
  }
  if (prefix === "go test") {
    if (!existsSync(path.join(workspaceRoot, "go.mod"))) return null;
    const go = await binaryOnPath("go");
    if (!go) return null;
    return { command: go, args, label: "agents-md-go-test" };
  }
  if (prefix === "tsc --noemit") {
    const tsconfig =
      existsSync(path.join(workspaceRoot, "tsconfig.json")) ||
      existsSync(path.join(workspaceRoot, "jsconfig.json"));
    const bin = resolveNodeBin(workspaceRoot, "tsc") ?? (await binaryOnPath("tsc"));
    if (!tsconfig || !bin) return null;
    return { command: bin, args, label: "agents-md-tsc" };
  }
  return null;
}
