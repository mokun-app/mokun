export function normalizeEvidencePath(value) {
  return value.replace(/\\/g, "/").replace(/^\.\//, "");
}

export function compareEvidenceText(a, b) {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

export function compareEvidenceSite(a, b) {
  return (
    compareEvidenceText(a.file, b.file) || a.line - b.line || (a.column ?? 0) - (b.column ?? 0)
  );
}

export function evidenceLineSite(filePath, content, index) {
  const before = content.slice(0, index);
  const lines = before.split(/\r?\n/);
  return {
    file: normalizeEvidencePath(filePath),
    line: lines.length,
    column: (lines.at(-1)?.length ?? 0) + 1
  };
}

export function stableEvidenceJson(value) {
  return JSON.stringify(sortValue(value));
}

function sortValue(value) {
  if (Array.isArray(value)) return value.map(sortValue);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, sortValue(value[key])])
  );
}
