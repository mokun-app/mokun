// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { draftWithMention, mentionInComposer } from "./composer-mention.js";

describe("draftWithMention", () => {
  it("separates the mention from earlier text by one space", () => {
    expect(draftWithMention("", "src/a.ts")).toBe("@src/a.ts ");
    expect(draftWithMention("look at", "src/a.ts")).toBe("look at @src/a.ts ");
    expect(draftWithMention("look at ", "src/a.ts")).toBe("look at @src/a.ts ");
  });
});

describe("mentionInComposer", () => {
  it("appends to the composer's draft through an input event and focuses it", () => {
    document.body.innerHTML = '<textarea class="cx-composer-input">fix</textarea>';
    const field = document.querySelector("textarea") as HTMLTextAreaElement;
    let seen = "";
    field.addEventListener("input", () => (seen = field.value));
    expect(mentionInComposer("lib/b.ts")).toBe(true);
    expect(seen).toBe("fix @lib/b.ts ");
    expect(document.activeElement).toBe(field);
  });

  it("says no when no composer is shown", () => {
    document.body.innerHTML = "";
    expect(mentionInComposer("lib/b.ts")).toBe(false);
  });
});
