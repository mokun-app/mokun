// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { normalizeWhiteboardSpec } from "../whiteboard/whiteboard-spec.js";
import type { WhiteboardSpec } from "../whiteboard/whiteboard-spec-types.js";
import { locate, moveItems } from "./commands.js";
import { insertItem } from "./commands-insert.js";
import type { EditorContext } from "./context.js";
import type { SaveResult, WhiteboardHost } from "./host.js";
import { Persistence } from "./persistence.js";
import { EditorStore, initialState } from "./state.js";

function board(): WhiteboardSpec {
  return normalizeWhiteboardSpec({
    title: "Save",
    elements: [{ id: "a", sticky: "A", x: 0, y: 0, w: 100, h: 100 }]
  }).spec;
}

function setup(save: (spec: WhiteboardSpec) => Promise<SaveResult>) {
  const store = new EditorStore(initialState(board(), { revision: "r1" }));
  const host = {
    kind: "mokun",
    savedLabel: "",
    canSendToChat: false,
    save: vi.fn(save),
    exportFile: vi.fn()
  } as unknown as WhiteboardHost;
  const lifetime = new AbortController();
  const persistence = new Persistence({ store, host } as unknown as EditorContext, lifetime.signal);
  return { store, host, lifetime, persistence };
}

describe("Persistence lifetime", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("a pending autosave, retry, or tab-hide never saves after the editor is gone", async () => {
    const { store, host, lifetime } = setup(async () => ({ ok: false, error: "offline" }));
    store.commit(moveItems(store.state.spec, ["a"], 10, 0));
    lifetime.abort();
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    Reflect.deleteProperty(document, "visibilityState");
    await vi.advanceTimersByTimeAsync(20_000);
    expect(host.save).not.toHaveBeenCalled();
  });

  it("a save in flight at destroy ends there: no merge into the dead editor, no second save", async () => {
    const theirs = insertItem(board(), { kind: "sticky", at: { x: 400, y: 0 }, text: "mokun" });
    let answer: (result: SaveResult) => void = () => undefined;
    const { store, host, persistence } = setup(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        })
    );
    store.commit(moveItems(store.state.spec, ["a"], 10, 0));
    const saving = persistence.saveNow();
    persistence.dispose();
    answer({ ok: false, conflict: true, spec: theirs.spec, revision: "r2" });
    await saving;
    await vi.advanceTimersByTimeAsync(20_000);
    expect(host.save).toHaveBeenCalledTimes(1);
    expect(locate(store.state.spec, theirs.id)).toBeUndefined();
    expect(store.state.baseRevision).toBe("r1");
  });
});
