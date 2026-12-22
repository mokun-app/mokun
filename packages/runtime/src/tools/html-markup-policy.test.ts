import { describe, expect, it } from "vitest";
import {
  findDocumentRootErrors,
  stripHtmlComments,
  stripHtmlScriptAndStyleBodies,
  stripHtmlToLiveMarkup
} from "./html-markup-policy.js";

describe("html-markup-policy", () => {
  it("strips HTML comments including nested example tags", () => {
    const raw = `<!-- set <body class="route-a"> then replace -->\n<body class="route-b">ok</body>`;
    expect(stripHtmlComments(raw)).toBe('\n<body class="route-b">ok</body>');
  });

  it("strips script/style bodies so JS class concat is not live markup", () => {
    const html = `<body><i class="ph ph-moon"></i><script>
      toggle.innerHTML = '<i class="ph ph-' + (isDark ? 'moon' : 'sun') + '"></i>';
    </script><style>.x{color:red}</style></body>`;
    const live = stripHtmlToLiveMarkup(html);
    expect(live).toContain('class="ph ph-moon"');
    expect(live).not.toContain("ph-'");
    expect(live).toContain("<script></script>");
    expect(live).toContain("<style></style>");
    expect(stripHtmlScriptAndStyleBodies(html)).not.toContain("isDark");
  });

  it("allows a single live body when another body appears only in a comment", () => {
    const html = `<!doctype html>
<html>
<!-- starter: <body class="route-a"> -->
<body class="route-b"><p>hi</p></body>
</html>`;
    expect(findDocumentRootErrors("skill_output/_src_deck.html", html)).toEqual([]);
  });

  it("flags duplicate live body roots", () => {
    const html = `<!doctype html><html><body>a</body><body>b</body></html>`;
    expect(findDocumentRootErrors("index.html", html)).toContain(
      "Document contains 2 body section declarations."
    );
  });

  it("ignores commented svg roots when counting live svg roots", () => {
    const svg = `<!-- <svg></svg> --><svg xmlns="http://www.w3.org/2000/svg"></svg>`;
    expect(findDocumentRootErrors("icon.svg", svg)).toEqual([]);
  });
});

describe("stripHtmlComments hostile input", () => {
  it("leaves many unclosed comment openers in place", () => {
    const raw = `${"<!--".repeat(30_000)}`;
    expect(stripHtmlComments(raw)).toBe(raw);
  });

  it("removes closed comments around an unclosed one", () => {
    expect(stripHtmlComments("a<!--x-->b<!--y")).toBe("ab<!--y");
  });
});

describe("stripHtmlComments comment ends", () => {
  it("ends a comment at `--!>` as HTML parsers do", () => {
    expect(stripHtmlComments("a<!--x--!>b")).toBe("ab");
  });
});
