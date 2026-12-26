import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import {
  captureNpmLifecycleBaseline,
  diffNpmLifecycleScripts,
  loadNpmLifecycleBaseline,
  saveNpmLifecycleBaseline
} from "../npm-lifecycle-baseline.js";
import { readPackageManifest } from "../project-tooling-probe.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

export interface PackageSecurityFinding {
  severity: "error" | "warning";
  rule: string;
  message: string;
  file?: string;
}

export interface PackageSecurityCheckResult {
  success: boolean;
  summary: string;
  findings: PackageSecurityFinding[];
}

const LOCKFILES = [
  "package-lock.json",
  "npm-shrinkwrap.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  "bun.lock",
  "bun.lockb"
] as const;

const LIFECYCLE_SCRIPT_KEYS = ["preinstall", "install", "postinstall", "prepare"] as const;

const SUSPICIOUS_SCRIPT_PATTERNS: Array<{ rule: string; re: RegExp; message: string }> = [
  {
    rule: "suspicious-lifecycle-script",
    re: /setup_bun\.js|bun_environment\.js|sha1hulud|sha1-hulud/i,
    message: "Lifecycle script matches known supply-chain worm indicators (Shai-Hulud family)."
  },
  {
    rule: "lifecycle-curl-pipe",
    re: /\b(?:curl|wget)\s+[^|;\n]+\|\s*(?:sh|bash|zsh|node|bun)\b/i,
    message: "Lifecycle script pipes remote content into a shell — high risk."
  },
  {
    rule: "lifecycle-remote-exec",
    re: /\b(?:curl|wget)\s+https?:\/\//i,
    message: "Lifecycle script downloads remote content during install."
  }
];

const TYPOSQUAT_HINTS = [
  "claud-code",
  "cloude",
  "opencraw",
  "openclaw",
  "reactjs",
  "typescripts"
] as const;

function scanDependencyVersions(
  deps: Record<string, unknown> | undefined,
  section: string,
  findings: PackageSecurityFinding[]
): void {
  if (!deps) return;
  for (const [name, version] of Object.entries(deps)) {
    if (typeof version !== "string") continue;
    const lower = name.toLowerCase();
    if (TYPOSQUAT_HINTS.some((hint) => lower === hint || lower.includes(hint))) {
      findings.push({
        // A name that resembles a known squat is a hint to check, not a defect.
        severity: "warning",
        rule: "typosquat-risk",
        message: `Dependency "${name}" resembles common typosquat names — verify spelling against official docs.`,
        file: "package.json"
      });
    }
  }
}

function scanLifecycleScripts(
  scripts: Record<string, unknown> | undefined,
  fileLabel: string,
  findings: PackageSecurityFinding[]
): void {
  if (!scripts) return;
  for (const key of LIFECYCLE_SCRIPT_KEYS) {
    const value = scripts[key];
    if (typeof value !== "string" || !value.trim()) continue;
    for (const pattern of SUSPICIOUS_SCRIPT_PATTERNS) {
      if (pattern.re.test(value)) {
        findings.push({
          severity: "error",
          rule: pattern.rule,
          message: `${fileLabel} scripts.${key}: ${pattern.message}`,
          file: fileLabel
        });
      }
    }
    findings.push({
      severity: "warning",
      rule: "lifecycle-script-present",
      message: `${fileLabel} defines scripts.${key} — review before running npm install (consider --ignore-scripts if untrusted).`,
      file: fileLabel
    });
  }
}

function scanInstalledDirectDeps(
  workspaceRoot: string,
  pkg: Record<string, unknown>,
  findings: PackageSecurityFinding[],
  maxDeps = 40
): void {
  const nodeModules = path.join(workspaceRoot, "node_modules");
  if (!existsSync(nodeModules)) return;

  const sections = ["dependencies", "devDependencies", "optionalDependencies"] as const;
  const names = new Set<string>();
  for (const section of sections) {
    const deps = pkg[section];
    if (!deps || typeof deps !== "object") continue;
    for (const name of Object.keys(deps)) {
      names.add(name);
    }
  }

  let checked = 0;
  for (const name of names) {
    if (checked >= maxDeps) break;
    const dep = readPackageManifest(path.join(nodeModules, name));
    if (dep.status === "missing") continue;
    checked += 1;
    if (dep.status !== "ok") continue;
    const depScripts = dep.pkg.scripts;
    if (depScripts && typeof depScripts === "object") {
      scanLifecycleScripts(depScripts, `node_modules/${name}/package.json`, findings);
    }
  }
}

