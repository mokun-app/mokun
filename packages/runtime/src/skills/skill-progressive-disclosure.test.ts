import { describe, expect, it } from "vitest";
import {
  AGENT_REFERENCE_READ_BYTES,
  appendProgressiveDisclosureHint,
  buildClampedSkillBodyPointer,
  clampSkillBodyToTokenBudget,
  createSkillProgressiveDisclosureState,
  defaultAgentSkillReadMaxBytes,
  isSkillDeliverableSourcePath,
  isSkillPackageReferencePath,
  isChatDeliverableSourcePath,
  noteSkillDeliverableWrite,
  noteSkillReferenceRead,
  isCodeMockupSourcePath
} from "./skill-progressive-disclosure.js";

describe("skill-progressive-disclosure", () => {
  it("classifies reference and skill_output deliverable paths", () => {
    expect(isSkillPackageReferencePath("reference/blocks.md")).toBe(true);
    expect(isSkillPackageReferencePath("scripts/build.py")).toBe(false);
    expect(isSkillDeliverableSourcePath("skill_output/_src_deck.html")).toBe(true);
    expect(isSkillDeliverableSourcePath("skill_output/tmp/scratch.html")).toBe(false);
    expect(isSkillDeliverableSourcePath("artifacts/page.html")).toBe(false);
  });

  it("soft-caps agent reference and router reads at 64KiB", () => {
    expect(defaultAgentSkillReadMaxBytes("reference/qa.md")).toBe(AGENT_REFERENCE_READ_BYTES);
    // The router is capped too: a clamped injection points the model back at
    // SKILL.md, and that file is oversized by definition.
    expect(defaultAgentSkillReadMaxBytes("SKILL.md")).toBe(AGENT_REFERENCE_READ_BYTES);
    expect(defaultAgentSkillReadMaxBytes("scripts/build.py")).toBeUndefined();
  });

  it("clamps an over-budget body and points at the rest of the file", () => {
    const body = Array.from({ length: 400 }, (_, i) => `line-${i}`).join("\n");
    expect(clampSkillBodyToTokenBudget(body, 100_000)).toBeNull();

    const clamped = clampSkillBodyToTokenBudget(body, 100);
    expect(clamped).not.toBeNull();
    expect(clamped!.shownBytes).toBeLessThan(clamped!.totalBytes);
    expect(body.startsWith(clamped!.text)).toBe(true);

    // Offset is relative to SKILL.md, so the frontmatter length is added in.
    const pointer = buildClampedSkillBodyPointer(clamped!, 120);
    expect(pointer).toContain(`offset_bytes=${120 + clamped!.shownBytes}`);

    // Unknown body offset must not invent one.
    expect(buildClampedSkillBodyPointer(clamped!)).not.toContain("offset_bytes=");
  });

  it("hints after more than two unique reference reads before a deliverable write", () => {
    let state = createSkillProgressiveDisclosureState();
    for (const path of ["reference/a.md", "reference/b.md"]) {
      const r = noteSkillReferenceRead(state, path, "chat");
      state = r.state;
      expect(r.hint).toBeNull();
    }
    const third = noteSkillReferenceRead(state, "reference/c.md", "chat");
    expect(third.hint).toMatch(
      /^\[STEER\] This call ran\. From here: you already read 3 skill reference files/
    );
    expect(third.hint).toContain("reference/a.md");
    expect(third.hint).not.toContain("PROGRESSIVE");
    expect(appendProgressiveDisclosureHint("body", third.hint)).toContain("body");
    expect(appendProgressiveDisclosureHint("body", third.hint)).toContain("[STEER]");
  });

  it("stops hinting after a skill_output deliverable write", () => {
    let state = createSkillProgressiveDisclosureState();
    for (const path of ["reference/a.md", "reference/b.md", "reference/c.md"]) {
      state = noteSkillReferenceRead(state, path, "chat").state;
    }
    state = noteSkillDeliverableWrite(state, "skill_output/_src_x.html");
    const after = noteSkillReferenceRead(state, "reference/d.md", "chat");
    expect(after.hint).toBeNull();
  });

  it("stops hinting after a chat artifact page is written", () => {
    expect(isChatDeliverableSourcePath("artifacts/launch/index.html")).toBe(true);
    expect(isChatDeliverableSourcePath("artifacts/launch/tokens.css")).toBe(false);
    let state = createSkillProgressiveDisclosureState();
    for (const path of ["reference/a.md", "reference/b.md", "reference/c.md"]) {
      state = noteSkillReferenceRead(state, path, "chat").state;
    }
    state = noteSkillDeliverableWrite(state, "artifacts/launch/index.html");
    expect(noteSkillReferenceRead(state, "reference/d.md", "chat").hint).toBeNull();
  });

  it("does not double-count the same reference path", () => {
    let state = createSkillProgressiveDisclosureState();
    state = noteSkillReferenceRead(state, "reference/a.md", "chat").state;
    state = noteSkillReferenceRead(state, "reference/a.md", "chat").state;
    state = noteSkillReferenceRead(state, "reference/b.md", "chat").state;
    const thirdUnique = noteSkillReferenceRead(state, "reference/c.md", "chat");
    expect(thirdUnique.state.referenceReads).toEqual([
      "reference/a.md",
      "reference/b.md",
      "reference/c.md"
    ]);
    expect(thirdUnique.hint).toContain("you already read 3 skill reference files");
  });
});

