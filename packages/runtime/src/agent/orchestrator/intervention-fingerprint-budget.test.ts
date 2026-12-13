import { describe, expect, it } from "vitest";
import {
  fingerprintSubjectSet,
  mergeUniqueSubjects,
  nextStagnantBudgetTurns
} from "./intervention-fingerprint-budget.js";

describe("intervention-fingerprint-budget", () => {
  it("resets the counter when unique subjects grow (explore progress)", () => {
    let fp = null as ReturnType<typeof fingerprintSubjectSet> | null;
    let turns = 0;
    let subjects: string[] = [];

    ({ turns, fingerprint: fp } = nextStagnantBudgetTurns({
      currentTurns: turns,
      isEligibleTurn: true,
      spawnCallCount: 0,
      previousFingerprint: fp,
      subjects: mergeUniqueSubjects(subjects, ["src/a.ts"]),
      fingerprintPrefix: "explore"
    }));
    subjects = mergeUniqueSubjects(subjects, ["src/a.ts"]);
    expect(turns).toBe(1);

    ({ turns, fingerprint: fp } = nextStagnantBudgetTurns({
      currentTurns: turns,
      isEligibleTurn: true,
      spawnCallCount: 0,
      previousFingerprint: fp,
      subjects: mergeUniqueSubjects(subjects, ["src/a.ts"]),
      fingerprintPrefix: "explore"
    }));
    expect(turns).toBe(2);

    ({ turns, fingerprint: fp } = nextStagnantBudgetTurns({
      currentTurns: turns,
      isEligibleTurn: true,
      spawnCallCount: 0,
      previousFingerprint: fp,
      subjects: mergeUniqueSubjects(subjects, ["src/b.ts"]),
      fingerprintPrefix: "explore"
    }));
    expect(turns).toBe(1);
    expect(fp.findingKeys.length).toBeGreaterThan(1);
  });

  it("trips on stagnant repeats without new subjects", () => {
    const fp = fingerprintSubjectSet("floor", ["src/a.ts"]);
    const stagnant = nextStagnantBudgetTurns({
      currentTurns: 2,
      isEligibleTurn: true,
      spawnCallCount: 0,
      previousFingerprint: fp,
      subjects: ["src/a.ts"],
      fingerprintPrefix: "floor"
    });
    expect(stagnant.turns).toBe(3);
  });

  it("clears the streak on non-eligible turns", () => {
    const cleared = nextStagnantBudgetTurns({
      currentTurns: 4,
      isEligibleTurn: false,
      spawnCallCount: 0,
      previousFingerprint: fingerprintSubjectSet("explore", ["a.ts"]),
      subjects: ["a.ts"],
      fingerprintPrefix: "explore"
    });
    expect(cleared.turns).toBe(0);
  });

  it("does not increment on empty subjects (unknown locators fail open)", () => {
    const first = nextStagnantBudgetTurns({
      currentTurns: 0,
      isEligibleTurn: true,
      spawnCallCount: 0,
      previousFingerprint: null,
      subjects: [],
      fingerprintPrefix: "explore",
      emptySubjects: "fail_open"
    });
    expect(first.turns).toBe(1);

    const second = nextStagnantBudgetTurns({
      currentTurns: first.turns,
      isEligibleTurn: true,
      spawnCallCount: 0,
      previousFingerprint: first.fingerprint,
      subjects: ["  ", ""],
      fingerprintPrefix: "explore",
      emptySubjects: "fail_open"
    });
    expect(second.turns).toBe(1);
  });

  it("holds a running streak across a subject-less call instead of resetting it", () => {
    const stagnant = nextStagnantBudgetTurns({
      currentTurns: 3,
      isEligibleTurn: true,
      spawnCallCount: 0,
      previousFingerprint: fingerprintSubjectSet("explore", ["a.ts"]),
      subjects: [],
      fingerprintPrefix: "explore",
      emptySubjects: "fail_open"
    });
    expect(stagnant.turns).toBe(3);
  });

  it("treats a new line window as progress even on the same path", () => {
    const first = nextStagnantBudgetTurns({
      currentTurns: 0,
      isEligibleTurn: true,
      spawnCallCount: 0,
      previousFingerprint: null,
      subjects: ["src/a.ts@slice:1:50"],
      fingerprintPrefix: "explore"
    });
    expect(first.turns).toBe(1);

    const paged = nextStagnantBudgetTurns({
      currentTurns: first.turns,
      isEligibleTurn: true,
      spawnCallCount: 0,
      previousFingerprint: first.fingerprint,
      subjects: ["src/a.ts@slice:51:50"],
      fingerprintPrefix: "explore"
    });
    expect(paged.turns).toBe(1);
  });
});
