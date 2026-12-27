import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { applyLiveTurnDelta, type LiveTurnPresentation } from "@mokun/runtime/ipc/browser";
import { describe, expect, it } from "vitest";
import { readWireLiveTurn, readWireLiveTurnDelta } from "./chat-stream-deltas.js";

interface Patch {
  liveTurnPresentation?: unknown;
  liveTurnDelta?: unknown;
}

const { merge } = JSON.parse(
  readFileSync(resolve(__dirname, "../../../../contracts/state-stream.json"), "utf8")
) as {
  merge: Array<{
    name: string;
    state: Patch;
    patches: Patch[];
    after: Array<Record<string, unknown>>;
  }>;
};

function project(value: unknown, path: string[]): unknown {
  const [key, ...rest] = path;
  if (key === undefined) return value ?? null;
  if (Array.isArray(value)) return value.map((item) => project(item, path));
  return project((value as Record<string, unknown> | null | undefined)?.[key], rest);
}

/** The wire value through the client's validation, then the imported applier. */
function applied(held: LiveTurnPresentation | null, patch: Patch): LiveTurnPresentation | null {
  let turn = held;
  if ("liveTurnPresentation" in patch) {
    const read = readWireLiveTurn(patch.liveTurnPresentation);
    expect(read).not.toBe("malformed");
    turn = read as LiveTurnPresentation | null;
  }
  if (patch.liveTurnDelta === undefined) return turn;
  const delta = readWireLiveTurnDelta(patch.liveTurnDelta);
  expect(delta).not.toBeNull();
  return applyLiveTurnDelta(turn, delta!);
}

describe("live-turn cases of the state-stream contract", () => {
  const cases = merge.filter((c) => c.patches.some((patch) => patch.liveTurnDelta));

  it("has cases to run", () => {
    expect(cases.length).toBeGreaterThan(0);
  });

  it.each(cases)("$name", ({ state, patches, after }) => {
    let held = applied(null, state);
    patches.forEach((patch, index) => {
      held = applied(held, patch);
      for (const [path, expected] of Object.entries(after[index]!)) {
        expect(project({ liveTurnPresentation: held }, path.split("."))).toEqual(expected);
      }
    });
  });
});

describe("live-turn delta fields", () => {
  const phrases = [{ key: "text", args: { text: "Wrote 2 files" } }];
  const files = [{ path: "artifacts/menu.pdf", displayName: "menu.pdf", kind: "pdf" }];
  const base = { turnId: "t", upsertSteps: [] };

  it("sets, keeps and clears the phrases, files and deferred flag", () => {
    const set = applied(null, {
      liveTurnDelta: {
        ...base,
        collapsePhrases: phrases,
        deliverableFiles: files,
        bodiesDeferred: true
      }
    });
    expect(set).toMatchObject({
      collapsePhrases: phrases,
      deliverableFiles: files,
      bodiesDeferred: true
    });
    expect(applied(set, { liveTurnDelta: base })).toEqual(set);
    const cleared = applied(set, {
      liveTurnDelta: {
        ...base,
        collapsePhrases: null,
        deliverableFiles: null,
        bodiesDeferred: null
      }
    });
    expect(cleared).not.toHaveProperty("collapsePhrases");
    expect(cleared).not.toHaveProperty("deliverableFiles");
    expect(cleared).not.toHaveProperty("bodiesDeferred");
  });

  it.each(["groups", "collapsePhrases", "deliverableFiles", "bodiesDeferred"])(
    "rejects a malformed %s",
    (key) => {
      expect(readWireLiveTurnDelta({ ...base, [key]: "x" })).toBeNull();
    }
  );
});
