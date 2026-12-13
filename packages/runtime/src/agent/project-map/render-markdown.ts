import type { ProjectMap, ProjectMapEntry } from "./types.js";

function statusIcon(status: ProjectMapEntry["status"]): string {
  switch (status) {
    case "exists":
      return "✓";
    case "forbidden":
      return "✗";
  }
}

function sortEntries(entries: ProjectMapEntry[]): ProjectMapEntry[] {
  return [...entries].sort((a, b) => a.path.localeCompare(b.path));
}

export function renderProjectMapMarkdown(map: ProjectMap): string {
  const lines: string[] = [
    "# Project map",
    "",
    "Machine source of truth: `.mokun/project-map.json`. Recorded from disk; forbidden paths come from `workplan` scope=project_map.",
    ""
  ];

  if (map.stack) {
    lines.push(`**Stack:** ${map.stack}`, "");
  }

  if (map.packages && map.packages.length > 0) {
    lines.push("## Monorepo packages", "");
    for (const pkg of map.packages) {
      lines.push(`- \`${pkg.root}\` — ${pkg.name}${pkg.stack ? ` (${pkg.stack})` : ""}`);
    }
    lines.push("");
  }

  const canonical = map.conventions.canonicalPaths;
  if (canonical && Object.keys(canonical).length > 0) {
    lines.push("## Canonical paths", "");
    for (const [role, p] of Object.entries(canonical).sort(([a], [b]) => a.localeCompare(b))) {
      lines.push(`- \`${role}\` → \`${p}\``);
    }
    lines.push("");
  }

  const forbidden = map.conventions.forbiddenPaths ?? [];
  if (forbidden.length > 0) {
    lines.push("## Forbidden", "");
    for (const p of forbidden.sort()) {
      lines.push(`- ✗ \`${p}\``);
    }
    lines.push("");
  }

  lines.push("## Files", "");
  for (const entry of sortEntries(map.entries)) {
    const role = entry.role ? ` (${entry.role})` : "";
    const pkg = entry.package ? ` [${entry.package}]` : "";
    const note = entry.note ? ` — ${entry.note}` : "";
    lines.push(`- ${statusIcon(entry.status)} \`${entry.path}\`${role}${pkg}${note}`);
  }

  if (map.entries.length === 0) {
    lines.push("_No entries yet — map will grow as files are created._");
  }

  lines.push("", "---", `_Updated: ${map.updatedAt}_`, "_Status: ✓ exists · ✗ forbidden_");

  return lines.join("\n");
}
