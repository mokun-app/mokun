import { describe, expect, it } from "vitest";
import {
  BLOCK_ANCHOR_MAX_EXTRA_LINES,
  BlockAnchorReplacer,
  foldPunctuation,
  PunctuationFoldReplacer,
  SimpleReplacer,
  UniqueFragmentReplacer,
  LineTrimReplacer,
  IndentFlexReplacer
} from "./replace-strategies.js";
import { cascadeReplace, revealWhitespace } from "./replacers.js";

describe("cascadeReplace", () => {
  it("exact match wins", () => {
    const result = cascadeReplace("foo bar baz", "bar", "qux");
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.content).toBe("foo qux baz");
      expect(result.strategy).toBe("simple");
    }
  });

  it("preserves literal $ in new_string (no JS replace patterns)", () => {
    // `$'` is "text after match" in String.prototype.replace — must stay literal.
    const file = "icon();\n";
    const result = cascadeReplace(file, "icon();", "g.fillText('$', 1, 1);");
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.content).toBe("g.fillText('$', 1, 1);\n");
    }
  });

  it("strips pasted workspace_read line-number prefixes from old_string", () => {
    const file = "function f() {\n  return 1;\n}\n";
    const result = cascadeReplace(
      file,
      "10: function f() {\n11:   return 1;\n12: }",
      "10: function f() {\n11:   return 2;\n12: }"
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.content).toContain("return 2;");
      expect(result.content).not.toContain("10:");
    }
  });

  it("strips Word§ hash anchors from include_anchors reads", () => {
    const file = "const a = 1;\nconst b = 2;\n";
    const result = cascadeReplace(
      file,
      "AlphaBeta§const a = 1;\nGammaDelta§const b = 2;",
      "AlphaBeta§const a = 10;\nGammaDelta§const b = 20;"
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.content).toBe("const a = 10;\nconst b = 20;\n");
    }
  });

  it("strips pasted failure-preview N| chrome from old_string", () => {
    const file = "function f() {\n  return 1;\n}\n";
    const result = cascadeReplace(
      file,
      "1| function f() {\n2|   return 1;\n3| }",
      "function f() {\n  return 2;\n}"
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.content).toContain("return 2;");
      expect(result.content).not.toContain("1|");
    }
  });

  it("strips pasted unified-diff +/- chrome from old_string", () => {
    const file =
      '          <div class="about-feature">\n            <div class="icon purple">🎯</div>\n            <div>\n';
    const result = cascadeReplace(
      file,
      '+            <div class="icon purple">🎯</div>\n+            <div>',
      '+            <i class="ph ph-target icon purple"></i>\n+            <div>'
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.content).toContain('<i class="ph ph-target icon purple"></i>');
      expect(result.content).not.toContain("🎯");
    }
  });

  it("does not strip when not every line is diff-marked", () => {
    const file = "+margin: 0;\nkeep this;\n";
    const result = cascadeReplace(file, "+margin: 0;\nkeep this;", "+margin: 4px;\nkeep this;");
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.content).toBe("+margin: 4px;\nkeep this;\n");
    }
  });

  it("writes a new_string of '- ' list items verbatim", () => {
    const result = cascadeReplace("# Notes\nTODO\n", "TODO", "- one\n- two");
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.content).toBe("# Notes\n- one\n- two\n");
  });

  it("matches an old_string of '- ' list items verbatim", () => {
    const file = "# Notes\n- one\n- two\n";
    const result = cascadeReplace(file, "- one\n- two", "- one\n- two\n- three");
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.content).toBe("# Notes\n- one\n- two\n- three\n");
      expect(result.strategy).toBe("simple");
      expect(result.strippedChrome).toBeUndefined();
    }
  });

  it("writes '+ ' prefixed new_string verbatim when old_string had no diff chrome", () => {
    const result = cascadeReplace("a\nPLACEHOLDER\n", "PLACEHOLDER", "+ added\n+ more");
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.content).toBe("a\n+ added\n+ more\n");
  });

  it("does not strip numeric-key YAML that is not consecutive read chrome", () => {
    const file = "codes:\n  404: missing\n  500: broken\n";
    const result = cascadeReplace(file, "404: missing", "404: not found");
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.content).toBe("codes:\n  404: not found\n  500: broken\n");
  });

  it("reports stripped chrome and the edited region when the needle needed stripping", () => {
    const file = "function f() {\n  return 1;\n}\n";
    const result = cascadeReplace(
      file,
      "10: function f() {\n11:   return 1;\n12: }",
      "10: function f() {\n11:   return 2;\n12: }"
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.strippedChrome).toEqual(["read-line"]);
      expect(result.editedRegion?.text).toContain("2|   return 2;");
    }
  });

  it("refuses ambiguous exact matches unless replaceAll", () => {
    const ambiguous = cascadeReplace("a x a", "a", "b");
    expect(ambiguous.ok).toBe(false);
    if (!ambiguous.ok) expect(ambiguous.kind).toBe("ambiguous");

    const all = cascadeReplace("a x a", "a", "b", undefined, { replaceAll: true });
    expect(all.ok).toBe(true);
    if (all.ok) expect(all.content).toBe("b x b");
  });

  it("duplicate needle without replace_all fails with the match line numbers", () => {
    const widget =
      '          <li><i class="ph ph-check-circle" style="width:20px;height:20px;color:var(--color-accent);"></i><span>Mitgliedsbetrieb</span></li>';
    const file = `${widget}\nkeep\n${widget}\n${widget}\n`;
    const next =
      '          <li><i class="ph ph-check-circle icon-md icon-accent"></i><span>Mitgliedsbetrieb</span></li>';
    const result = cascadeReplace(file, widget, next);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.kind).toBe("ambiguous");
      expect(result.occurrences).toBe(3);
      expect(result.diagnosis).toContain("lines 1, 3, 4");
      expect(result.diagnosis).toContain("replace_all");
    }
    const all = cascadeReplace(file, widget, next, undefined, { replaceAll: true });
    expect(all.ok).toBe(true);
    if (all.ok) expect(all.content.split("icon-md").length - 1).toBe(3);
  });

  it("duplicate needle found only after chrome stripping also fails with line numbers", () => {
    const result = cascadeReplace("x\ny\nx\n", "1: x", "1: z");
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.kind).toBe("ambiguous");
      expect(result.diagnosis).toContain("lines 1, 3");
    }
  });

  it("pairs read-line chrome onto new_string even when its numbers do not ascend", () => {
    const result = cascadeReplace("alpha\nbeta", "2: beta", "2: beta2\n2: beta3");
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.content).toBe("alpha\nbeta2\nbeta3");
      expect(result.strippedChrome).toEqual(["read-line"]);
    }
  });

  it("leaves new_string alone when only some lines carry the needle's read-line chrome", () => {
    const result = cascadeReplace("alpha\nbeta", "2: beta", "2: beta2\nplain");
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.content).toBe("alpha\n2: beta2\nplain");
  });

  it("unique-fragment recovers invented continuation-line indent (dense CSS)", () => {
    const css =
      ".v-table th{padding:12px 16px}\n" +
      ".v-table td{padding:12px 14px;border-bottom:1px solid var(--card-line)}\n";
    // Model invents a leading indent as if padding were on its own line:
    const old = "  padding:12px 14px;border-bottom:1px solid var(--card-line)}";
    const neu = "  padding:14px 16px;border-bottom:1px solid var(--card-line)}";
    const result = cascadeReplace(css, old, neu);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.strategy).toBe("unique-fragment");
      expect(result.content).toContain("padding:14px 16px");
      expect(result.content).not.toContain("padding:12px 14px");
    }
  });

  it("line-trim recovers wrong leading indent on a block", () => {
    const file = "function f() {\n  const x = 1;\n  return x;\n}\n";
    const old = "const x = 1;\nreturn x;"; // missing outer indent
    const neu = "const x = 2;\nreturn x;";
    const result = cascadeReplace(file, old, neu);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.strategy).toBe("line-trim");
      expect(result.content).toContain("  const x = 2;");
      expect(result.content).toContain("  return x;");
    }
  });

  it("indent-flex pads stripped SEARCH to the file indent", () => {
    const file = "    alpha\n    beta\n";
    const old = "alpha\nbeta";
    const neu = "alpha\ngamma";
    const result = cascadeReplace(file, old, neu);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(["indent-flex", "line-trim"]).toContain(result.strategy);
      expect(result.content).toContain("    gamma");
    }
  });

  it("eol normalizes CRLF SEARCH against LF file", () => {
    const file = "one\ntwo\nthree\n";
    const old = "two\r\nthree";
    const neu = "two\r\nTHREE";
    const result = cascadeReplace(file, old, neu);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.strategy).toBe("eol");
      expect(result.content).toBe("one\ntwo\nTHREE\n");
    }
  });

  it("diagnoses miss with visible whitespace preview", () => {
    const file = "\tfoo = 1\n\tbar = 2\n";
    const result = cascadeReplace(file, "    foo = 1\n    bar = 9", "    foo = 3");
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.preview).toContain("→");
      expect(result.diagnosis.length).toBeGreaterThan(10);
      expect(result.diagnosis).not.toContain("Call workspace_read on the path NOW");
      expect(result.diagnosis).not.toMatch(/should catch this/i);
    }
  });

  it("suggests exact file span when first line is a unique substring miss", () => {
    const file = "  foo bar baz();\n  keep();\n";
    // First needle line is only a substring of the file line; second line diverges.
    // Exact/simple cannot match the multi-line block; line-trim needs full-line equality.
    const old = "foo bar\nqux";
    const result = cascadeReplace(file, old, "foo bar\nQUX");
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.suggestedOldString).toBe("  foo bar baz();\n  keep();");
      expect(result.diagnosis).toContain("suggested_old_string");
      expect(result.diagnosis).not.toMatch(/should catch this/i);
    }
  });

  it("suggests multi-line file window when later needle lines diverge", () => {
    const file = "function f() {\n  const x = 1;\n  return x;\n}\n";
    const old = "function f() {\n  const x = 99;\n  return x;\n}";
    const result = cascadeReplace(file, old, "function f() {\n  const x = 2;\n  return x;\n}");
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.suggestedOldString).toContain("const x = 1;");
      expect(result.suggestedOldString).not.toContain("const x = 99;");
      expect(result.diagnosis).not.toMatch(/should catch this/i);
    }
  });
});

