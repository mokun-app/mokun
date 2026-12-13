import { describe, expect, it } from "vitest";
import { hasTemplateSyntax, isLocalReference } from "./page-references.js";
import { resolveHtmlLocalRef } from "./reference-coherence.js";

describe("template syntax in references", () => {
  it.each([
    '{% static "app.js" %}',
    "{{ url_for('static', filename='a.js') }}",
    "<%= asset_path('a.js') %>",
    "${assetBase}/a.js",
    "{# x #}a.js"
  ])("%s is not a static file path", (ref) => {
    expect(hasTemplateSyntax(ref)).toBe(true);
    expect(isLocalReference(ref)).toBe(false);
    expect(resolveHtmlLocalRef(ref, "/ws/templates", "/ws")).toBeNull();
  });

  it("still resolves a plain relative reference", () => {
    expect(isLocalReference("js/app.js")).toBe(true);
    expect(resolveHtmlLocalRef("js/app.js", "/ws/templates", "/ws")).toBe("templates/js/app.js");
  });
});
