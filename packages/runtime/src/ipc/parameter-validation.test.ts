import { describe, expect, it } from "vitest";

import { MAX_PREVIEW_IMAGES } from "./document-preview.js";
import * as protocol from "./protocol.js";
import { IPC_PARAM_SHAPES } from "./param-shapes/index.js";
import { assertIpcMethodParams, normalizeIpcParams } from "./parameter-validation.js";

describe("assertIpcMethodParams", () => {
  it("lets the Canvas ask for a window of document pages, never more than the cap", () => {
    const pages = (n: number) => Array.from({ length: n }, (_, i) => i + 1);
    expect(() =>
      assertIpcMethodParams("renderDocumentPreview", { path: "a.pdf", images: pages(4) })
    ).not.toThrow();
    expect(() =>
      assertIpcMethodParams("renderDocumentPreview", {
        path: "a.pdf",
        images: pages(MAX_PREVIEW_IMAGES + 1)
      })
    ).toThrow(`up to ${MAX_PREVIEW_IMAGES} page numbers`);
  });

  it("bounds what one agent request may carry", () => {
    const long = (n: number) => "x".repeat(n);
    expect(() =>
      assertIpcMethodParams("runAgent", { name: "a", extraText: "hello" })
    ).not.toThrow();
    expect(() => assertIpcMethodParams("runAgent", { name: "a", extraText: long(20_001) })).toThrow(
      /too long/
    );
    expect(() => assertIpcMethodParams("draftAgent", { text: long(20_001) })).toThrow(/too long/);
    expect(() =>
      assertIpcMethodParams("describeAgentGrants", { grants: Array(201).fill("WebSearch") })
    ).toThrow(/at most 200/);
    expect(() =>
      assertIpcMethodParams("saveAgent", {
        scope: "user",
        definition: { grants: [long(513)] }
      })
    ).toThrow(/too long/);
    expect(() =>
      assertIpcMethodParams("listScheduledWorkspaces", { paths: Array(201).fill("/a") })
    ).toThrow(/at most 200/);
    expect(() => assertIpcMethodParams("listAgentInbox", { filter: "all", limit: 100000 })).toThrow(
      /limit/
    );
  });

  it("accepts catalog and custom-slot providers for setModel, refuses any other id", () => {
    for (const provider of [undefined, "", "anthropic", "lmstudio", "custom", "custom:lab"]) {
      expect(() => assertIpcMethodParams("setModel", { model: "m", provider })).not.toThrow();
    }
    for (const provider of ["nope", "__proto__", "constructor", 7, null]) {
      expect(() => assertIpcMethodParams("setModel", { model: "m", provider })).toThrow(
        "not a known provider"
      );
    }
  });

  it("types the design view and a multi-selection", () => {
    expect(() =>
      assertIpcMethodParams("admitDesignElementReference", {
        ref: "a.html",
        elements: [{ tag: "div" }],
        view: { slide: { index: 0 } }
      })
    ).not.toThrow();
    for (const bad of [{ elements: "div" }, { view: "slide 4" }, { view: [] }]) {
      expect(() =>
        assertIpcMethodParams("admitDesignElementReference", { ref: "a.html", ...bad })
      ).toThrow("admitDesignElementReference");
    }
    expect(() =>
      assertIpcMethodParams("requestDesignAction", {
        kind: "improve",
        ref: "a.html",
        view: { device: { name: "Pixel 8" } }
      })
    ).not.toThrow();
    expect(() =>
      assertIpcMethodParams("requestDesignAction", { kind: "improve", ref: "a.html", view: 3 })
    ).toThrow("requestDesignAction");
  });

  it("accepts well-formed params for the audited methods", () => {
    expect(() => assertIpcMethodParams("attach", { path: "/a.png" })).not.toThrow();
    expect(() =>
      assertIpcMethodParams("installSkill", { path: "/p", scope: "global" })
    ).not.toThrow();
    expect(() =>
      assertIpcMethodParams("readSkillFile", { id: "s", relativePath: "a.md" })
    ).not.toThrow();
    expect(() => assertIpcMethodParams("exportSkill", { id: "s" })).not.toThrow();
    expect(() =>
      assertIpcMethodParams("installFromRegistry", {
        namespace: "n",
        slug: "s",
        acknowledgedRisks: true
      })
    ).not.toThrow();
    expect(() => assertIpcMethodParams("listMemories", undefined)).not.toThrow();
    expect(() =>
      assertIpcMethodParams("listMemories", { maxResults: 5, search: "x" })
    ).not.toThrow();
    expect(() => assertIpcMethodParams("deleteMemory", { id: "m", hard: false })).not.toThrow();
    expect(() => assertIpcMethodParams("deleteProject", { workspaceRoot: "/w" })).not.toThrow();
    expect(() =>
      assertIpcMethodParams("setSessionArchived", { id: "s", archived: false })
    ).not.toThrow();
    expect(() =>
      assertIpcMethodParams("setSessionPinned", { id: "s", pinned: true })
    ).not.toThrow();
    expect(() => assertIpcMethodParams("unvalidatedMethod", 42)).not.toThrow();
    expect(() => assertIpcMethodParams("openRepoInDesign", undefined)).not.toThrow();
    expect(() =>
      assertIpcMethodParams("openRepoInDesign", { seedPage: "a.html", outputType: "deck" })
    ).not.toThrow();
  });

  it("refuses malformed params with a message naming the method", () => {
    expect(() => assertIpcMethodParams("attach", { path: "/a", data: "x" })).toThrow(/exactly one/);
    expect(() => assertIpcMethodParams("attach", { path: "/a", filename: 3 })).toThrow(/filename/);
    expect(() => assertIpcMethodParams("attach", "x")).toThrow(/must be an object/);
    expect(() => assertIpcMethodParams("installSkill", { path: "/p", scope: "all" })).toThrow(
      /scope/
    );
    expect(() => assertIpcMethodParams("getSkill", {})).toThrow(/requires id/);
    expect(() => assertIpcMethodParams("readSkillFile", { id: "s" })).toThrow(/relativePath/);
    expect(() => assertIpcMethodParams("exportSkill", { id: "s", destinationPath: "" })).toThrow(
      /destinationPath/
    );
    expect(() =>
      assertIpcMethodParams("installFromRegistry", { namespace: "n", slug: "s" })
    ).toThrow(/acknowledgedRisks/);
    expect(() => assertIpcMethodParams("listMemories", { workspaceHash: 1 })).toThrow(
      /workspaceHash/
    );
    expect(() => assertIpcMethodParams("listMemories", { search: 1 })).toThrow(/search/);
    expect(() => assertIpcMethodParams("listMemories", { maxResults: -1 })).toThrow(/maxResults/);
    expect(() => assertIpcMethodParams("deleteMemory", { id: "m", hard: "yes" })).toThrow(/hard/);
    expect(() => assertIpcMethodParams("deleteProject", {})).toThrow(/workspaceRoot/);
    expect(() => assertIpcMethodParams("setSessionArchived", { id: "s" })).toThrow(
      /requires archived/
    );
    expect(() => assertIpcMethodParams("setSessionPinned", { id: "", pinned: true })).toThrow(
      /id must be a non-empty string/
    );
    expect(() =>
      assertIpcMethodParams("deleteProject", { workspaceRoot: "/w", projectId: "" })
    ).toThrow(/projectId/);
    expect(() => assertIpcMethodParams("listWorkspaceFiles", { path: 3 })).toThrow(/path/);
    expect(() => assertIpcMethodParams("openRepoInDesign", { seedPage: 3 })).toThrow(/seedPage/);
    expect(() => assertIpcMethodParams("openRepoInDesign", { outputType: {} })).toThrow(
      /outputType/
    );
  });

  it("declares every routed method, and refuses absent or mistyped required params", () => {
    expect(() => assertIpcMethodParams("deleteSession", undefined)).toThrow(/must be an object/);
    expect(() => assertIpcMethodParams("deleteSession", {})).toThrow(/requires id/);
    expect(() => assertIpcMethodParams("switchSession", { id: 4 })).toThrow(/id must be a string/);
    expect(() => assertIpcMethodParams("updateSettings", {})).toThrow(/requires settings/);
    expect(() => assertIpcMethodParams("readWorkspaceFile", [])).toThrow(/must be an object/);
  });

  it("accepts absent params for methods whose keys are all optional, and extra keys", () => {
    expect(() => assertIpcMethodParams("getModels", undefined)).not.toThrow();
    expect(() => assertIpcMethodParams("getSettings", undefined)).not.toThrow();
    expect(() => assertIpcMethodParams("listSkills", { extra: 1 })).not.toThrow();
    expect(() => assertIpcMethodParams("getModels", { provider: null })).not.toThrow();
    expect(() =>
      assertIpcMethodParams("resolvePermission", { allowed: true, rememberRule: "x" })
    ).not.toThrow();
    expect(normalizeIpcParams("getModels", undefined)).toEqual({});
    expect(normalizeIpcParams("resetSettings", undefined)).toBeUndefined();
    expect(normalizeIpcParams("deleteSession", { id: "s" })).toEqual({ id: "s" });
  });

  it("has a param declaration for every method the processors route", () => {
    const routed = new Set<string>();
    for (const [name, value] of Object.entries(protocol)) {
      if (/^IPC_.*_METHODS$/.test(name) && value instanceof Set) {
        for (const method of value) routed.add(String(method));
      }
    }
    expect(routed.size).toBeGreaterThan(150);
    const undeclared = [...routed].filter((method) => !Object.hasOwn(IPC_PARAM_SHAPES, method));
    expect(undeclared).toEqual([]);
  });

  it("validates permission rule edits", () => {
    const ok = { layer: "user", rule: "Bash(npm test:*)", decision: "allow" };
    expect(() => assertIpcMethodParams("addPermissionRule", ok)).not.toThrow();
    expect(() => assertIpcMethodParams("removePermissionRule", ok)).not.toThrow();
    expect(() => assertIpcMethodParams("addPermissionRule", { ...ok, rule: "" })).toThrow(
      /must be a non-empty string/
    );
    expect(() => assertIpcMethodParams("addPermissionRule", { ...ok, layer: 3 })).toThrow(
      /must be a non-empty string/
    );
    expect(() =>
      assertIpcMethodParams("removePermissionRule", { ...ok, decision: "maybe" })
    ).toThrow(/allow or ask or deny/);
  });
});