describe("individual replacers", () => {
  it("SimpleReplacer is exact substring match", () => {
    const r = new SimpleReplacer();
    // Substring match is intentional (same as String.replace).
    expect(r.replace("  a", "a", "b")).toBe("  b");
    expect(r.replace("  a", "  a", "  b")).toBe("  b");
    expect(r.replace("xx", "yy", "zz")).toBeNull();
  });

  it("UniqueFragmentReplacer refuses short needles", () => {
    const r = new UniqueFragmentReplacer();
    expect(r.replace("abcdefghijklmnop", "  ab", "  xy")).toBeNull();
  });

  it("LineTrimReplacer refuses ambiguous trimmed windows", () => {
    const r = new LineTrimReplacer();
    const content = "  x\n  y\n  x\n  y\n";
    expect(r.replace(content, "x\ny", "a\nb")).toBeNull();
  });

  it("IndentFlexReplacer finds a unique padded form", () => {
    const r = new IndentFlexReplacer();
    const content = "      hello\n      world\n";
    const out = r.replace(content, "hello\nworld", "hello\nthere");
    expect(out).toBe("      hello\n      there\n");
  });
});

describe("revealWhitespace", () => {
  it("makes tabs and spaces visible", () => {
    expect(revealWhitespace("\t  a")).toBe("→··a");
  });
});

