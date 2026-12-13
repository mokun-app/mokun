// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { designTargetKey, useActionTarget, useTargetLine } from "./design-action-target.js";

describe("design action target", () => {
  it("names the project, chat, page and version as one key", () => {
    const base = { projectId: "p1", sessionId: "s1", ref: "artifacts/a/a.html", version: null };
    expect(designTargetKey(base)).toBe(designTargetKey({ ...base }));
    for (const change of [
      { projectId: "p2" },
      { sessionId: "s2" },
      { ref: "artifacts/a/b.html" },
      { version: "run-1" }
    ]) {
      expect(designTargetKey({ ...base, ...change })).not.toBe(designTargetKey(base));
    }
    expect(designTargetKey({ sessionId: "a,b" })).not.toBe(
      designTargetKey({ sessionId: "a", ref: "b" })
    );
  });

  it("tells an action whether its target is still the one on screen", () => {
    const hook = renderHook((props: { key: string }) => useActionTarget(props.key), {
      initialProps: { key: "page-a" }
    });
    const guard = hook.result.current();
    expect(guard.current()).toBe(true);
    hook.rerender({ key: "page-b" });
    expect(guard.current()).toBe(false);
    expect(hook.result.current().current(), "a new action starts on the new target").toBe(true);
    hook.rerender({ key: "page-a" });
    expect(guard.current(), "back on the target it began on").toBe(true);
  });

  it("shows a line only where it belongs", () => {
    const hook = renderHook((props: { key: string }) => useTargetLine(props.key), {
      initialProps: { key: "page-a" }
    });
    const begun = renderHook((props: { key: string }) => useActionTarget(props.key), {
      initialProps: { key: "page-a" }
    });
    const guard = begun.result.current();
    act(() => hook.result.current.set("Disk full"));
    expect(hook.result.current.text).toBe("Disk full");
    hook.rerender({ key: "page-b" });
    expect(hook.result.current.text).toBeNull();
    // An answer for the page the user left lands under that page, invisible here.
    act(() => hook.result.current.set("Late failure", guard));
    expect(hook.result.current.text).toBeNull();
    hook.rerender({ key: "page-a" });
    expect(hook.result.current.text).toBe("Late failure");
    act(() => hook.result.current.set(null));
    expect(hook.result.current.text).toBeNull();
  });

  it("clears a guarded line only for the target it belongs to", () => {
    const hook = renderHook((props: { key: string }) => useTargetLine(props.key), {
      initialProps: { key: "page-a" }
    });
    const begun = renderHook((props: { key: string }) => useActionTarget(props.key), {
      initialProps: { key: "page-a" }
    });
    const guardA = begun.result.current();
    hook.rerender({ key: "page-b" });
    begun.rerender({ key: "page-b" });
    act(() => hook.result.current.set("Page B failed"));
    // A success on the page the user left must not wipe the line page B owns.
    act(() => hook.result.current.set(null, guardA));
    expect(hook.result.current.text).toBe("Page B failed");
    act(() => hook.result.current.set(null, begun.result.current()));
    expect(hook.result.current.text).toBeNull();
  });
});
