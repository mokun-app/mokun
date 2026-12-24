import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { isStructuredText, sealStepDetail } from "../airlock/display-detail-gate.js";
import { parseStepDetail } from "./step-detail.js";
import type { StepDetail } from "../../contracts/presentation-types.js";

interface ContractCase {
  name: string;
  detail: StepDetail;
  expected: { showsOutputDirectly: boolean; rawControlLabel: string | null; blocks: string[] };
}

const contract = JSON.parse(
  readFileSync(new URL("../../../../../contracts/step-detail.json", import.meta.url), "utf8")
) as { cases: ContractCase[] };

const BLOCKS = ["failure", "facts", "checks", "list", "output", "images"] as const;

/** The rule `contracts/step-detail.json` states for clients. */
function clientView(detail: StepDetail) {
  const label = detail.output ? (detail.output.rawLabel ?? detail.list?.rawLabel ?? null) : null;
  const behind = detail.output !== undefined && (detail.list !== undefined || label !== null);
  return {
    showsOutputDirectly: detail.output !== undefined && !behind,
    rawControlLabel: behind ? label : null,
    blocks: BLOCKS.filter((block) => detail[block] !== undefined)
  };
}

describe("contracts/step-detail.json", () => {
  for (const { name, detail, expected } of contract.cases) {
    it(name, () => {
      expect(clientView(detail)).toEqual(expected);
      expect(parseStepDetail(detail)).toEqual(detail);
      const sealed = sealStepDetail(detail, undefined);
      expect(sealed).toEqual(detail);
      const shown = [
        detail.failure,
        ...(detail.facts ?? []).map((fact) => fact.value),
        ...(detail.output && !detail.output.rawLabel && !detail.list ? [detail.output.preview] : [])
      ];
      for (const text of shown) expect(isStructuredText(text ?? "")).toBe(false);
    });
  }
});
