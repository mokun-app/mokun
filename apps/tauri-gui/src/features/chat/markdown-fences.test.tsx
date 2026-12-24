// @vitest-environment jsdom
/** `fences` of `contracts/markdown-blocks.json`, over the renderer and the passes beside it. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { MarkdownRenderer } from "./MarkdownRenderer.js";
import { markdownWithInlineCitations } from "./inline-citations.js";
import {
  advanceStreamingBlocks,
  splitStreamingBlocks,
  type StreamingBlocks
} from "./streaming-markdown-blocks.js";
import { atomicBlockEnd, visibleTarget } from "./streaming-markdown-reveal.js";
import { extractFootnotes, scanFences } from "../../ui/markdown/markdown-parser.js";

interface FenceCase {
  name: string;
  input: string;
  blocks: Array<{ lang: string; code: string; closed: boolean }>;
}

const { fences } = JSON.parse(
  readFileSync(resolve(__dirname, "../../../../../contracts/markdown-blocks.json"), "utf8")
) as { fences: FenceCase[] };

/** The renderer, like CommonMark, takes the opening line's indentation off the content. */
function dedented(input: string, code: string): string {
  const indent = /^( *)(?:`{3,}|~{3,})/m.exec(input)?.[1] ?? "";
  return code
    .split("\n")
    .map((line) => (line.startsWith(indent) ? line.slice(indent.length) : line))
    .join("\n");
}

function renderedCode(text: string): Array<[string, string]> {
  const { container, unmount } = render(<MarkdownRenderer text={text} mode="light" />);
  const blocks = [...container.querySelectorAll("pre code")].map((node): [string, string] => [
    /language-(\S+)/.exec(node.className)?.[1] ?? "",
    (node.textContent ?? "").replace(/\n$/, "")
  ]);
  unmount();
  return blocks;
}

describe("fence rule of the block contract", () => {
  it.each(fences)("renders: $name", ({ input, blocks }) => {
    expect(renderedCode(input)).toEqual(
      blocks.map((block) => [block.lang, dedented(input, block.code)])
    );
  });

  it.each(fences)("splits a stream without cutting a fence: $name", ({ input }) => {
    let previous: StreamingBlocks | null = null;
    for (let end = 0; end <= input.length; end += 1) {
      const prefix = input.slice(0, end);
      previous = advanceStreamingBlocks(previous, prefix);
      expect(previous, `prefix ${end}`).toEqual(splitStreamingBlocks(prefix));
      expect(previous.settled.join("") + previous.tail).toBe(prefix);
      for (const block of previous.settled) {
        expect(scanFences(block.split("\n")).open, `prefix ${end}`).toBeNull();
      }
    }
  });

  it.each(fences)("finds the same open fence at the end: $name", ({ input, blocks }) => {
    const open = scanFences(input.split("\n")).open;
    expect(open !== null).toBe(blocks.some((block) => !block.closed));
  });
});

describe("passes beside the renderer", () => {
  const nested = "````md\n```\n[1] and see[^a]\n```\n````\nOutside [1] too[^a].\n\n[^a]: Note.";

  it("leaves citation markers inside a longer or tilde fence as written", () => {
    const citations = [{ url: "https://example.com/a", title: "A" }];
    const linked = markdownWithInlineCitations(nested, citations);
    expect(linked).toContain("```\n[1] and see[^a]\n```");
    expect(linked).toContain("Outside [1](<https://example.com/a>)");
    expect(markdownWithInlineCitations("~~~\n[1]\n~~~\nEnd [1]", citations)).toBe(
      "~~~\n[1]\n~~~\nEnd [1](<https://example.com/a>)"
    );
  });

  it("leaves footnote references inside a longer fence as written", () => {
    expect(extractFootnotes(nested).body).toBe(
      "````md\n```\n[1] and see[^a]\n```\n````\nOutside [1] too¹.\n"
    );
  });

  it("holds back an unfinished diagram only when the fence is not inside another", () => {
    const shown = "Intro\n\n````md\n```mermaid\ngraph TD";
    expect(visibleTarget(shown)).toBe(shown);
    expect(visibleTarget("Intro\n\n~~~mermaid\ngraph TD\n```")).toBe("Intro");
    expect(visibleTarget("Intro\n\n````mermaid\ngraph TD\n```")).toBe("Intro");
  });

  it("reveals a longer diagram fence up to its own closing run", () => {
    const text = "````mermaid\n```\nA-->B\n````\nafter";
    expect(atomicBlockEnd(text, 0)).toBe(text.indexOf("\nafter"));
  });
});
