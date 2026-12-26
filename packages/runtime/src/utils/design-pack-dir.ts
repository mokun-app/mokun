import { existsSync } from "node:fs";
import path from "node:path";

export function resolveDesignPackDir(env: NodeJS.ProcessEnv = process.env): string | null {
  const explicit = env.MOKUN_DESIGN_PACK_DIR?.trim();
  const resources = env.MOKUN_RESOURCES?.trim();
  const candidates = [
    ...(explicit ? [explicit] : []),
    ...(resources
      ? [
          path.join(resources, "runtime", "design-pack"),
          path.join(resources, "Resources", "runtime", "design-pack")
        ]
      : [])
  ];
  return candidates.find((dir) => existsSync(path.join(dir, "index.json"))) ?? null;
}
