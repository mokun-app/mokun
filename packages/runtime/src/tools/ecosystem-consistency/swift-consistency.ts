import path from "node:path";
import type { EcosystemConsistencyFinding } from "./types.js";

/** Check Swift sources live under Sources/<Target>/ when Package.swift exists. */
export function analyzeSwiftConsistency(
  relPath: string,
  content: string,
  packageTargets: Set<string>,
  existingPaths: Set<string>
): EcosystemConsistencyFinding[] {
  if (!/\.swift$/i.test(relPath)) return [];
  void content;
  const findings: EcosystemConsistencyFinding[] = [];

  if (packageTargets.size === 0) return findings;

  const normalized = relPath.replace(/\\/g, "/");
  if (normalized.startsWith("Sources/")) {
    const target = normalized.split("/")[1];
    if (target && packageTargets.has(target)) return findings;
    if (target && !packageTargets.has(target)) {
      findings.push({
        severity: "warning",
        file: relPath,
        message: `Swift file is under Sources/${target}/ but Package.swift does not declare target \`${target}\``
      });
    }
    return findings;
  }

  if (normalized.includes("/") && !normalized.startsWith("Tests/")) {
    const underSources = [...existingPaths].some(
      (p) => p.startsWith("Sources/") && path.posix.basename(p) === path.posix.basename(normalized)
    );
    if (underSources) {
      findings.push({
        severity: "warning",
        file: relPath,
        message:
          "Swift source is outside Sources/<Target>/ — SPM layouts expect src/main.swift under Sources/<name>/"
      });
    }
  }

  return findings;
}

export function parseSwiftPackageTargets(packageSwift: string): Set<string> {
  const targets = new Set<string>();
  for (const match of packageSwift.matchAll(/\.target\s*\(\s*name:\s*"([^"]+)"/g)) {
    if (match[1]) targets.add(match[1]);
  }
  for (const match of packageSwift.matchAll(/\.executableTarget\s*\(\s*name:\s*"([^"]+)"/g)) {
    if (match[1]) targets.add(match[1]);
  }
  return targets;
}
