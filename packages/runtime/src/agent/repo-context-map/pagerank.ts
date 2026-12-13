import type { CooperativeSlice } from "../../utils/cooperative-slice.js";

interface PageRankSolver {
  /** Runs one power iteration; true once converged or out of iterations. */
  step(): boolean;
  ranks(): Record<string, number>;
}

/**
 * Lightweight PageRank (power iteration) — Aider uses NetworkX; we keep it dependency-free.
 */
export function computePageRank(
  nodes: string[],
  edges: Array<{ from: string; to: string; weight: number }>,
  personalization?: Record<string, number>,
  damping = 0.85,
  maxIterations = 60,
  tolerance = 1e-7
): Record<string, number> {
  const solver = createPageRankSolver(
    nodes,
    edges,
    personalization,
    damping,
    maxIterations,
    tolerance
  );
  while (!solver.step());
  return solver.ranks();
}

/** Same ranks as {@link computePageRank}, handing the event loop back after every iteration. */
export async function computePageRankCooperatively(
  nodes: string[],
  edges: Array<{ from: string; to: string; weight: number }>,
  personalization: Record<string, number> | undefined,
  slice: CooperativeSlice
): Promise<Record<string, number>> {
  const solver = createPageRankSolver(nodes, edges, personalization, 0.85, 60, 1e-7);
  while (!solver.step()) await slice.yield();
  return solver.ranks();
}

function createPageRankSolver(
  nodes: string[],
  edges: Array<{ from: string; to: string; weight: number }>,
  personalization: Record<string, number> | undefined,
  damping: number,
  maxIterations: number,
  tolerance: number
): PageRankSolver {
  const ids = [...new Set(nodes)];
  const count = ids.length;
  if (count === 0) return { step: () => true, ranks: () => ({}) };

  const index = new Map<string, number>();
  ids.forEach((id, i) => index.set(id, i));

  const outTo: number[][] = ids.map(() => []);
  const outWeight: number[][] = ids.map(() => []);
  const totalOut = new Float64Array(count);
  for (const edge of edges) {
    const from = index.get(edge.from);
    const to = index.get(edge.to);
    if (from === undefined || to === undefined) continue;
    const weight = Math.max(edge.weight, 0);
    outTo[from]!.push(to);
    outWeight[from]!.push(weight);
    totalOut[from]! += weight;
  }

  const uniform = 1 / count;
  const persTotal = personalization
    ? Object.values(personalization).reduce((sum, v) => sum + v, 0)
    : 0;
  const teleport = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    teleport[i] =
      personalization && persTotal > 0 ? (personalization[ids[i]!] ?? 0) / persTotal : uniform;
  }

  let ranks = new Float64Array(count).fill(uniform);
  let next = new Float64Array(count);
  let iteration = 0;
  return {
    step() {
      next.fill(0);
      let danglingMass = 0;
      for (let i = 0; i < count; i++) {
        const total = totalOut[i]!;
        if (total <= 0) {
          danglingMass += ranks[i]!;
          continue;
        }
        const targets = outTo[i]!;
        const weights = outWeight[i]!;
        for (let k = 0; k < targets.length; k++) {
          next[targets[k]!]! += ranks[i]! * (weights[k]! / total);
        }
      }

      // A node without outgoing weight spreads its rank evenly over every node.
      const danglingShare = danglingMass / count;
      let delta = 0;
      for (let i = 0; i < count; i++) {
        const updated = damping * (next[i]! + danglingShare) + (1 - damping) * teleport[i]!;
        delta += Math.abs(updated - ranks[i]!);
        next[i] = updated;
      }
      [ranks, next] = [next, ranks];
      return delta < tolerance || ++iteration >= maxIterations;
    },
    ranks() {
      const result: Record<string, number> = {};
      for (let i = 0; i < count; i++) result[ids[i]!] = ranks[i]!;
      return result;
    }
  };
}
