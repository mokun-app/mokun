/**
 * A name that becomes one folder or file name under the docs root (a tech, a
 * page slug): no separators, no `..`, no leading dot, so it can never leave
 * the folder it is joined to.
 */
export function isSafeDocSegment(name: string): boolean {
  return /^[a-z0-9][a-z0-9._-]*$/i.test(name);
}

export function normalizeVersion(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/^[^0-9]*/, "")
    .replace(/[^0-9.].*$/, "");
  const parts = cleaned.split(".").filter(Boolean);
  const major = parts[0] ?? "0";
  const minor = parts[1] ?? "0";
  const patch = parts[2] ?? "0";
  return `${major}.${minor}.${patch}`;
}

export function compareVersions(a: string, b: string): number {
  const aParts = normalizeVersion(a).split(".").map(Number);
  const bParts = normalizeVersion(b).split(".").map(Number);

  for (let i = 0; i < 3; i += 1) {
    const diff = (aParts[i] ?? 0) - (bParts[i] ?? 0);
    if (diff !== 0) {
      return diff;
    }
  }

  return 0;
}

export function nearestCompatibleVersion(target: string, available: string[]): string | undefined {
  const normalizedTarget = normalizeVersion(target);
  const targetMajor = Number(normalizedTarget.split(".")[0] ?? 0);

  const sameMajor = available.filter(
    (candidate) => Number(normalizeVersion(candidate).split(".")[0] ?? 0) === targetMajor
  );

  if (sameMajor.length === 0) {
    return undefined;
  }

  return [...sameMajor].sort((left, right) => compareVersions(right, left))[0];
}
