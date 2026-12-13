import { describe, expect, it } from "vitest";
import {
  artifactKindLabel,
  artifactKindOf,
  artifactKindTint,
  artifactSizeLabel
} from "./artifact-kind.js";

describe("artifactKindOf", () => {
  it("matches the Swift InspectorArtifact kind classes", () => {
    expect(artifactKindOf("/ws/uploads/Umsatzanzeige_2026.csv")).toBe("spreadsheet");
    expect(artifactKindOf("screenshot.png")).toBe("image");
    expect(artifactKindOf("report.pdf")).toBe("pdf");
    expect(artifactKindOf("page.html")).toBe("html");
    expect(artifactKindOf("notes.txt")).toBe("text");
    expect(artifactKindOf("src/renderer.swift")).toBe("code");
    expect(artifactKindOf("deck.pptx")).toBe("presentation");
    expect(artifactKindOf("doc.docx")).toBe("document");
    expect(artifactKindOf("bundle.zip")).toBe("archive");
    expect(artifactKindOf("voice.m4a")).toBe("audio");
    expect(artifactKindOf("clip.mov")).toBe("video");
    expect(artifactKindOf("export.json")).toBe("data");
    expect(artifactKindOf("unknown.xyz")).toBe("unknown");
    expect(artifactKindOf("no-extension")).toBe("unknown");
    expect(artifactKindOf(".hidden")).toBe("unknown");
  });

  it("labels kinds exactly like Swift", () => {
    expect(artifactKindLabel("spreadsheet")).toBe("Spreadsheet");
    expect(artifactKindLabel("unknown")).toBe("File");
  });
});

describe("artifactSizeLabel", () => {
  it("mirrors ByteCountFormatter .file style", () => {
    expect(artifactSizeLabel(340_000)).toBe("332 KB");
    expect(artifactSizeLabel(512)).toBe("512 bytes");
    expect(artifactSizeLabel(5 * 1024 * 1024)).toBe("5 MB");
    expect(artifactSizeLabel(0)).toBe("Unknown");
  });
});

describe("artifact tiles", () => {
  it("tints each kind family like Swift Kind.tileTint", () => {
    expect(artifactKindTint("html")).toBe("accent");
    expect(artifactKindTint("pdf")).toBe("red");
    expect(artifactKindTint("video")).toBe("purple");
    expect(artifactKindTint("data")).toBe("green");
    expect(artifactKindTint("text")).toBe("blue");
    expect(artifactKindTint("code")).toBe("teal");
    expect(artifactKindTint("unknown")).toBe("gray");
  });
});
