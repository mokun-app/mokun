import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: mocks.invoke }));

import {
  pickDesignSource,
  prepareDesignSystemSetupFromGrants,
  saveArtifactExport
} from "./design-bridge.js";

beforeEach(() => mocks.invoke.mockReset());

describe("saveArtifactExport", () => {
  it("returns where the file was saved and hands the runtime's note to the caller", async () => {
    mocks.invoke.mockResolvedValue({
      path: "/Users/me/deck.pptx",
      note: "image-only-slides=2",
      noteText: "Folie%202%20%C2%B7%20Bild"
    });
    const notes: string[] = [];
    const saved = await saveArtifactExport("c1", "s1", "artifacts/d/d.html", "pptx", {
      onNote: (note) => notes.push(note)
    });
    expect(saved).toBe("/Users/me/deck.pptx");
    expect(notes).toEqual(["Folie 2 · Bild"]);
    expect(mocks.invoke).toHaveBeenCalledWith("save_artifact_export", {
      connectionId: "c1",
      sessionId: "s1",
      relativePath: "artifacts/d/d.html",
      format: "pptx"
    });
  });

  it("calls nobody without a note, and resolves null for a cancelled dialog", async () => {
    const onNote = vi.fn();
    // An older runtime sends the facts but no sentence: nothing is added.
    mocks.invoke.mockResolvedValueOnce({ path: "/x/a.pdf", note: "image-only-slides=2" });
    expect(await saveArtifactExport("c", "s", "artifacts/a/a.html", "pdf", { onNote })).toBe(
      "/x/a.pdf"
    );
    mocks.invoke.mockResolvedValueOnce(null);
    expect(await saveArtifactExport("c", "s", "artifacts/a/a.html", "pdf", { onNote })).toBeNull();
    expect(onNote).not.toHaveBeenCalled();
  });
});

describe("prepareDesignSystemSetupFromGrants", () => {
  it("keeps the reason of a refused action", async () => {
    mocks.invoke.mockResolvedValue({
      id: "r",
      error: { code: 404, message: "Unknown action: x", reason: "unknown_action" }
    });
    expect(await prepareDesignSystemSetupFromGrants("c1", { name: "Acme" }, [])).toEqual({
      success: false,
      error: "Unknown action: x",
      reason: "unknown_action"
    });
  });

  it("passes the website addresses on beside the repository links", async () => {
    mocks.invoke.mockResolvedValue({ result: { success: true, project: { id: "p1" } } });
    await prepareDesignSystemSetupFromGrants(
      "c1",
      { name: "Acme", githubUrls: ["https://github.com/acme/ui"], urls: ["https://acme.example/"] },
      [
        { grantId: "g1", name: "brand.fig", kind: "fig" },
        { grantId: "g2", name: "brand.potx", kind: "office" }
      ]
    );
    expect(mocks.invoke).toHaveBeenCalledWith("prepare_design_system_setup_from_grants", {
      connectionId: "c1",
      name: "Acme",
      githubUrls: ["https://github.com/acme/ui"],
      urls: ["https://acme.example/"],
      folderGrants: [],
      figGrants: ["g1"],
      officeGrants: ["g2"],
      assetGrants: []
    });
  });

  it("picks a PowerPoint template through the native picker, .pptx and .potx only", async () => {
    mocks.invoke.mockResolvedValue({ grantId: "g9", name: "brand.potx" });
    expect(await pickDesignSource("office")).toEqual({
      grantId: "g9",
      name: "brand.potx",
      kind: "office"
    });
    expect(mocks.invoke).toHaveBeenCalledWith("show_file_picker", {
      options: {
        title: "Choose a PowerPoint template (.pptx, .potx)",
        extensions: ["pptx", "potx"],
        purpose: "designSource"
      }
    });
  });
});
