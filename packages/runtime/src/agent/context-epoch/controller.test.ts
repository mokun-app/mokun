import { describe, expect, it, vi } from "vitest";
import {
  CONTEXT_EPOCH_PERSIST_SCHEMA_VERSION,
  UNAVAILABLE,
  createContextSourceRegistry,
  defineContextSource
} from "./index.js";
import { createContextEpochController } from "./controller.js";

function mockSink() {
  const notices: string[] = [];
  return {
    notices,
    addSystemNoticeOnce(content: string): boolean {
      if (notices.includes(content)) return false;
      notices.push(content);
      return true;
    }
  };
}

describe("ContextEpochController", () => {
  it("ensureInitialized installs empty baseline for an empty registry", async () => {
    const controller = createContextEpochController(createContextSourceRegistry(), () => "e1");
    const result = await controller.ensureInitialized();
    expect(result.tag).toBe("Unchanged");
    expect(controller.isInitialized()).toBe(true);
    expect(controller.getEpochId()).toBe("e1");
    expect(controller.getBaseline()).toBe("");
    expect(controller.getAmbientBaselineSections()).toBe("");
  });

  it("admit unchanged → no history append", async () => {
    const value = "v1";
    const source = defineContextSource({
      key: "mokun/stub",
      load: () => value,
      renderBaseline: (v) => `BASE:${v}`,
      renderUpdate: (p, c) => `UPD:${p}→${c}`
    });
    const controller = createContextEpochController(
      createContextSourceRegistry([source]),
      () => "e1"
    );
    const sink = mockSink();
    await controller.admitAtBoundary(sink);
    expect(sink.notices).toEqual([]);
    await controller.admitAtBoundary(sink);
    expect(sink.notices).toEqual([]);
    expect(controller.getBaseline()).toBe("BASE:v1");
  });

  it("admit change → exactly one notice; baseline stays mid-epoch", async () => {
    let value = "v1";
    const source = defineContextSource({
      key: "mokun/stub",
      load: () => value,
      renderBaseline: (v) => `BASE:${v}`,
      renderUpdate: (p, c) => `UPD:${p}→${c}`
    });
    const controller = createContextEpochController(
      createContextSourceRegistry([source]),
      () => "e1"
    );
    const sink = mockSink();
    await controller.admitAtBoundary(sink);
    value = "v2";
    const updated = await controller.admitAtBoundary(sink);
    expect(updated.tag).toBe("Updated");
    expect(sink.notices).toEqual(["UPD:v1→v2"]);
    expect(controller.getBaseline()).toBe("BASE:v1");
  });

  it("two sources changing → one combined notice", async () => {
    let a = "a1";
    let b = "b1";
    const sourceA = defineContextSource({
      key: "mokun/a",
      load: () => a,
      renderBaseline: (v) => `A:${v}`,
      renderUpdate: (p, c) => `A:${p}→${c}`
    });
    const sourceB = defineContextSource({
      key: "mokun/b",
      load: () => b,
      renderBaseline: (v) => `B:${v}`,
      renderUpdate: (p, c) => `B:${p}→${c}`
    });
    const controller = createContextEpochController(
      createContextSourceRegistry([sourceA, sourceB]),
      () => "e1"
    );
    const sink = mockSink();
    await controller.admitAtBoundary(sink);
    a = "a2";
    b = "b2";
    await controller.admitAtBoundary(sink);
    expect(sink.notices).toHaveLength(1);
    expect(sink.notices[0]).toBe("A:a1→a2\n\nB:b1→b2");
  });

  it("requestEpochReplace installs new baseline without a redundant notice", async () => {
    let value = "v1";
    let epochSeq = 0;
    const source = defineContextSource({
      key: "mokun/stub",
      required: true,
      load: () => value,
      renderBaseline: (v) => `BASE:${v}`,
      renderUpdate: (p, c) => `UPD:${p}→${c}`
    });
    const controller = createContextEpochController(
      createContextSourceRegistry([source]),
      () => `e${++epochSeq}`
    );
    const sink = mockSink();
    await controller.admitAtBoundary(sink);
    expect(controller.getEpochId()).toBe("e1");
    value = "v2";
    controller.requestEpochReplace();
    const result = await controller.admitAtBoundary(sink);
    expect(result.tag).toBe("ReplacementReady");
    expect(controller.getEpochId()).toBe("e2");
    expect(controller.getBaseline()).toBe("BASE:v2");
    expect(sink.notices).toEqual([]);
  });

  it("ReplacementBlocked keeps prior epoch when required source is unavailable", async () => {
    let value: string | typeof UNAVAILABLE = "v1";
    const source = defineContextSource({
      key: "mokun/stub",
      required: true,
      load: () => value,
      renderBaseline: (v) => `BASE:${v}`,
      renderUpdate: (p, c) => `UPD:${p}→${c}`
    });
    const controller = createContextEpochController(
      createContextSourceRegistry([source]),
      () => "e1"
    );
    const sink = mockSink();
    await controller.admitAtBoundary(sink);
    value = UNAVAILABLE;
    controller.requestEpochReplace();
    const result = await controller.admitAtBoundary(sink);
    expect(result.tag).toBe("ReplacementBlocked");
    expect(controller.getBaseline()).toBe("BASE:v1");
    expect(sink.notices).toEqual([]);
  });

  it("does not plant canaries — sink receives raw notice text only", async () => {
    let value = "v1";
    const source = defineContextSource({
      key: "mokun/stub",
      load: () => value,
      renderBaseline: (v) => `BASE:${v}`,
      renderUpdate: (_p, c) => `NOTICE:${c}`
    });
    const controller = createContextEpochController(
      createContextSourceRegistry([source]),
      () => "e1"
    );
    const add = vi.fn().mockReturnValue(true);
    await controller.admitAtBoundary({ addSystemNoticeOnce: add });
    value = "v2";
    await controller.admitAtBoundary({ addSystemNoticeOnce: add });
    expect(add).toHaveBeenCalledTimes(1);
    expect(add).toHaveBeenCalledWith("NOTICE:v2", { latestOnly: true, origin: "session_context" });
    expect(String(add.mock.calls[0]![0])).not.toMatch(/mokun-cx:/);
  });

  it("persist + hydrate round-trip skips duplicate notices when sources match", async () => {
    const value = "v1";
    const source = defineContextSource({
      key: "mokun/stub",
      load: () => value,
      renderBaseline: (v) => `BASE:${v}`,
      renderUpdate: (p, c) => `UPD:${p}→${c}`
    });
    const controller = createContextEpochController(
      createContextSourceRegistry([source]),
      () => "e1"
    );
    const sink = mockSink();
    await controller.admitAtBoundary(sink);
    const persisted = controller.toPersistedState();
    expect(persisted?.schemaVersion).toBe(CONTEXT_EPOCH_PERSIST_SCHEMA_VERSION);
    expect(persisted?.epochId).toBe("e1");
    expect(persisted?.baseline).toBe("BASE:v1");

    const restored = createContextEpochController(
      createContextSourceRegistry([source]),
      () => "e2"
    );
    expect(restored.hydrateFromPersisted(persisted)).toBe(true);
    expect(restored.getEpochId()).toBe("e1");
    expect(restored.getBaseline()).toBe("BASE:v1");
    await restored.admitAtBoundary(sink);
    expect(sink.notices).toEqual([]);
  });

  it("replacePending consumed during compaction refresh leaves next admitAtBoundary unchanged (P5)", async () => {
    let value = "v1";
    const source = defineContextSource({
      key: "mokun/stub",
      load: () => value,
      renderBaseline: (v) => `BASE:${v}`,
      renderUpdate: (p, c) => `UPD:${p}→${c}`
    });
    const controller = createContextEpochController(
      createContextSourceRegistry([source]),
      () => "e-fresh"
    );
    const sink = mockSink();

    // Initial admit installs the epoch.
    await controller.admitAtBoundary(sink);
    expect(controller.isInitialized()).toBe(true);
    expect(controller.getBaseline()).toBe("BASE:v1");

    // Compaction fires requestEpochReplace.
    value = "v2";
    controller.requestEpochReplace();

    // The compaction tool refresh (COMPACTION_SURFACE_PRUNE_REASON) calls
    // admitAtBoundary to consume the replace BEFORE building the system prompt.
    // This is the P5 coalesce: one assembly, one re-prefill.
    const replaced = await controller.admitAtBoundary(sink);
    expect(replaced.tag).toBe("ReplacementReady");
    expect(controller.getBaseline()).toBe("BASE:v2");

    // Next submit's admitAtBoundary must be a no-op — replacePending was
    // already consumed. Without P5, this would return ReplacementReady again
    // and change the system prompt → second KV re-prefill.
    const nextSubmit = await controller.admitAtBoundary(sink);
    expect(nextSubmit.tag).not.toBe("ReplacementReady");
    // Baseline is still fresh from the replace, no divergence.
    expect(controller.getBaseline()).toBe("BASE:v2");
  });

  /** One baseline source, one shared history source and one that belongs to the chat. */
  function threePlacements(values: { day: string; folder: string }) {
    const source = (key: string, placement: "baseline" | "history" | "chat", load: () => string) =>
      defineContextSource({
        key,
        placement,
        load,
        renderBaseline: (value) => `${key} ${value}`,
        renderUpdate: (_previous, value) => `${key} now ${value}`
      });
    return createContextSourceRegistry([
      source("env", "baseline", () => "E"),
      source("folder", "chat", () => values.folder),
      source("day", "history", () => values.day)
    ]);
  }

  it("tells what belongs to one chat in a notice of its own, after the shared one", async () => {
    const values = { day: "Monday", folder: "/chats/a" };
    const controller = createContextEpochController(threePlacements(values), () => "e1");
    const sink = mockSink();
    await controller.admitAtBoundary(sink);
    expect(controller.getBaseline()).toBe("env E");
    expect(sink.notices).toEqual(["day Monday", "folder /chats/a"]);
    values.folder = "/chats/b";
    await controller.admitAtBoundary(sink);
    expect(sink.notices.slice(2)).toEqual(["folder now /chats/b"]);
  });

  it("opens a stored conversation with the same notices and tells only what changed", async () => {
    const values = { day: "Monday", folder: "/chats/a" };
    const registry = threePlacements(values);
    const before = createContextEpochController(registry, () => "e1");
    await before.admitAtBoundary(mockSink());
    values.day = "Tuesday";
    await before.admitAtBoundary(mockSink());
    const persisted = before.toPersistedState();
    expect(Object.keys(persisted!.snapshot.values)).toEqual(["env"]);

    const after = createContextEpochController(registry, () => "e2");
    expect(after.hydrateFromPersisted(JSON.parse(JSON.stringify(persisted)))).toBe(true);
    expect(after.getEpochId()).toBe("e1");
    const opening = ["day Monday", "folder /chats/a"];
    expect(after.getOpeningNotices()).toEqual(opening);
    const history = mockSink();
    history.notices.push(...after.getOpeningNotices());
    await after.admitAtBoundary(history);
    expect(history.notices).toEqual([...opening, "day now Tuesday"]);
    expect(after.toPersistedState()?.opening).toEqual(persisted!.opening);
  });

  it("tells every history value of a conversation stored without its opening", async () => {
    const registry = threePlacements({ day: "Monday", folder: "/chats/a" });
    const before = createContextEpochController(registry, () => "e1");
    await before.admitAtBoundary(mockSink());
    const { opening: _, ...stored } = before.toPersistedState()!;
    const after = createContextEpochController(registry, () => "e2");
    expect(after.hydrateFromPersisted({ ...stored, opening: "?" })).toBe(false);
    expect(after.hydrateFromPersisted(stored)).toBe(true);
    const sink = mockSink();
    await after.admitAtBoundary(sink);
    expect(sink.notices).toEqual(["day Monday", "folder /chats/a"]);
  });

  it("tells them again with a replaced epoch and after a cut, on the same boundary", async () => {
    const controller = createContextEpochController(
      threePlacements({ day: "Monday", folder: "/chats/a" }),
      () => "e1"
    );
    await controller.admitAtBoundary(mockSink());

    controller.requestEpochReplace();
    const replaced = mockSink();
    expect((await controller.admitAtBoundary(replaced)).tag).toBe("ReplacementReady");
    expect(replaced.notices).toEqual(["day Monday", "folder /chats/a"]);

    controller.restateHistoryValues();
    const add = vi.fn().mockReturnValue(true);
    await controller.admitAtBoundary({ addSystemNoticeOnce: add });
    // The cut may have kept a notice: one still in history verbatim is no news.
    expect(add.mock.calls).toEqual([
      ["day Monday", { latestOnly: false, origin: "session_context" }],
      ["folder /chats/a", { latestOnly: false, origin: "session_context" }]
    ]);
    await controller.admitAtBoundary({ addSystemNoticeOnce: add });
    expect(add).toHaveBeenCalledTimes(2);
  });

  it("empty baseline with snapshot forces ReplacementReady on next admit", async () => {
    const value = "live";
    const source = defineContextSource({
      key: "mokun/stub",
      load: () => value,
      renderBaseline: (v) => `BASE:${v}`,
      renderUpdate: (p, c) => `UPD:${p}→${c}`
    });
    const controller = createContextEpochController(
      createContextSourceRegistry([source]),
      () => "e-new"
    );
    expect(
      controller.hydrateFromPersisted({
        schemaVersion: CONTEXT_EPOCH_PERSIST_SCHEMA_VERSION,
        epochId: "e-old",
        baseline: "",
        snapshot: { values: { "mokun/stub": "stale" } }
      })
    ).toBe(true);
    const sink = mockSink();
    const result = await controller.admitAtBoundary(sink);
    expect(result.tag).toBe("ReplacementReady");
    expect(controller.getBaseline()).toBe("BASE:live");
    expect(sink.notices).toEqual([]);
  });
});
