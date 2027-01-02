import { describe, expect, it } from "vitest";
import {
  dropRelativeLinks,
  renderPaneList,
  renderTopicIndex,
  replaceRegion,
  slugOf,
  splitSections,
  topicsOf
} from "./app-help/generate-app-help.mjs";

const MANUAL = [
  "# Sample Manual",
  "",
  "How the sample app works.",
  "",
  "---",
  "",
  "## Getting around",
  "",
  "Open **Settings** from the sidebar. See [Backups](Backups.md#restore) or [the site](https://example.com).",
  "",
  "### Search",
  "",
  "Type to search.",
  "",
  "```md",
  "---",
  "name: sample",
  "---",
  "## not a heading",
  "```",
  "",
  "## Related",
  "",
  "- [Other page](Other.md)",
  ""
].join("\n");

describe("splitSections", () => {
  it("cuts a page into its sections, the intro first, link lists left out", () => {
    const sections = splitSections(MANUAL);
    expect(sections.map((section) => section.heading)).toEqual([
      "About the Sample Manual",
      "Getting around"
    ]);
    expect(sections[0].body).toBe("How the sample app works.");
    expect(sections[1].subheadings).toEqual(["Search"]);
    expect(sections[1].body).toContain("---\nname: sample\n---\n## not a heading");
  });
});

describe("topicsOf", () => {
  it("names each topic after its page and heading, unique across pages", () => {
    const topics = topicsOf([
      { prefix: "guide", markdown: "## Voice\n\nTalk.\n\n## Voice\n\nListen.\n" },
      { prefix: "features", markdown: "## Voice\n\nRead aloud.\n" }
    ]);
    expect(topics.map((topic) => topic.file)).toEqual([
      "topics/guide-voice.md",
      "topics/guide-voice-2.md",
      "topics/features-voice.md"
    ]);
    expect(topics[2].text).toBe("# Voice\n\nRead aloud.\n");
  });
});

describe("text helpers", () => {
  it("slugs a heading to ASCII words", () => {
    expect(slugOf("Skills, Connectors & Memory (beta)")).toBe("skills-connectors-memory-beta");
  });

  it("keeps the text of repo links and the target of web links", () => {
    expect(dropRelativeLinks("[Backups](Backups.md#restore) and [site](https://example.com)")).toBe(
      "Backups and [site](https://example.com)"
    );
    expect(dropRelativeLinks("![logo](logo.png)")).toBe("![logo](logo.png)");
  });

  it("lists panes with their links and topics with what they hold", () => {
    expect(
      renderPaneList({ link: "app://settings/<id>", panes: [{ id: "general", title: "General" }] })
    ).toBe("- General: `app://settings/general`");
    expect(
      renderTopicIndex([
        { file: "topics/guide-chat.md", heading: "Chat", subheadings: ["Sending"] }
      ])
    ).toBe("- `topics/guide-chat.md` — Chat (Sending)");
  });

  it("replaces only the named region and refuses a file without it", () => {
    const text = "a\n<!-- generated: x -->\nold\n<!-- /generated -->\nb\n";
    expect(replaceRegion(text, "x", "new")).toBe(
      "a\n<!-- generated: x -->\n\nnew\n\n<!-- /generated -->\nb\n"
    );
    expect(() => replaceRegion(text, "y", "new")).toThrow(/no "y" region/);
  });
});
