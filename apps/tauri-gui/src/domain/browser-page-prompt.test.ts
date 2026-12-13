import { describe, expect, it } from "vitest";

import { promptAnchorBox, readBrowserPagePrompt } from "./browser-page-prompt.js";

describe("browser page prompts", () => {
  it("decodes every kind and ignores unknown ones", () => {
    expect(
      readBrowserPagePrompt({
        id: "p1",
        kind: "dialog",
        site: "a.test",
        dialog: "prompt",
        message: "Name?",
        defaultValue: "Ada"
      })
    ).toEqual({
      id: "p1",
      kind: "dialog",
      site: "a.test",
      dialog: "prompt",
      message: "Name?",
      defaultValue: "Ada"
    });
    expect(
      readBrowserPagePrompt({ id: "p2", kind: "passkey", site: "a.test", operation: "create" })
    ).toMatchObject({
      kind: "passkey",
      operation: "create"
    });
    expect(
      readBrowserPagePrompt({
        id: "p3",
        kind: "select",
        site: "a.test",
        selected: 1,
        options: [
          { label: "A", disabled: false },
          { label: "B", disabled: true, group: "G" },
          "junk"
        ],
        anchor: { x: 1, y: 2, width: 3, height: 4 }
      })
    ).toMatchObject({
      options: [{ label: "A" }, { label: "B", disabled: true, group: "G" }],
      selected: 1
    });
    expect(
      readBrowserPagePrompt({ id: "p4", kind: "file", site: "a.test", multiple: true })
    ).toMatchObject({
      kind: "file",
      multiple: true,
      accept: ""
    });
    expect(readBrowserPagePrompt({ id: "p5", kind: "permission" })).toBeNull();
    expect(readBrowserPagePrompt(null)).toBeNull();
  });

  it("maps a dropdown's box into the drawn frame", () => {
    expect(
      promptAnchorBox(
        { x: 20, y: 40, width: 120, height: 22 },
        { left: 100, top: 0, width: 400, height: 300 },
        { width: 800, height: 600 }
      )
    ).toEqual({ left: 110, top: 20, width: 60, height: 11 });
  });
});
