/**
 * A declared recovery limit has to be read, or it bounds nothing.
 *
 * `recordRecovery(input, limit)` hands back `allowed`. Five call sites dropped
 * it: three stream-integrity aborts that discard the turn and retry (so the
 * "limit" of 4/6/6 was decoration and the loop ran to `maxTurns`), and two
 * defect-claim nudges that re-fired for the whole submit. Two of them also used
 * `scope: "turn"` — a scope nothing ever resets, not even the submit reset, which
 * only clears entries whose scope IS "submit" (audit G23/G24, pattern 7).
 */
import { describe, expect, it } from "vitest";

import {
  RecoveryEngine,
  type RecoveryEvent,
  type RecoveryScope
} from "../../turn/run/recovery-engine.js";

function spend(engine: RecoveryEngine, budgetKey: string, limit: number, times: number) {
  const events: RecoveryEvent[] = [];
  for (let i = 0; i < times; i++) {
    events.push(
      engine.attempt(
        {
          kind: "loop_recovery",
          subject: budgetKey,
          causeCode: budgetKey,
          budgetKey,
          scopeId: "submit-1",
          cause: "c",
          remedy: "r",
          scope: "submit"
        },
        limit
      )
    );
  }
  return events;
}

describe("recovery budgets actually run out", () => {
  it("flips allowed to false once the limit is passed", () => {
    const engine = new RecoveryEngine();
    const events = spend(engine, "stream_write_path", 4, 5);
    expect(events.map((e) => e.allowed)).toEqual([true, true, true, true, false]);
  });

  it("a submit reset clears a submit-scoped budget", () => {
    const engine = new RecoveryEngine();
    spend(engine, "stream_write_content", 6, 6);
    expect(spend(engine, "stream_write_content", 6, 1)[0]?.allowed).toBe(false);
    engine.reset("submit", "submit-1");
    expect(spend(engine, "stream_write_content", 6, 1)[0]?.allowed).toBe(true);
  });

  /**
   * The trap this replaces: `scope: "turn"` was in the union and nothing reset
   * it, so honouring `allowed` on such a budget capped the whole SESSION. It is
   * gone from `RecoveryScope`, and this `Record` is what keeps it gone — adding
   * a scope to the type without a reset for it stops compiling right here.
   */
  const SCOPE_RESETS: Record<RecoveryScope, (engine: RecoveryEngine) => void> = {
    submit: (engine) => engine.reset("submit", "submit-1"),
    session: (engine) => engine.reset("session", "submit-1")
  };

  for (const [scope, applyReset] of Object.entries(SCOPE_RESETS) as Array<
    [RecoveryScope, (engine: RecoveryEngine) => void]
  >) {
    it(`every scope has a reset that clears it — ${scope}`, () => {
      const engine = new RecoveryEngine();
      const attempt = () =>
        engine.attempt(
          {
            kind: "loop_recovery",
            subject: "s",
            causeCode: "c",
            budgetKey: `scoped_${scope}`,
            scopeId: "submit-1",
            cause: "c",
            remedy: "r",
            scope
          },
          1
        );

      expect(attempt().allowed).toBe(true);
      expect(attempt().allowed).toBe(false);
      applyReset(engine);
      expect(attempt().allowed, `${scope} budget survived its own reset`).toBe(true);
    });
  }
});
