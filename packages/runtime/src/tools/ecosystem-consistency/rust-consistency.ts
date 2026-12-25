import path from "node:path";
import type { EcosystemConsistencyFinding } from "./types.js";
import { ecosystemPathExists } from "./path-index.js";
import { stripComments } from "../../utils/source-lexer.js";

function stripRustCommentsAndStrings(content: string): string {
  let out = stripComments(content, "lib.rs");
  out = out.replace(/"(?:\\.|[^"\\])*"/g, '""');
  out = out.replace(/b"(?:\\.|[^"\\])*"/g, '""');
  out = out.replace(/r#*"[\s\S]*?"#*/g, '""');
  return out;
}

function modFileCandidates(dir: string, name: string): string[] {
  return [path.posix.join(dir, `${name}.rs`), path.posix.join(dir, name, "mod.rs")];
}

/** Check `mod foo;` declarations resolve to on-disk module files. */
export function analyzeRustConsistency(
  relPath: string,
  content: string,
  existingPaths: Set<string>,
  workspaceRoot?: string
): EcosystemConsistencyFinding[] {
  if (!/\.rs$/i.test(relPath)) return [];
  const findings: EcosystemConsistencyFinding[] = [];
  const stripped = stripRustCommentsAndStrings(content);
  const dir = path.posix.dirname(relPath);

  for (const match of stripped.matchAll(/\bmod\s+([a-zA-Z_][a-zA-Z0-9_]*)\s*;/g)) {
    const name = match[1];
    if (!name) continue;
    const candidates = modFileCandidates(dir, name);
    if (
      !candidates.some((candidate) => ecosystemPathExists(candidate, existingPaths, workspaceRoot))
    ) {
      findings.push({
        severity: "error",
        file: relPath,
        message: `Module file not found for \`mod ${name};\` (expected ${candidates.join(" or ")})`
      });
    }
  }

  return findings;
}
