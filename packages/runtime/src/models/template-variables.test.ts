import { describe, expect, it } from "vitest";

import { templateAbilities } from "./template-variables.js";

describe("templateAbilities", () => {
  it("finds what a template asks for, however deep", () => {
    const source =
      "{% for m in messages %}{{ m.content }}{% if loop.last and tools %}{{ tools | tojson }}{% endif %}{% endfor %}" +
      "{% if enable_thinking is defined and not enable_thinking %}<quiet>{% endif %}";
    expect(templateAbilities(source)).toEqual({ tools: true, thinking: true });
  });

  it("does not take words in the text for abilities", () => {
    const source = "No tools here, no thinking. {{ messages[0]['content'] }} {{ 'tools' }}";
    expect(templateAbilities(source)).toEqual({ tools: false, thinking: false });
  });

  it("reads a template that would never finish", () => {
    const source =
      "{% for a in range(1000000000) %}{% for b in range(1000000000) %}{{ tools }}{% endfor %}{% endfor %}";
    expect(templateAbilities(source)?.tools).toBe(true);
  });

  it("knows nothing about a broken one", () => {
    expect(templateAbilities("{% if %}")).toBeUndefined();
  });
});