function unreadableManifestResult(status: "missing" | "invalid"): string {
  if (status === "missing") {
    return JSON.stringify({
      success: true,
      summary: "No package.json — Node package security check skipped.",
      findings: []
    } satisfies PackageSecurityCheckResult);
  }
  return JSON.stringify({
    success: false,
    summary: "package.json is invalid JSON.",
    findings: [
      {
        severity: "error",
        rule: "invalid-package-json",
        message: "Could not parse package.json."
      }
    ]
  } satisfies PackageSecurityCheckResult);
}

/** Lifecycle scripts that changed since they were last recorded. */
function lifecycleDiffFindings(workspaceRoot: string): PackageSecurityFinding[] {
  const found: PackageSecurityFinding[] = [];
  const currentLifecycle = captureNpmLifecycleBaseline(workspaceRoot);
  const baselineLifecycle = loadNpmLifecycleBaseline(workspaceRoot);
  const lifecycleDiffs = diffNpmLifecycleScripts(baselineLifecycle, currentLifecycle);
  for (const diff of lifecycleDiffs) {
    found.push({
      severity: diff.severity,
      rule: "lifecycle-script-diff",
      message: diff.message,
      file: diff.source
    });
  }
  // A difference is reported once and then recorded as known; the first record
  // is taken once packages are installed.
  const firstRecord = !baselineLifecycle && existsSync(path.join(workspaceRoot, "node_modules"));
  if (firstRecord || lifecycleDiffs.length > 0) {
    saveNpmLifecycleBaseline(workspaceRoot, currentLifecycle);
  }
  return found;
}

function orphanNodeModulesFindings(
  workspaceRoot: string,
  depCount: number
): PackageSecurityFinding[] {
  const found: PackageSecurityFinding[] = [];
  try {
    const nmEntries = readdirSync(path.join(workspaceRoot, "node_modules"));
    if (nmEntries.includes(".bin") && depCount === 0) {
      found.push({
        severity: "warning",
        rule: "orphan-node-modules",
        message:
          "node_modules exists but package.json lists no dependencies — verify install location.",
        file: "package.json"
      });
    }
  } catch (error) {
    // no node_modules
    noteSuppressedError(
      "workspace-package-security-check.workspacePackageSecurityCheck",
      error,
      "probe"
    );
  }
  return found;
}

export function workspacePackageSecurityCheck(workspaceRoot: string): string {
  const findings: PackageSecurityFinding[] = [];
  const read = readPackageManifest(workspaceRoot);

  if (read.status !== "ok") return unreadableManifestResult(read.status);

  const pkg: Record<string, unknown> = read.pkg;
  const depCount =
    Object.keys((pkg.dependencies as Record<string, unknown> | undefined) ?? {}).length +
    Object.keys((pkg.devDependencies as Record<string, unknown> | undefined) ?? {}).length;

  if (depCount > 0 && !LOCKFILES.some((name) => existsSync(path.join(workspaceRoot, name)))) {
    findings.push({
      // Whether a project commits a lockfile is its own convention.
      severity: "warning",
      rule: "missing-lockfile",
      message:
        "Dependencies declared but no lockfile. A committed lockfile makes installs repeatable.",
      file: "package.json"
    });
  }

  scanDependencyVersions(
    pkg.dependencies as Record<string, unknown> | undefined,
    "dependencies",
    findings
  );
  scanDependencyVersions(
    pkg.devDependencies as Record<string, unknown> | undefined,
    "devDependencies",
    findings
  );
  scanLifecycleScripts(
    pkg.scripts as Record<string, unknown> | undefined,
    "package.json",
    findings
  );
  scanInstalledDirectDeps(workspaceRoot, pkg, findings);

  findings.push(...lifecycleDiffFindings(workspaceRoot));

  findings.push(...orphanNodeModulesFindings(workspaceRoot, depCount));

  const errors = findings.filter((f) => f.severity === "error");
  const warnings = findings.filter((f) => f.severity === "warning");
  const success = errors.length === 0;

  return JSON.stringify({
    success,
    summary: success
      ? warnings.length > 0
        ? `Package security check passed with ${warnings.length} warning(s).`
        : "Package security check passed."
      : `Package security check failed: ${errors.length} error(s), ${warnings.length} warning(s).`,
    findings
  } satisfies PackageSecurityCheckResult);
}
