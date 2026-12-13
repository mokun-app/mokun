import { existsSync } from "node:fs";
import path from "node:path";

/**
 * Resolve the root of the bundled native-tools directory: `$MOKUN_RESOURCES/tools`.
 *
 * Both shells hand the runtime its resources root as MOKUN_RESOURCES — the
 * Mokun.app Resources folder on macOS, the Tauri install's resource dir on
 * Linux/Windows (`/usr/lib/<product>/`, the AppImage's copy of it, the NSIS
 * install folder), where `tauri.release.conf.json` maps the staged `tools/`.
 *
 * Layout (relative to MOKUN_RESOURCES):
 *   tools/bin/{rg,ast-grep,mokun-platform,whisper-cli}            (macOS)
 *   tools/lib/*.dylib                                               (macOS)
 *   tools/bin/{whisper-cli,rg,ast-grep}[.exe]                       (Linux/Windows)
 */
export function getBundledToolsRoot(): string | undefined {
  const resources = process.env.MOKUN_RESOURCES?.trim();
  if (resources) {
    const candidate = path.join(resources, "tools");
    if (existsSync(path.join(candidate, "bin"))) return candidate;
  }

  const explicit = process.env.MOKUN_BUNDLED_TOOLS?.trim();
  if (explicit && existsSync(path.join(explicit, "bin"))) return explicit;

  return undefined;
}

/**
 * Resolve a CLI tool name to an absolute path when bundled inside the app,
 * otherwise return the bare name so the shell searches PATH.
 */
export function resolveTool(name: string, platform: NodeJS.Platform = process.platform): string {
  const root = getBundledToolsRoot();
  if (!root) return name;
  // Windows executables carry `.exe`; callers name a tool the same on every platform.
  const file = platform === "win32" && !path.extname(name) ? `${name}.exe` : name;
  const bundled = path.join(root, "bin", file);
  return existsSync(bundled) ? bundled : name;
}

/**
 * Environment for child_process exec calls that need bundled or Homebrew tools.
 *
 * GUI apps on macOS inherit a minimal PATH. When running inside Mokun.app we
 * prepend the bundled tools bin directory; otherwise we fall back to common
 * Homebrew locations.
 */
export function toolExecEnv(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform
): NodeJS.ProcessEnv {
  const root = getBundledToolsRoot();
  const bundledBin = root ? path.join(root, "bin") : undefined;
  // Windows names the variable `Path` and separates entries with `;`.
  const pathKey = Object.keys(env).find((key) => key.toUpperCase() === "PATH") ?? "PATH";
  const unixDirs =
    platform === "win32" ? [] : ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"];
  const pathParts = [bundledBin, ...unixDirs, env[pathKey] ?? ""].filter((part): part is string =>
    Boolean(part)
  );
  return {
    ...env,
    [pathKey]: pathParts.join(platform === "win32" ? ";" : ":")
  };
}

export function toolExecOptions(extra?: { maxBuffer?: number; timeout?: number }) {
  return {
    env: toolExecEnv(),
    maxBuffer: extra?.maxBuffer,
    timeout: extra?.timeout
  };
}
