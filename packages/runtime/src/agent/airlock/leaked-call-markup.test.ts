import { describe, expect, it } from "vitest";

import {
  leakedCallMarkupArguments,
  leakedCallMarkupAt,
  leakedCallMarkupNotes
} from "./leaked-call-markup.js";

describe("call markup leaked into a value", () => {
  it("sees the qwen block tail a cut parameter leaves in the value", () => {
    const value = `<html>\n<script src="js/app.js"></parameter>\n</function>\n<parameter=scripts>\nnull`;
    expect(leakedCallMarkupAt(value)?.token).toBe("</parameter>");
    expect(leakedCallMarkupAt(value)?.index).toBe(value.indexOf("</parameter>"));
  });

  it("sees a bare close sequence in every dialect", () => {
    expect(leakedCallMarkupAt("body\n</parameter>\n</function>\n</tool_call>")).toBeDefined();
    expect(leakedCallMarkupAt("body</arg_value>\n</tool_call>")?.token).toBe("</arg_value>");
    expect(leakedCallMarkupAt("body</parameter>\n</invoke>")).toBeDefined();
    expect(leakedCallMarkupAt('{"a":1}</tool_call>')?.token).toBe("</tool_call>");
  });

  it("leaves text that documents the format and goes on after the markup alone", () => {
    const doc = [
      "Call a tool like this:",
      "<function=read>",
      "<parameter=path>",
      "a.ts",
      "</parameter>",
      "</function>",
      "",
      "Then wait for the result."
    ].join("\n");
    expect(leakedCallMarkupAt(doc)).toBeUndefined();
    expect(leakedCallMarkupAt("Use `<parameter=path>` for the path.")).toBeUndefined();
    expect(leakedCallMarkupAt("plain text, 1 < 2 and </div>")).toBeUndefined();
    expect(leakedCallMarkupAt("```\n</parameter>\n</function>\n```")).toBeUndefined();
  });

  it("notes the path of every cut argument, at any depth", () => {
    const notes = leakedCallMarkupNotes({
      path: "index.html",
      content: "<p>x</p></parameter>\n</function>",
      ops: [{ text: "fine" }, { text: "cut</parameter>" }]
    });
    expect(leakedCallMarkupArguments(notes)).toEqual(["content", "ops/1/text"]);
  });
});
