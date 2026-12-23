/**
 * How good the open models are, from the public test results models.dev lists.
 * Every model was put to other tests, so a sum or an average says nothing.
 * Two models are compared only in tests both took, and one strength per model
 * is found that explains those comparisons best (Bradley-Terry). No test counts
 * more than another, and a model with few results stays near the middle.
 */
import { asNonEmptyString, asRecord } from "../utils/unknown-record.js";
import { hubReposOf, listedRows } from "./models-dev-model-list.js";

export interface RatedModel {
  /** Key in models.dev's list. */
  id: string;
  name: string;
  /** Hugging Face repository of the original weights. */
  repo: string;
  strength: number;
  /** Tests it was compared in. */
  tests: number;
  images: boolean;
  parameters?: number;
}

/** Best result per model in one version of one test. */
type TestResults = Map<string, number>;

/** One comparison against the average, half won: keeps a model with a single result from the ends.
 * @provenance prior */
const PRIOR = 1;
/** Rounds until the strengths no longer move; 300 models settle within some 100.
 * @provenance cap */
const MAX_ROUNDS = 500;
/** @provenance derived */
const SETTLED = 1e-6;

function testsOf(rows: ReadonlyMap<string, Record<string, unknown>>): TestResults[] {
  const tests = new Map<string, TestResults>();
  for (const [id, row] of rows) {
    for (const entry of Array.isArray(row.benchmarks) ? row.benchmarks : []) {
      const result = asRecord(entry);
      const name = asNonEmptyString(result?.name)?.toLowerCase();
      if (!name || typeof result?.score !== "number" || !Number.isFinite(result.score)) continue;
      const version = asNonEmptyString(result.version)?.replace(/^v/, "") ?? "";
      const key = `${name}\0${version}`;
      const results = tests.get(key) ?? new Map<string, number>();
      results.set(id, Math.max(result.score, results.get(id) ?? -Infinity));
      tests.set(key, results);
    }
  }
  return [...tests.values()].filter((results) => results.size > 1);
}

interface Standing {
  won: number;
  tests: number;
  /** Comparisons with each other model. */
  met: Map<string, number>;
}

/** Each test gives a model one point to win, shared among its opponents there. */
function comparisons(tests: readonly TestResults[]): Map<string, Standing> {
  const standings = new Map<string, Standing>();
  for (const results of tests) {
    const weight = 1 / (results.size - 1);
    for (const [id, score] of results) {
      const standing = standings.get(id) ?? { won: 0, tests: 0, met: new Map<string, number>() };
      standing.tests += 1;
      for (const [other, otherScore] of results) {
        if (other === id) continue;
        if (score >= otherScore) standing.won += score > otherScore ? weight : weight / 2;
        standing.met.set(other, (standing.met.get(other) ?? 0) + weight);
      }
      standings.set(id, standing);
    }
  }
  return standings;
}

export interface Strength {
  strength: number;
  tests: number;
}

/** Strength per model; 0 is the average, and only the order matters. */
export function strengths(
  rows: ReadonlyMap<string, Record<string, unknown>>
): Map<string, Strength> {
  const standings = comparisons(testsOf(rows));
  let current = new Map([...standings.keys()].map((id) => [id, 1]));
  for (let round = 0, moved = Infinity; round < MAX_ROUNDS && moved > SETTLED; round += 1) {
    moved = 0;
    const next = new Map<string, number>();
    for (const [id, { won, met }] of standings) {
      const own = current.get(id)!;
      let expected = PRIOR / (own + 1);
      for (const [other, count] of met) expected += count / (own + current.get(other)!);
      const value = (won + PRIOR / 2) / expected;
      moved = Math.max(moved, Math.abs(Math.log(value / own)));
      next.set(id, value);
    }
    current = next;
  }
  return new Map(
    [...standings].map(([id, { tests }]) => [id, { strength: Math.log(current.get(id)!), tests }])
  );
}

/** Open models that can work with tools, strongest first; the same weights are listed once. */
export function ratedOpenModels(
  rows: ReadonlyMap<string, Record<string, unknown>> = listedRows()
): RatedModel[] {
  const seen = new Set<string>();
  return [...strengths(rows)]
    .sort(([, a], [, b]) => b.strength - a.strength)
    .flatMap(([id, { strength, tests }]) => {
      const row = rows.get(id)!;
      const repo = hubReposOf(row)[0];
      if (!repo || row.open_weights !== true || row.tool_call !== true) return [];
      if (seen.has(repo.toLowerCase())) return [];
      seen.add(repo.toLowerCase());
      const inputs = asRecord(row.modalities)?.input;
      const parameters = typeof row.parameters === "number" ? row.parameters : undefined;
      return [
        {
          id,
          name: asNonEmptyString(row.name) ?? repo.slice(repo.indexOf("/") + 1),
          repo,
          strength,
          tests,
          images: Array.isArray(inputs) && inputs.includes("image"),
          ...(parameters ? { parameters } : {})
        }
      ];
    });
}