describe("tolerant match visibility", () => {
  it("returns the edited region for a line-trim match", () => {
    const file = "a\n    if (x) {\n      y();\n    }\nb\n";
    const result = cascadeReplace(file, "if (x) {\n  y();\n}", "if (x) {\n  z();\n}");
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.strategy).toBe("line-trim");
      expect(result.editedRegion?.startLine).toBe(1);
      expect(result.editedRegion?.text).toContain("3|       z();");
    }
  });

  it("exact matches carry no edited region", () => {
    const result = cascadeReplace("foo bar", "bar", "baz");
    expect(result.ok && result.editedRegion).toBeFalsy();
  });

  it("block-anchor refuses windows that would swallow unquoted lines", () => {
    const extra = Array.from({ length: BLOCK_ANCHOR_MAX_EXTRA_LINES + 1 }, (_, i) => `  keep${i};`);
    const file = ["start {", "  mid;", ...extra, "end }"].join("\n");
    const out = new BlockAnchorReplacer().replace(
      file,
      "start {\n  mid;\nend }",
      "start {}\nend }"
    );
    expect(out).toBeNull();
  });

  it("block-anchor still absorbs a small slack", () => {
    const file = ["start {", "  mid;", "", "end }"].join("\n");
    const out = new BlockAnchorReplacer().replace(
      file,
      "start {\n  mid;\nend }",
      "start {\n  next;\nend }"
    );
    expect(out).toBe("start {\n  next;\nend }");
  });
});

