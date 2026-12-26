/**
 * The staging step that makes the pack's own design systems readable: every staged system's
 * `tokens.css` goes through `repairSystemContrast` (the runtime owner of the rule), so the text
 * roles reach their contrast bars on the grounds they are drawn on in every theme block. A
 * stylesheet that changed says so in its first comment, as a modified third-party file must.
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { loadRuntimeSource } from "./lib/runtime-source.mjs";

const { repairSystemContrast } = await loadRuntimeSource(
  () => import("../packages/runtime/src/utils/design-system-contrast.ts")
);

const NOTE =
  "/* Mokun: text roles adjusted at staging to reach WCAG AA contrast on their grounds. */\n";

/** Repair the `tokens.css` of every system below `<dest>/design-systems`; `[{ id, repairs }]` for the ones that changed. */
export function repairStagedSystems(dest) {
  const root = path.join(dest, "design-systems");
  const changed = [];
  for (const id of existsSync(root) ? readdirSync(root).sort() : []) {
    const file = path.join(root, id, "tokens.css");
    if (!existsSync(file)) continue;
    const { css, repairs } = repairSystemContrast(readFileSync(file, "utf8"));
    if (repairs.length === 0) continue;
    writeFileSync(file, NOTE + css);
    changed.push({ id, repairs });
  }
  return changed;
}

/** One log line per repaired system: `nord: accent-on #eceff4 -> #ffffff (3.5 -> 4.03), dark muted ...`. */
export function repairLines(changed) {
  return changed.map(({ id, repairs }) => {
    const moves = repairs.map((r) => {
      const where = r.block === ":root" ? "" : `${/"(\w+)"/.exec(r.block)?.[1] ?? r.block} `;
      return `${where}${r.role} ${r.before} -> ${r.after} (${r.ratioBefore} -> ${r.ratioAfter} of ${r.bar})`;
    });
    return `${id}: ${moves.join(", ")}`;
  });
}
