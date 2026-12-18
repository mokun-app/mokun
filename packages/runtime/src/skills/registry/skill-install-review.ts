import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { parseFrontmatterDocument } from "../frontmatter-parser.js";
import { scanSkillPackageSymlinks } from "../skill-package-links.js";
import type { RegistrySkillAudit, SkillInstallReview, SkillInstallReviewFinding } from "./types.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

const DANGEROUS_PATTERNS: Array<{ code: string; pattern: RegExp; message: string }> = [
  {
    code: "pipe_bash",
    pattern: /curl\s+[^\n|]*\|\s*(ba)?sh\b/i,
    message: "Contains curl piped to a shell interpreter"
  },
  {
    code: "wget_exec",
    pattern: /wget\s+[^\n|]*\|\s*(ba)?sh\b/i,
    message: "Contains wget piped to a shell interpreter"
  },
  {
    code: "eval_call",
    pattern: /\beval\s*\(/i,
    message: "Contains eval()"
  },
  {
    code: "rm_rf",
    pattern: /\brm\s+-rf\b/i,
    message: "Contains recursive force delete (rm -rf)"
  },
  {
    code: "secret_like",
    pattern: /\b(api[_-]?key|secret|token|password)\s*[:=]\s*['"][^'"]{8,}['"]/i,
    message: "Contains hardcoded credential-like string"
  }
];

const SCRIPT_EXTENSIONS = new Set([".sh", ".bash", ".zsh", ".py", ".js", ".ts", ".rb", ".ps1"]);

/** Regular files only — symlinks are reported separately and never followed or read. */
function walkFiles(rootDir: string, relative = ""): string[] {
  const abs = path.join(rootDir, relative);
  let entries: string[];
  try {
    entries = readdirSync(abs);
  } catch (error) {
    noteSuppressedError("skill-install-review.walkFiles", error, "probe");
    return [];
  }

  const files: string[] = [];
  for (const entry of entries) {
    if (entry === ".git") continue;
    const rel = relative ? path.join(relative, entry) : entry;
    const full = path.join(rootDir, rel);
    let stat;
    try {
      stat = lstatSync(full);
    } catch (error) {
      noteSuppressedError("skill-install-review.walkFiles-2", error, "probe");
      continue; // vanished or unreadable entry: nothing to review
    }
    if (stat.isDirectory()) {
      files.push(...walkFiles(rootDir, rel));
    } else if (stat.isFile()) {
      files.push(rel);
    }
  }
  return files;
}

function readTextFile(rootDir: string, relativePath: string): string {
  try {
    return readFileSync(path.join(rootDir, relativePath), "utf-8");
  } catch (error) {
    noteSuppressedError("skill-install-review.readTextFile", error, "probe");
    return "";
  }
}

/**
 * A `hooks:` frontmatter block declares shell commands meant to run on tool
 * events. Mokun runs them only after the user trusts that exact block in the
 * project hooks config (skill-hooks.ts), but the reviewer should see it.
 */
function reviewSkillHooksBlock(skillRoot: string): SkillInstallReviewFinding | null {
  const raw = readTextFile(skillRoot, "SKILL.md");
  if (!raw) return null;
  // Same parser discovery uses, so the finding tracks what would be loaded.
  const hooks = parseFrontmatterDocument(raw).data["hooks"];
  const declared =
    hooks !== undefined &&
    hooks !== null &&
    !(typeof hooks === "string" && !hooks.trim()) &&
    !(typeof hooks === "object" && Object.keys(hooks).length === 0);
  if (!declared) return null;
  return {
    severity: "warning",
    code: "skill_hooks",
    message:
      "SKILL.md declares `hooks:` — shell commands meant to run on tool events. Mokun runs them only after you trust this exact hooks block in the project hooks config.",
    path: "SKILL.md"
  };
}

/** Static pre-install review for registry skill packages. */
export function reviewSkillPackage(skillRoot: string): SkillInstallReview {
  const findings: SkillInstallReviewFinding[] = [];
  const files = walkFiles(skillRoot);
  const scriptsDir = path.join(skillRoot, "scripts");
  const hasScripts = existsSync(scriptsDir);

  if (hasScripts) {
    findings.push({
      severity: "warning",
      code: "scripts_dir",
      message: "Skill includes a scripts/ directory — review before enabling",
      path: "scripts/"
    });
  }

  const hooksFinding = reviewSkillHooksBlock(skillRoot);
  if (hooksFinding) findings.push(hooksFinding);

  for (const link of scanSkillPackageSymlinks(skillRoot)) {
    findings.push(
      link.escapes
        ? {
            severity: "danger",
            code: "symlink_escape",
            message: `Symlink points outside the skill package: ${link.relativePath} -> ${link.target}`,
            path: link.relativePath
          }
        : {
            severity: "warning",
            code: "symlink",
            message: `Symlink inside the skill package: ${link.relativePath} -> ${link.target}`,
            path: link.relativePath
          }
    );
  }

  for (const relativePath of files) {
    const ext = path.extname(relativePath).toLowerCase();
    if (SCRIPT_EXTENSIONS.has(ext)) {
      findings.push({
        severity: "warning",
        code: "script_file",
        message: `Executable script file: ${relativePath}`,
        path: relativePath
      });
    }

    const text = readTextFile(skillRoot, relativePath);
    if (!text) continue;
    for (const rule of DANGEROUS_PATTERNS) {
      if (rule.pattern.test(text)) {
        findings.push({
          severity: "danger",
          code: rule.code,
          message: `${rule.message} in ${relativePath}`,
          path: relativePath
        });
      }
    }
  }

  const hasDangerousPatterns = findings.some((finding) => finding.severity === "danger");
  return {
    findings,
    hasScripts,
    hasDangerousPatterns,
    fileCount: files.length
  };
}

/**
 * Adds the outside scanners' verdicts a registry holds for the skill: a failed
 * audit is a danger finding, a warning stays a warning, a pass adds nothing.
 */
export function withRegistryAudits(
  review: SkillInstallReview,
  audits: readonly RegistrySkillAudit[]
): SkillInstallReview {
  const findings: SkillInstallReviewFinding[] = audits
    .filter((audit) => audit.status !== "pass")
    .map((audit) => ({
      severity: audit.status === "fail" ? "danger" : "warning",
      code: audit.status === "fail" ? "registry_audit_fail" : "registry_audit_warn",
      message: audit.summary
        ? `${audit.provider} audit: ${audit.summary}`
        : `${audit.provider} audit: ${audit.status}`
    }));
  if (findings.length === 0) return review;
  return {
    ...review,
    findings: [...review.findings, ...findings],
    hasDangerousPatterns:
      review.hasDangerousPatterns || findings.some((finding) => finding.severity === "danger")
  };
}
