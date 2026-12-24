/** The requirement/check/evidence triad used by verification gates. */
export interface Requirement {
  id: string;
  subject: string[];
  checkRefs: string[];
  origin: "user" | "harness" | "model";
}

export interface CheckSpec {
  id: string;
  runner: string;
  args: unknown;
  version: string;
}

/**
 * `skip` is a waiver (infrastructure unavailable, fixation / loop cap).
 * `unknown` is a check that ran but produced no readable verdict — it satisfies
 * nothing and is not a product failure either.
 */
export type EvidenceOutcome = "pass" | "fail" | "partial" | "skip" | "unknown";

export interface EvidenceIdentity {
  subjectHashes: Record<string, string>;
  checkArgsHash: string;
  epoch: string;
  ttl?: number;
}

export interface ModelCheckCall {
  /** Hash of the call's normalized arguments, key order independent. */
  argsHash: string;
  /** The page (`html_path`) or URL the check ran against. */
  target?: string;
  /** `writeEpoch` of the run when the check ran; meaningless in any other run. */
  writeEpoch: number;
}

export interface EvidenceRecord {
  id: string;
  checkId: string;
  checkVersion: string;
  subject: string[];
  outcome: EvidenceOutcome;
  summary: string;
  /**
   * The check failed, but every failure line predates this run. The outcome
   * stays `partial`; the run's own gates read the record as satisfied
   * (`recordCountsAsPass`) while the ledger never claims a pass.
   */
  preexisting?: true;
  /**
   * Partial for one reason: the project's tests could not run here. Never a
   * pass; a workplan slice may advance on it, marked unverified.
   */
  unrunTestsOnly?: true;
  /** Runner-owned test identifiers, kept structured for cross-run regression comparison. */
  failingTests?: string[];
  artifacts?: string[];
  identity: EvidenceIdentity;
  /**
   * Present only on a check the model itself asked for, in the run that wrote
   * it: the arguments it passed, the page or URL it targeted and the write
   * epoch it saw. `identity.checkArgsHash` stays the check spec's.
   */
  call?: ModelCheckCall;
  at: number;
  /** Sub-agent / orchestrator that produced this evidence. */
  agentId?: string;
  /** Parent agent when recorded by a spawned sub-agent. */
  parentId?: string;
}

export interface EvidenceQuery {
  checkIds: readonly string[];
  subject: readonly string[];
  identity: Pick<EvidenceIdentity, "subjectHashes" | "checkArgsHash" | "epoch">;
  now?: number;
}
