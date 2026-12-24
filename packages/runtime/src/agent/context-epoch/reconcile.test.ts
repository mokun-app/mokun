import { describe, expect, it } from "vitest";
import {
  CONTEXT_EPOCH_JOIN,
  UNAVAILABLE,
  createContextSourceRegistry,
  defineContextSource,
  initializeContextEpoch,
  reconcileContextEpoch,
  replaceContextEpoch
} from "./index.js";

function stubSource(options: {
  key: string;
  value: unknown | typeof UNAVAILABLE;
  required?: boolean;
  baseline?: (v: unknown) => string;
  update?: (prev: unknown, cur: unknown) => string;
}) {
  let current = options.value;
  const source = defineContextSource<unknown>({
    key: options.key,
    ...(options.required !== undefined ? { required: options.required } : {}),
    load: () => current,
    renderBaseline: options.baseline ?? ((v) => `BASE:${options.key}:${String(v)}`),
    renderUpdate:
      options.update ?? ((prev, cur) => `UPD:${options.key}:${String(prev)}→${String(cur)}`)
  });
  return {
    source,
    set(next: unknown | typeof UNAVAILABLE) {
      current = next;
    }
  };
}

describe("context-epoch reconcile plane", () => {
  it("rejects duplicate keys at registration", () => {
    const registry = createContextSourceRegistry();
    registry.register(stubSource({ key: "mokun/a", value: 1 }).source);
    expect(() => registry.register(stubSource({ key: "mokun/a", value: 2 }).source)).toThrow(
      /duplicate key/
    );
  });

  it("initialize builds baseline + snapshot in registry order", async () => {
    const a = stubSource({ key: "mokun/a", value: "one" });
    const b = stubSource({ key: "mokun/b", value: "two" });
    const registry = createContextSourceRegistry([a.source, b.source]);
    const result = await initializeContextEpoch(registry);
    expect(result.tag).toBe("Ready");
    if (result.tag !== "Ready") return;
    expect(result.baseline).toBe(`BASE:mokun/a:one${CONTEXT_EPOCH_JOIN}BASE:mokun/b:two`);
    expect(result.snapshot.values).toEqual({ "mokun/a": "one", "mokun/b": "two" });
  });

  it("initialize blocks when a required source is unavailable", async () => {
    const required = stubSource({ key: "mokun/req", value: UNAVAILABLE, required: true });
    const optional = stubSource({ key: "mokun/opt", value: "ok" });
    const registry = createContextSourceRegistry([required.source, optional.source]);
    const result = await initializeContextEpoch(registry);
    expect(result).toEqual({
      tag: "InitializationBlocked",
      missingKeys: ["mokun/req"]
    });
  });

  it("initialize omits optional unavailable sources", async () => {
    const optional = stubSource({ key: "mokun/opt", value: UNAVAILABLE });
    const kept = stubSource({ key: "mokun/kept", value: "x" });
    const registry = createContextSourceRegistry([optional.source, kept.source]);
    const result = await initializeContextEpoch(registry);
    expect(result.tag).toBe("Ready");
    if (result.tag !== "Ready") return;
    expect(result.snapshot.values).toEqual({ "mokun/kept": "x" });
    expect(result.baseline).toBe("BASE:mokun/kept:x");
  });

  it("reconcile returns Unchanged when values match", async () => {
    const a = stubSource({ key: "mokun/a", value: "same" });
    const registry = createContextSourceRegistry([a.source]);
    const init = await initializeContextEpoch(registry);
    expect(init.tag).toBe("Ready");
    if (init.tag !== "Ready") return;
    const result = await reconcileContextEpoch(registry, init.snapshot, {
      baseline: init.baseline
    });
    expect(result.tag).toBe("Unchanged");
    if (result.tag !== "Unchanged") return;
    expect(result.baseline).toBe(init.baseline);
    expect(result.snapshot.values).toEqual(init.snapshot.values);
  });

  it("a snapshot key whose source left the registry is dropped without a notice", async () => {
    const a = stubSource({ key: "mokun/a", value: "same" });
    const registry = createContextSourceRegistry([a.source]);
    const result = await reconcileContextEpoch(
      registry,
      { values: { "mokun/a": "same", "mokun/retired": { text: "served earlier" } } },
      { baseline: "B" }
    );
    expect(result.tag).toBe("Unchanged");
    expect(result.snapshot.values).toEqual({ "mokun/a": "same" });
    expect(result.baseline).toBe("B");
  });

  it("reconcile concatenates multi-source updates into one notice (registry order)", async () => {
    const a = stubSource({ key: "mokun/a", value: "a1" });
    const b = stubSource({ key: "mokun/b", value: "b1" });
    const registry = createContextSourceRegistry([a.source, b.source]);
    const init = await initializeContextEpoch(registry);
    expect(init.tag).toBe("Ready");
    if (init.tag !== "Ready") return;

    a.set("a2");
    b.set("b2");
    const result = await reconcileContextEpoch(registry, init.snapshot, {
      baseline: init.baseline
    });
    expect(result.tag).toBe("Updated");
    if (result.tag !== "Updated") return;
    expect(result.baseline).toBe(init.baseline);
    expect(result.notices).toEqual([`UPD:mokun/a:a1→a2${CONTEXT_EPOCH_JOIN}UPD:mokun/b:b1→b2`]);
    expect(result.snapshot.values).toEqual({ "mokun/a": "a2", "mokun/b": "b2" });
  });

  it("unavailable with prior snapshot keeps stale value (no notice)", async () => {
    const a = stubSource({ key: "mokun/a", value: "live" });
    const registry = createContextSourceRegistry([a.source]);
    const init = await initializeContextEpoch(registry);
    expect(init.tag).toBe("Ready");
    if (init.tag !== "Ready") return;

    a.set(UNAVAILABLE);
    const result = await reconcileContextEpoch(registry, init.snapshot, {
      baseline: init.baseline
    });
    expect(result.tag).toBe("Unchanged");
    if (result.tag !== "Unchanged") return;
    expect(result.snapshot.values).toEqual({ "mokun/a": "live" });
  });

  it("serialize round-trip equality treats structurally equal objects as unchanged", async () => {
    const state = { day: "2026-08-07" };
    const source = defineContextSource<{ day: string }>({
      key: "mokun/date",
      load: () => ({ ...state }),
      serialize: (v) => ({ ...v }),
      deserialize: (json) => json as { day: string },
      renderBaseline: (v) => `Date: ${v.day}`,
      renderUpdate: (prev, cur) => `Date changed: ${prev.day}→${cur.day}`
    });
    const registry = createContextSourceRegistry([source as never]);
    const init = await initializeContextEpoch(registry);
    expect(init.tag).toBe("Ready");
    if (init.tag !== "Ready") return;
    const result = await reconcileContextEpoch(registry, init.snapshot, {
      baseline: init.baseline
    });
    expect(result.tag).toBe("Unchanged");
  });

  it("replace installs a new baseline when required sources load", async () => {
    const a = stubSource({ key: "mokun/a", value: "v1", required: true });
    const registry = createContextSourceRegistry([a.source]);
    const init = await initializeContextEpoch(registry);
    expect(init.tag).toBe("Ready");
    if (init.tag !== "Ready") return;

    a.set("v2");
    const result = await replaceContextEpoch(registry, init);
    expect(result.tag).toBe("ReplacementReady");
    if (result.tag !== "ReplacementReady") return;
    expect(result.baseline).toBe("BASE:mokun/a:v2");
    expect(result.snapshot.values).toEqual({ "mokun/a": "v2" });
  });

  it("replace blocks and keeps the prior epoch when required source is unavailable", async () => {
    const a = stubSource({ key: "mokun/a", value: "v1", required: true });
    const registry = createContextSourceRegistry([a.source]);
    const init = await initializeContextEpoch(registry);
    expect(init.tag).toBe("Ready");
    if (init.tag !== "Ready") return;

    a.set(UNAVAILABLE);
    const result = await replaceContextEpoch(registry, init);
    expect(result).toEqual({
      tag: "ReplacementBlocked",
      missingKeys: ["mokun/a"],
      baseline: init.baseline,
      snapshot: init.snapshot
    });
  });

  it("ordered keys are deterministic", () => {
    const registry = createContextSourceRegistry([
      stubSource({ key: "mokun/z", value: 1 }).source,
      stubSource({ key: "mokun/a", value: 2 }).source
    ]);
    expect(registry.keys()).toEqual(["mokun/z", "mokun/a"]);
  });
});
