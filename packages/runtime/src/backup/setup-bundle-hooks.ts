/**
 * The imported-hooks layer a setup bundle's hooks are compared with and merged into.
 */
import {
  type MokunProjectHooksConfig,
  normalizeHooksConfig
} from "../agent/hooks/project-hooks.js";
import { canonicalJson } from "../utils/canonical-json.js";
import { setupImportedHooksPath } from "../agent/hooks/hook-layers.js";
import { existsSync, readFileSync } from "node:fs";
import { writeFileAtomic } from "../utils/atomic-write.js";

export function hookGroups(config: MokunProjectHooksConfig): Array<[string, string]> {
  return Object.entries(config.hooks ?? {}).flatMap(([event, groups]) =>
    (groups ?? []).map((group) => [event, canonicalJson(group)] as [string, string])
  );
}

export function readSetupHooks(configDir: string): MokunProjectHooksConfig {
  const file = setupImportedHooksPath(configDir);
  if (!existsSync(file)) return { enabled: true, hooks: {} };
  return normalizeHooksConfig(JSON.parse(readFileSync(file, "utf8")) as unknown);
}

export function mergeSetupHooks(configDir: string, incoming: MokunProjectHooksConfig): void {
  const current = readSetupHooks(configDir);
  const hooks = { ...(current.hooks ?? {}) };
  for (const [event, groups] of Object.entries(incoming.hooks ?? {})) {
    const key = event as keyof typeof hooks;
    const existing = hooks[key] ?? [];
    const seen = new Set(existing.map((group) => canonicalJson(group)));
    hooks[key] = [
      ...existing,
      ...(groups ?? []).filter((group) => !seen.has(canonicalJson(group)))
    ];
  }
  writeFileAtomic(
    setupImportedHooksPath(configDir),
    `${JSON.stringify({ enabled: true, hooks }, null, 2)}\n`
  );
}