describe("line-trim indentation", () => {
  it("keeps nested Python indentation without double-indenting", () => {
    const file = "class A:\n    def f(self):\n        if x:\n            return 1\n";
    const result = cascadeReplace(
      file,
      "def f(self):\n    if x:\n        return 1",
      "def f(self):\n    if x:\n        return 2\n    return 0"
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.content).toBe(
        "class A:\n    def f(self):\n        if x:\n            return 2\n        return 0\n"
      );
    }
  });
});

describe("punctuation fold", () => {
  const card = [
    "<section>",
    "  <h3>Pack the “Night Ferry” ticket</h3>",
    "  <p>Boarding 18:40 – 19:10, gate 4.</p>",
    "</section>",
    "<footer>Harbour office</footer>",
    ""
  ].join("\n");

  it("folds only one-for-one punctuation, so offsets survive", () => {
    const text = "“a” ‘b’ c–d—e f";
    expect(foldPunctuation(text)).toBe(`"a" 'b' c-d-e f`);
    expect(foldPunctuation(text)).toHaveLength(text.length);
  });

  it("matches a block the model retyped with straight quotes and dashes", () => {
    const result = cascadeReplace(
      card,
      '<section>\n  <h3>Pack the "Night Ferry" ticket</h3>\n  <p>Boarding 18:40 - 19:10, gate 4.</p>\n</section>',
      "<section>\n  <h3>Bring a lantern</h3>\n</section>"
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.strategy).toBe("punctuation-fold");
      expect(result.content).toBe(
        "<section>\n  <h3>Bring a lantern</h3>\n</section>\n<footer>Harbour office</footer>\n"
      );
      expect(result.editedRegion).toBeDefined();
    }
  });

  it("keeps the file's typography in the text the edit left unchanged", () => {
    const result = cascadeReplace(
      card,
      '<h3>Pack the "Night Ferry" ticket</h3>\n  <p>Boarding 18:40 - 19:10, gate 4.</p>',
      '<h3>Pack the "Night Ferry" ticket</h3>\n  <p>Boarding 18:40 - 19:10, gate 7.</p>'
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.content).toContain("<h3>Pack the “Night Ferry” ticket</h3>");
      expect(result.content).toContain("<p>Boarding 18:40 – 19:10, gate 7.</p>");
    }
  });

  it("matches straight file quotes against a typographic needle", () => {
    const out = new PunctuationFoldReplacer().replace(
      'title = "Lighthouse";\n',
      "title = “Lighthouse”;",
      'title = "Beacon";'
    );
    expect(out).toBe('title = "Beacon";\n');
  });

  it("takes the one folded match and refuses two", () => {
    const file = "say “hi”\nsay ‘hi’\n";
    const out = new PunctuationFoldReplacer().replace(file, "say 'hi'", "say bye");
    expect(out).toBe("say “hi”\nsay bye\n");
    expect(new PunctuationFoldReplacer().replace("“hi” and ”hi“", '"hi"', "x")).toBeNull();
  });

  it("leaves texts without foldable punctuation to the other strategies", () => {
    expect(new PunctuationFoldReplacer().replace("plain text", "plain", "flat")).toBeNull();
  });
});

