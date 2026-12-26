import { describe, expect, it } from "vitest";

import {
  answerCitationBase,
  answerSourceList,
  resolveAttachmentCitations,
  turnToolCitations
} from "./attachment-citations.js";

const report = {
  label: "A1",
  filename: "q3-report.pdf",
  path: "/ws/uploads/chat/q3-report.pdf",
  units: [
    { index: 1, text: "Executive summary: revenue grew 12 percent." },
    { index: 3, text: "Regional breakdown: EMEA led growth with 18 percent." }
  ]
};
const sketch = {
  label: "A2",
  filename: "whiteboard-notes.pdf",
  path: "/ws/uploads/chat/whiteboard-notes.pdf"
};

describe("resolveAttachmentCitations", () => {
  it("numbers attachment markers after the turn's tool sources", () => {
    const tool = [{ url: "https://news.example/a" }, { url: "https://news.example/b" }];
    const result = resolveAttachmentCitations(
      "Revenue grew [A1 p. 1]; EMEA led [A1 S. 3] and the sketch agrees [A2]. Web: [1].",
      [report, sketch],
      tool
    );
    expect(result.text).toBe("Revenue grew [3]; EMEA led [4] and the sketch agrees [5]. Web: [1].");
    expect(result.citations.map((c) => c.url)).toEqual([
      "file:///ws/uploads/chat/q3-report.pdf#page=1",
      "file:///ws/uploads/chat/q3-report.pdf#page=3",
      "file:///ws/uploads/chat/whiteboard-notes.pdf"
    ]);
    expect(result.citations[1]).toMatchObject({
      title: "q3-report.pdf · 3",
      snippet: "Regional breakdown: EMEA led growth with 18 percent."
    });
  });

  it("reads the page number whatever language names the unit", () => {
    for (const marker of [
      "[A1 pág. 3]",
      "[A1 第3页]",
      "[A1 3ページ]",
      "[A1 стр. 3]",
      "[A1 p. 3]"
    ]) {
      const result = resolveAttachmentCitations(`EMEA ${marker}.`, [report], []);
      expect(
        result.citations.map((c) => c.url),
        marker
      ).toEqual(["file:///ws/uploads/chat/q3-report.pdf#page=3"]);
    }
  });

  it("reuses one number for repeated markers and dedupes tool sources like clients do", () => {
    const result = resolveAttachmentCitations(
      "First [A1], again [a1], page [A1, p. 3], again [A1 page 3].",
      [report],
      [{ url: "https://x.example" }, { url: "https://x.example" }]
    );
    expect(result.text).toBe("First [2], again [2], page [3], again [3].");
    expect(result.citations).toHaveLength(2);
  });

  it("leaves unknown labels and plain text untouched", () => {
    expect(resolveAttachmentCitations("See [A9] and [3].", [report], [])).toEqual({
      text: "See [A9] and [3].",
      citations: []
    });
    expect(resolveAttachmentCitations("No markers here.", [report], []).citations).toEqual([]);
  });
});

describe("turnToolCitations", () => {
  it("collects tool sources since the last user or visible assistant message", () => {
    const messages = [
      { role: "user", text: "q" },
      { role: "tool", citations: [{ url: "https://old.example" }] },
      { role: "assistant", text: "interim narration" },
      { role: "tool", citations: [{ url: "https://a.example" }] },
      { role: "assistant", text: "" },
      { role: "tool", citations: [{ url: "https://b.example" }] }
    ];
    expect(turnToolCitations(messages).map((c) => c.url)).toEqual([
      "https://a.example",
      "https://b.example"
    ]);
  });

  it("passes sources across narration that carries more tool calls", () => {
    const messages = [
      { role: "user", text: "q" },
      { role: "tool", citations: [{ url: "https://a.example" }] },
      { role: "assistant", text: "Now I'll update the document.", toolCalls: [{ id: "c1" }] },
      { role: "tool", citations: [{ url: "https://b.example" }] }
    ];
    expect(turnToolCitations(messages).map((c) => c.url)).toEqual([
      "https://a.example",
      "https://b.example"
    ]);
  });
});

describe("answerCitationBase", () => {
  const research = {
    role: "tool",
    citations: [
      { url: "https://one.example", label: "S1" },
      { url: "https://two.example", label: "S2" }
    ]
  };

  it("adds earlier sources of the request that a note after the answer cites", () => {
    const messages = [
      { role: "user", text: "q" },
      research,
      { role: "assistant", text: "Answer [S1]." }
    ];
    expect(answerCitationBase(messages, "Note [S2], see also [S2]").map((c) => c.url)).toEqual([
      "https://two.example"
    ]);
  });

  it("never reaches before the user message or repeats a pending source", () => {
    const older = [{ role: "user", text: "old" }, research, { role: "assistant", text: "A." }];
    expect(answerCitationBase([...older, { role: "user", text: "new" }], "Note [S1]")).toEqual([]);
    const pending = [{ role: "user", text: "q" }, research];
    expect(answerCitationBase(pending, "Answer [S2]").map((c) => c.url)).toEqual([
      "https://one.example",
      "https://two.example"
    ]);
  });

  it("leaves labels inside code alone", () => {
    const messages = [{ role: "user", text: "q" }, research, { role: "assistant", text: "A." }];
    expect(answerCitationBase(messages, "Use `[S2]` literally")).toEqual([]);
  });
});

describe("answerSourceList", () => {
  it("keeps a source's first place but the icon its later load brought", () => {
    const hit = { url: "https://wiki.example.org/a", title: "A (search hit)" };
    const loaded = {
      url: "https://wiki.example.org/a",
      title: "A",
      favicon: "data:image/png;base64,AAAA"
    };
    const other = { url: "https://news.example.com/b", title: "B" };
    expect(answerSourceList([hit, other, loaded], [])).toEqual([
      { ...hit, favicon: "data:image/png;base64,AAAA" },
      other
    ]);
  });
});
