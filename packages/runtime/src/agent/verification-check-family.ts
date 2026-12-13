/**
 * Generic check families, keyed by the shape of the check id a verifier emits
 * (`typecheck`, `eslint`, `<tool>-validate`, `<tool>-build`, …). Ordering is
 * general — no framework or ORM names — so any stack's leaf checks rank by
 * what they verify, not by who emitted them. Shared by the done-gate control
 * (`verification-enablement.ts`) and the repair packet (`repair-packet.ts`).
 */

export type CheckFamily = "types" | "lint" | "schema" | "build" | "contract";

const CHECK_FAMILY_BY_ID: ReadonlyArray<{ family: CheckFamily; id: RegExp }> = [
  { family: "types", id: /type-?check|typescript|(?:^|[-_:])tsc(?:$|[-_:])/i },
  { family: "lint", id: /lint/i },
  { family: "schema", id: /(?:^|[-_:])(?:validate|schema)(?:$|[-_:])/i },
  { family: "build", id: /(?:^|[-_:])build(?:$|[-_:])/i },
  { family: "contract", id: /contract/i }
];

const FAMILY_RANK: Record<CheckFamily, number> = {
  types: 10,
  lint: 20,
  schema: 30,
  build: 40,
  contract: 50
};

/** Aggregate / harness checks outside the leaf families. */
const DEFAULT_CHECK_RANK: Record<string, number> = {
  stack_runnable_preflight: 15,
  workspace_contract_check: 50,
  workspace_verify_project: 60,
  workspace_quality_scan: 70
};

export function checkFamily(check: string): CheckFamily | undefined {
  const leaf = check.includes(":") ? check.split(":")[0]! : check;
  return CHECK_FAMILY_BY_ID.find((entry) => entry.id.test(leaf))?.family;
}

/** Ask-independent rank: lower repairs first (types before lint before build …). */
export function defaultCheckRank(check: string): number {
  const family = checkFamily(check);
  return (
    DEFAULT_CHECK_RANK[check] ??
    DEFAULT_CHECK_RANK[check.split(":")[0]!] ??
    (family ? FAMILY_RANK[family] : undefined) ??
    100
  );
}
