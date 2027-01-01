/**
 * Drift between the contracts of the current scan and the previous one: names,
 * shapes and signatures that moved apart.
 */

import { normalizeRelPath } from "../../workspace/workspace-scan-utils.js";
import { COMMON_SYMBOLS } from "./scanner.js";
import type {
  ContractDriftFinding,
  ContractShape,
  ContractSignature,
  ContractSymbol,
  ProjectContracts
} from "./types.js";

function bigramDice(a: string, b: string): number {
  const left = a.toLowerCase().replace(/[^a-z0-9]/g, "");
  const right = b.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (left === right) return 1;
  if (left.length < 6 || right.length < 6) return 0;
  const counts = new Map<string, number>();
  for (let i = 0; i < left.length - 1; i++)
    counts.set(left.slice(i, i + 2), (counts.get(left.slice(i, i + 2)) ?? 0) + 1);
  let overlap = 0;
  for (let i = 0; i < right.length - 1; i++) {
    const gram = right.slice(i, i + 2);
    const count = counts.get(gram) ?? 0;
    if (count > 0) {
      overlap++;
      counts.set(gram, count - 1);
    }
  }
  return (2 * overlap) / (left.length + right.length - 2);
}

function shouldCompareSymbol(symbol: ContractSymbol): boolean {
  if (symbol.name.length < 7 || COMMON_SYMBOLS.has(symbol.name)) return false;
  if (/^[A-Z0-9_]+$/.test(symbol.name)) return false;
  return (
    symbol.exported ||
    /^[A-Z]/.test(symbol.name) ||
    /(?:State|Status|Store|Config|Props|Options|Manager|Service|Controller|Client|Model|View)$/i.test(
      symbol.name
    )
  );
}

function namingDriftFindings(
  symbols: ContractSymbol[],
  previousNames: ReadonlyMap<string, ContractSymbol>,
  changed: ReadonlySet<string>
): ContractDriftFinding[] {
  const findings: ContractDriftFinding[] = [];
  for (let i = 0; i < symbols.length; i++) {
    const a = symbols[i]!;
    for (const b of symbols.slice(i + 1)) {
      if (a.name === b.name || a.path === b.path) continue;
      if (changed.size > 0 && !changed.has(a.path) && !changed.has(b.path)) continue;
      const aWasKnown = previousNames.has(`${a.path}\0${a.name}`);
      const bWasKnown = previousNames.has(`${b.path}\0${b.name}`);
      if (changed.size > 0 && aWasKnown === bWasKnown) continue;
      const similarity = bigramDice(a.name, b.name);
      if (similarity < 0.8) continue;
      const canonical = aWasKnown || !bWasKnown ? a : b;
      const candidate = canonical === a ? b : a;
      // Naming drift is advisory below 0.95: `options` vs `do_OPTIONS` and
      // `selectOptions` vs `setSelectOptions` are unrelated names that share
      // a stem — treating the warning band as a Done wall burned two rename
      // rounds on false positives. Only the near-identical
      // band stays an error.
      findings.push({
        severity: similarity >= 0.95 ? "error" : "warning",
        message: `Possible naming drift: \`${candidate.name}\` is very similar to canonical \`${canonical.name}\`. Reuse/rename the existing contract unless this is intentional.`,
        canonical: canonical.name,
        candidate: candidate.name,
        canonicalPath: canonical.path,
        candidatePath: candidate.path,
        similarity: Number(similarity.toFixed(3))
      });
    }
  }
  return findings;
}

/**
 * The contracts that stand for one thing each, by file and name: several methods of one name in a
 * file (`__init__` of each class) cannot be matched between two scans.
 */
function byUniqueName<T extends { path: string; name: string }>(
  items: readonly T[]
): Map<string, T> {
  const found = new Map<string, T>();
  const repeated = new Set<string>();
  for (const item of items) {
    const key = `${item.path}\0${item.name}`;
    if (found.has(key)) repeated.add(key);
    found.set(key, item);
  }
  for (const key of repeated) found.delete(key);
  return found;
}

