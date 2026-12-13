import path from "node:path";
import {
  compareEvidenceSite,
  compareEvidenceText,
  evidenceLineSite,
  normalizeEvidencePath
} from "./code-quality-evidence-utils.mjs";

const PRIVATE_TRACKER_PREFIX = "docs/tracker/";
const OPEN_RANGE_RE = /^(?:\^|~|\*|>|<|=|latest\b)/i;

export function scanCodeQualityMarkdownLinks(
  files,
  repositoryPaths = files.map((file) => file.path)
) {
  const trackedPaths = new Set(repositoryPaths.map(normalizeEvidencePath));
  const brokenRelativeLinks = [];
  const privateTrackerReferences = [];
  const markdownFiles = files.filter((file) => /\.md$/i.test(file.path));
  for (const file of markdownFiles) {
    for (const match of file.content.matchAll(/!?\[[^\]]*\]\(([^)\s]+)(?:\s+["'][^)]*)?\)/g)) {
      let target = match[1].replace(/^<|>$/g, "");
      if (!target || target.startsWith("#") || /^(?:[a-z]+:|\/\/)/i.test(target)) continue;
      target = target.split("#", 1)[0].split("?", 1)[0];
      try {
        target = decodeURIComponent(target);
      } catch {
        // Preserve malformed literal as an evidence candidate.
      }
      const resolved = normalizeEvidencePath(
        path.posix.join(path.posix.dirname(file.path), target)
      );
      const entry = {
        ...evidenceLineSite(file.path, file.content, match.index ?? 0),
        target: resolved
      };
      if (resolved.startsWith(PRIVATE_TRACKER_PREFIX)) {
        privateTrackerReferences.push(entry);
        continue;
      }
      if (!trackedTargetExists(resolved, trackedPaths)) brokenRelativeLinks.push(entry);
    }
  }
  return {
    checkedMarkdownFiles: markdownFiles.length,
    brokenRelativeLinks: brokenRelativeLinks.sort(compareEvidenceSite),
    privateTrackerReferences: privateTrackerReferences.sort(compareEvidenceSite)
  };
}

export function scanCodeQualityDependencyRanges(files) {
  const openDirectRanges = [];
  for (const file of files.filter((entry) => /(?:^|\/)package\.json$/.test(entry.path))) {
    let manifest;
    try {
      manifest = JSON.parse(file.content);
    } catch {
      continue;
    }
    for (const group of [
      "dependencies",
      "devDependencies",
      "optionalDependencies",
      "peerDependencies"
    ]) {
      for (const [name, version] of Object.entries(manifest[group] ?? {})) {
        if (typeof version === "string" && OPEN_RANGE_RE.test(version)) {
          openDirectRanges.push({ file: file.path, group, name, version });
        }
      }
    }
  }
  return {
    openDirectRanges: openDirectRanges.sort(
      (a, b) => compareEvidenceText(a.file, b.file) || compareEvidenceText(a.name, b.name)
    )
  };
}

function trackedTargetExists(target, trackedPaths) {
  if (
    trackedPaths.has(target) ||
    trackedPaths.has(`${target}.md`) ||
    trackedPaths.has(`${target}/README.md`)
  )
    return true;
  const prefix = `${target.replace(/\/$/, "")}/`;
  return [...trackedPaths].some((candidate) => candidate.startsWith(prefix));
}
