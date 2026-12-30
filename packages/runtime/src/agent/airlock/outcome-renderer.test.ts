import { describe, expect, it } from "vitest";
import {
  adaptLegacyToolOutcome,
  presentToolOutcome,
  replacedExistingFile
} from "./compatibility-shim.js";
import { renderHarnessAnswer, renderModelContent } from "./outcome-renderer.js";
import type { AirlockInputReport } from "./types.js";

const INPUT: AirlockInputReport = { rawArguments: "{}", validationErrors: [], normalizations: [] };

describe("renderHarnessAnswer", () => {
  it("writes status, code and typed fields as one head, the instruction below it", () => {
    const text = renderHarnessAnswer({
      status: "not_run",
      code: "repeated_call",
      fields: { count: 3, paths: "docs/a b.md" },
      body: "Previous result: ok"
    });
    expect(text).toBe(
      '[TOOL OUTCOME] status=not_run code=repeated_call count=3 paths="docs/a b.md"\nPrevious result: ok'
    );
  });

  it("writes a bare head when there is no body", () => {
    expect(renderHarnessAnswer({ status: "not_run", code: "repeated_call" })).toBe(
      "[TOOL OUTCOME] status=not_run code=repeated_call"
    );
  });
});

describe("typed outcome notes and codes", () => {
  it("renders the host upgrade of a create from the result's typed field", () => {
    const raw = JSON.stringify({ success: true, path: "a.txt", host_upgrade: "create_overwrite" });
    const outcome = adaptLegacyToolOutcome("workspace_create", {}, raw, []);
    expect(outcome.status).toBe("ok");
    const text = renderModelContent(raw, outcome, INPUT, "compact");
    expect(text).toContain(
      '[TOOL OUTCOME] status=ok note=host_upgrade from="create" to="overwrite"'
    );
    expect(text).toContain("full-file overwrite");
    expect(text).not.toContain("[UPGRADED");
  });

  it("hands the notes of a call on to the clients' side of the outcome", () => {
    const raw = JSON.stringify({ success: true, path: "a.txt", host_upgrade: "create_overwrite" });
    const presented = presentToolOutcome(adaptLegacyToolOutcome("workspace_create", {}, raw, []));
    expect(replacedExistingFile(presented)).toBe(true);
    const plain = adaptLegacyToolOutcome("workspace_create", {}, '{"success":true}', []);
    expect(presentToolOutcome(plain)).toEqual({ status: "ok" });
    expect(replacedExistingFile(undefined)).toBe(false);
  });

  it("leaves a plain create byte-identical", () => {
    const raw = JSON.stringify({ success: true, path: "a.txt" });
    const outcome = adaptLegacyToolOutcome("workspace_create", {}, raw, []);
    expect(renderModelContent(raw, outcome, INPUT, "compact")).toBe(raw);
  });

  it("carries a declared error_code into the error envelope", () => {
    const raw = JSON.stringify({ success: false, error_code: "pattern_shape", error: "bad" });
    const outcome = adaptLegacyToolOutcome("workspace_search_structural", {}, raw, []);
    expect(outcome.status === "error" && outcome.error.code).toBe("pattern_shape");
    expect(renderModelContent(raw, outcome, INPUT, "compact")).toContain("code=pattern_shape");
  });
});

describe("path_redirected note", () => {
  const cases = [
    { via: "artifacts", to: "artifacts/deck/index.html", says: "must live under `artifacts/`" },
    { via: "working-folder", to: "notes/a.md", says: "this chat's working folder" },
    { via: "project-library", to: "library/a.md", says: "kept in the project" }
  ] as const;

  for (const { via, to, says } of cases) {
    it(`renders the typed redirect (${via}) from the result's field`, () => {
      const raw = JSON.stringify({
        success: true,
        path: to,
        path_redirected: { from: "deck/index.html", to, via }
      });
      const outcome = adaptLegacyToolOutcome("workspace_create", {}, raw, []);
      const text = renderModelContent(raw, outcome, INPUT, "compact");
      expect(text).toContain(
        `[TOOL OUTCOME] status=ok note=path_redirected from="deck/index.html" to="${to}" via="${via}"`
      );
      expect(text).toContain(says);
      expect(text).not.toContain("[CHAT DELIVERABLE REDIRECT]");
    });
  }

  it("ignores a malformed redirect field", () => {
    const raw = JSON.stringify({ success: true, path: "a", path_redirected: { from: "a" } });
    const outcome = adaptLegacyToolOutcome("workspace_create", {}, raw, []);
    expect(renderModelContent(raw, outcome, INPUT, "compact")).toBe(raw);
  });
});
