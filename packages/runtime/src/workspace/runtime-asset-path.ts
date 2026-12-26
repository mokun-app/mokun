import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Resolve a file shipped next to compiled runtime modules, named with its
 * folder (e.g. `workspace/hash-anchors.dict`; a bare file name means `tools/`).
 * Handles dev (`dist/<folder>/`), monorepo source, and macOS app bundle layouts
 * (`Resources/runtime/runtime-dist/<folder>/` with optional nested `Resources/`).
 */
export function resolveRuntimeAssetPath(relativePath: string): string | null {
  const moduleDir = dirname(fileURLToPath(import.meta.url));
  const fileName = relativePath.replace(/^.*\//, "");
  const subdir = relativePath.includes("/") ? relativePath.replace(/\/[^/]+$/, "") : "";

  const candidates: string[] = [];
  const pushToolFile = (base: string) => {
    candidates.push(join(base, fileName));
  };

  const bundleRoot = process.env.MOKUN_BUNDLE_ROOT;
  if (bundleRoot) {
    const bases = subdir
      ? [
          join(bundleRoot, "runtime-dist", subdir),
          join(bundleRoot, "runtime", "runtime-dist", subdir),
          join(bundleRoot, "dist", subdir)
        ]
      : [
          join(bundleRoot, "runtime-dist", "tools"),
          join(bundleRoot, "runtime", "runtime-dist", "tools"),
          join(bundleRoot, "dist", "tools")
        ];
    for (const base of bases) pushToolFile(base);
  }

  const resources = process.env.MOKUN_RESOURCES;
  if (resources) {
    const bases = subdir
      ? [
          join(resources, "runtime", "runtime-dist", subdir),
          join(resources, "runtime-dist", subdir),
          join(resources, "Resources", "runtime", "runtime-dist", subdir),
          join(resources, "runtime", "dist", subdir)
        ]
      : [
          join(resources, "runtime", "runtime-dist", "tools"),
          join(resources, "runtime-dist", "tools"),
          join(resources, "Resources", "runtime", "runtime-dist", "tools"),
          join(resources, "runtime", "dist", "tools")
        ];
    for (const base of bases) pushToolFile(base);
  }

  candidates.push(
    join(moduleDir, relativePath),
    join(moduleDir, fileName),
    join(moduleDir, "..", relativePath),
    join(moduleDir, "..", "..", "src", subdir || "tools", fileName)
  );

  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}
