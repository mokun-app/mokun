import { designWarning, type DesignWarning } from "../design-warning.js";
import type { Bundle } from "./bundle.js";

/** The notes of a code components import: what was capped, described, dropped or could not be styled. */
export interface WarningFacts {
  /** Components read, of `total` found. */
  kept: number;
  total: number;
  described: number;
  /** Components listed in the catalog by this run. */
  listed: number;
  /** Why the first described snippet was not rendered. */
  reason: string;
  /** Why each component with neither a render nor static markup was left out. */
  dropped: readonly string[];
  tailwind: Bundle["tailwind"] | undefined;
}

export function codeWarnings(facts: WarningFacts): DesignWarning[] {
  const warnings: DesignWarning[] = [];
  if (facts.total > facts.kept) {
    warnings.push(
      designWarning("code_components_capped", { count: facts.kept, total: facts.total })
    );
  }
  if (facts.described > 0) {
    warnings.push(
      designWarning("code_components_described", {
        count: facts.described,
        total: facts.listed,
        detail: facts.reason
      })
    );
  }
  if (facts.dropped.length > 0) {
    warnings.push(
      designWarning("code_components_dropped", {
        count: facts.dropped.length,
        total: facts.dropped.length + facts.listed,
        detail: facts.dropped[0] || "no static markup"
      })
    );
  }
  if (facts.tailwind?.error) {
    warnings.push(
      designWarning("code_components_tailwind_failed", { detail: facts.tailwind.error })
    );
  } else if (facts.tailwind?.skipped) {
    warnings.push(designWarning("code_components_tailwind_config"));
  }
  return warnings;
}