function shapeDriftFindings(
  current: ProjectContracts,
  previousShapes: ReadonlyMap<string, ContractShape>,
  changed: ReadonlySet<string>
): ContractDriftFinding[] {
  const findings: ContractDriftFinding[] = [];
  for (const shape of byUniqueName(current.shapes).values()) {
    if (changed.size > 0 && !changed.has(shape.path)) continue;
    const previousShape = previousShapes.get(`${shape.path}\0${shape.name}`);
    if (!previousShape) continue;
    const removed = previousShape.properties.filter((prop) => !shape.properties.includes(prop));
    const added = shape.properties.filter((prop) => !previousShape.properties.includes(prop));
    if (removed.length > 0 && added.length > 0) {
      findings.push({
        severity: "warning",
        message: `Possible shape drift in \`${shape.name}\`: previous props ${removed.map((p) => `\`${p}\``).join(", ")} changed to ${added.map((p) => `\`${p}\``).join(", ")}. Preserve existing prop names or update every caller.`,
        canonical: `${shape.name}.${removed[0]}`,
        candidate: `${shape.name}.${added[0]}`,
        canonicalPath: shape.path,
        candidatePath: shape.path,
        similarity: 0.85
      });
    }
  }
  return findings;
}

function signatureDriftFindings(
  current: ProjectContracts,
  previousSignatures: ReadonlyMap<string, ContractSignature>,
  changed: ReadonlySet<string>
): ContractDriftFinding[] {
  const findings: ContractDriftFinding[] = [];
  for (const signature of byUniqueName(current.signatures).values()) {
    if (changed.size > 0 && !changed.has(signature.path)) continue;
    const previousSignature = previousSignatures.get(`${signature.path}\0${signature.name}`);
    if (!previousSignature) continue;
    const removed = previousSignature.parameters.filter(
      (param) => !signature.parameters.includes(param)
    );
    const added = signature.parameters.filter(
      (param) => !previousSignature.parameters.includes(param)
    );
    if (removed.length > 0 && added.length > 0) {
      findings.push({
        severity: "warning",
        message: `Possible signature drift in \`${signature.name}\`: previous parameters ${removed.map((p) => `\`${p}\``).join(", ")} changed to ${added.map((p) => `\`${p}\``).join(", ")}. Keep API parameter names stable or update every caller.`,
        canonical: `${signature.name}(${removed[0]})`,
        candidate: `${signature.name}(${added[0]})`,
        canonicalPath: signature.path,
        candidatePath: signature.path,
        similarity: 0.84
      });
    }
  }
  return findings;
}

function overlappingShapeFindings(
  current: ProjectContracts,
  previous: ProjectContracts | null | undefined,
  changed: ReadonlySet<string>
): ContractDriftFinding[] {
  const findings: ContractDriftFinding[] = [];
  const keyOf = (shape: ContractShape) => `${shape.path}\0${shape.name}`;
  const known = new Set((previous?.shapes ?? []).map(keyOf));
  const standing = new Set(current.shapes.map(keyOf));
  for (const candidate of current.shapes) {
    if (changed.size > 0 && !changed.has(candidate.path)) continue;
    // Two similar shapes that both stood before the change are the project's own naming.
    if (known.has(keyOf(candidate))) continue;
    for (const canonical of previous?.shapes ?? []) {
      // A shape that is gone was renamed, not doubled.
      if (!standing.has(keyOf(canonical))) continue;
      const nameSimilarity = bigramDice(canonical.name, candidate.name);
      if (nameSimilarity < 0.78) continue;
      const canonicalProps = new Set(canonical.properties);
      const overlap = candidate.properties.filter((prop) => canonicalProps.has(prop)).length;
      if (overlap < 2) continue;
      findings.push({
        severity: "error",
        message: `Possible props/API shape drift: \`${candidate.name}\` overlaps canonical \`${canonical.name}\`. Reuse the existing shape or keep prop names identical across callers.`,
        canonical: canonical.name,
        candidate: candidate.name,
        canonicalPath: canonical.path,
        candidatePath: candidate.path,
        similarity: Number(nameSimilarity.toFixed(3))
      });
    }
  }
  return findings;
}

export function detectContractDrift(
  current: ProjectContracts,
  previous?: ProjectContracts | null,
  changedPaths: string[] = []
): ContractDriftFinding[] {
  const changed = new Set(changedPaths.map((p) => normalizeRelPath(p)));
  const previousNames = new Map((previous?.symbols ?? []).map((s) => [`${s.path}\0${s.name}`, s]));
  const previousShapes = byUniqueName(previous?.shapes ?? []);
  const previousSignatures = byUniqueName(previous?.signatures ?? []);
  const symbols = current.symbols.filter(shouldCompareSymbol);
  const findings = [
    ...namingDriftFindings(symbols, previousNames, changed),
    ...shapeDriftFindings(current, previousShapes, changed),
    ...signatureDriftFindings(current, previousSignatures, changed),
    ...overlappingShapeFindings(current, previous, changed)
  ];

  return findings
    .sort((a, b) => b.similarity - a.similarity || a.candidate.localeCompare(b.candidate))
    .slice(0, 12);
}
