import { trimTrailing } from "./char-trim.js";

/**
 * Abbreviate a filesystem path under the user home directory with `~`
 * (Swift `InspectorArtifact.friendlyPath` / project path display).
 */

export function abbreviateHomePath(path: string, homeDir: string | null | undefined): string {
  const trimmed = path.trim();
  if (!trimmed || !homeDir) return trimmed;
  const home = trimTrailing(homeDir, "/");
  if (home.length === 0) return trimmed;
  if (trimmed === home) return "~";
  if (trimmed.startsWith(`${home}/`) || trimmed.startsWith(`${home}\\`)) {
    return `~${trimmed.slice(home.length)}`;
  }
  // Windows: case-insensitive drive/home match.
  const lowerPath = trimmed.toLowerCase();
  const lowerHome = home.toLowerCase();
  if (lowerPath === lowerHome) return "~";
  if (lowerPath.startsWith(`${lowerHome}\\`) || lowerPath.startsWith(`${lowerHome}/`)) {
    return `~${trimmed.slice(home.length)}`;
  }
  return trimmed;
}