describe("Agent Skills spec directory names", () => {
  it("recognises both `references/` (spec) and `reference/` (Mokun)", () => {
    expect(isSkillPackageReferencePath("references/REFERENCE.md")).toBe(true);
    expect(isSkillPackageReferencePath("reference/qa.md")).toBe(true);
    expect(defaultAgentSkillReadMaxBytes("references/FORMS.md")).toBe(AGENT_REFERENCE_READ_BYTES);
    // Not a prefix match on any word starting with "reference".
    expect(isSkillPackageReferencePath("referenced-data/x.md")).toBe(false);
    expect(isSkillPackageReferencePath("scripts/build.py")).toBe(false);
  });
});

describe("deliverable roots follow the surface", () => {
  function overCap(surface: "chat" | "code") {
    let state = createSkillProgressiveDisclosureState();
    let hint: string | null = null;
    for (const file of ["references/a.md", "references/b.md", "references/c.md"]) {
      ({ state, hint } = noteSkillReferenceRead(state, file, surface));
    }
    return { state, hint: hint ?? "" };
  }

  it("names the chat's output folders in a chat and no folder in code mode", () => {
    const chat = overCap("chat").hint;
    expect(chat).toContain("`artifacts/<name>/`");
    expect(chat).toContain("`skill_output/`");
    const code = overCap("code").hint;
    expect(code).not.toContain("artifacts/");
    expect(code).not.toContain("skill_output");
    expect(code).toContain("write the deliverable source, then read further references");
  });

  it("says reference files, not a reference/* glob, and counts references/ reads", () => {
    const { state, hint } = overCap("chat");
    expect(state.referenceReads).toEqual(["references/a.md", "references/b.md", "references/c.md"]);
    expect(hint).toContain("3 skill reference files");
    expect(hint).not.toContain("reference/*");
  });

  it("a .mokun/mockups page counts as the deliverable", () => {
    expect(isCodeMockupSourcePath(".mokun/mockups/landing/index.html")).toBe(true);
    expect(isCodeMockupSourcePath(".mokun/mockups/landing/tokens.css")).toBe(false);
    expect(isCodeMockupSourcePath(".mokun/other/index.html")).toBe(false);
    expect(isCodeMockupSourcePath(".mokun/mockups/.hidden/index.html")).toBe(false);
    const written = noteSkillDeliverableWrite(
      overCap("code").state,
      ".mokun/mockups/landing/index.html"
    );
    expect(written.deliverableWritten).toBe(true);
    expect(noteSkillReferenceRead(written, "references/d.md", "code").hint).toBeNull();
  });
});