describe("multi-line needle against a CRLF file", () => {
  const twice = "x = 1\r\ny\r\nb\r\nx = 1\r\ny\r\n";

  it("is ambiguous when it matches twice", () => {
    const result = cascadeReplace(twice, "x = 1\ny", "x = 2\ny");
    expect(result).toMatchObject({ ok: false, kind: "ambiguous", occurrences: 2 });
  });

  it("changes every match with replaceAll", () => {
    const result = cascadeReplace(twice, "x = 1\ny", "x = 2\ny", undefined, {
      replaceAll: true
    });
    expect(result).toMatchObject({
      ok: true,
      occurrences: 2,
      content: "x = 2\r\ny\r\nb\r\nx = 2\r\ny\r\n"
    });
  });

  it("leaves line endings outside the match as they were", () => {
    const result = cascadeReplace("a\nx = 1\r\ny\r\nb\r\n", "x = 1\ny", "x = 2\ny");
    expect(result).toMatchObject({ ok: true, content: "a\nx = 2\r\ny\r\nb\r\n" });
  });
});

describe("unique-fragment edges", () => {
  it("keeps the leading characters of a new_string without the old indent", () => {
    const result = cascadeReplace(
      "const total = computeTotal(items);\n",
      "    computeTotal(items)",
      "computeSum(items)"
    );
    expect(result).toMatchObject({ ok: true, content: "const total = computeSum(items);\n" });
  });

  it("keeps the trailing characters of a new_string without the old newline", () => {
    const result = cascadeReplace(
      ".a{color: #fff; margin: 10}\n",
      "color: #fff; margin: 10\n",
      "color: #000; margin: 10"
    );
    expect(result).toMatchObject({ ok: true, content: ".a{color: #000; margin: 10}\n" });
  });

  it("trims a shorter indent of new_string only as far as it is whitespace", () => {
    const result = cascadeReplace(
      "const total = computeTotal(items);\n",
      "    computeTotal(items)",
      "  computeSum(items)"
    );
    expect(result).toMatchObject({ ok: true, content: "const total = computeSum(items);\n" });
  });
});

describe("cascadeReplace keeps a CRLF file CRLF", () => {
  const crlf = (text: string): string => text.replace(/\n/g, "\r\n");
  const file = crlf("function total() {\n    let sum = 0;\n\n    return sum;\n}\n");

  it.each([
    ["one-line needle, several new lines", "let sum = 0;", "let sum = 0;\n    let count = 0;"],
    ["indent-tolerant match", "  let sum = 0;\n\n  return sum;", "  let sum = 1;\n\n  return sum;"],
    ["block anchors", "function total() {\n let sum = 0;\n}", "function total() {\n  return 0;\n}"],
    ["unique fragment", "      return sum;  ", "      return sum + 1;\n    // done  "]
  ])("%s", (_name, oldText, newText) => {
    const result = cascadeReplace(file, oldText, newText);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.content).not.toBe(file);
    expect(result.content.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
  });
});
