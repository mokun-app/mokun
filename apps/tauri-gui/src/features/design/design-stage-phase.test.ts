import { describe, expect, it } from "vitest";

import { stageHeld, type StageInput } from "./design-stage-phase.js";

const idle: StageInput = {
  working: false,
  held: false,
  hasPage: false,
  pageUp: false,
  failed: false
};

describe("stageHeld", () => {
  it("covers the preview from the send, with or without a page on its way", () => {
    expect(stageHeld({ ...idle, working: true })).toBe(true);
    expect(stageHeld({ ...idle, working: true, hasPage: true })).toBe(true);
  });

  it("stays when the turn ends before the page is up, and never for a page opened on its own", () => {
    expect(stageHeld({ ...idle, held: true, hasPage: true })).toBe(true);
    expect(stageHeld({ ...idle, hasPage: true })).toBe(false);
  });

  it("leaves only once a document is on screen, whatever the turn does", () => {
    expect(stageHeld({ ...idle, working: true, held: true, hasPage: true, pageUp: true })).toBe(
      false
    );
    expect(stageHeld({ ...idle, held: true, hasPage: true, pageUp: true })).toBe(false);
  });

  it("does not wait for a page that never comes", () => {
    expect(stageHeld({ ...idle, held: true })).toBe(false);
    expect(stageHeld({ ...idle, working: true, held: true, failed: true })).toBe(false);
  });
});
