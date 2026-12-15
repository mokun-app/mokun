import { describe, expect, it } from "vitest";

import { isInertSvgLogo } from "./design-svg-logo.js";

const MARK =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><defs><linearGradient id="g"><stop offset="0" stop-color="#2f6feb"/></linearGradient></defs><path d="M2 2h20v20H2z" fill="url(#g)"/><use href="#g"/></svg>';

describe("isInertSvgLogo", () => {
  it("keeps a plain drawing with in-document references", () => {
    expect(isInertSvgLogo(MARK)).toBe(true);
    expect(isInertSvgLogo(`<?xml version="1.0"?><!-- Fernwald mark -->${MARK}`)).toBe(true);
  });

  it.each([
    ["script element", "<svg><script>go()</script></svg>"],
    ["handler after a slash", "<svg/onload=go()><path d='M0 0'/></svg>"],
    ["handler on a child", '<svg><rect onclick="go()"/></svg>'],
    ["entity-encoded scheme", '<svg><a href="jav&#x61;script:go()"><path d="M0 0"/></a></svg>'],
    ["external reference", '<svg><use href="https://tracker.example/s.svg#a"/></svg>'],
    ["xlink to a scheme", '<svg><use xlink:href="javascript:go()"/></svg>'],
    ["remote paint server", '<svg><rect style="fill:url(https://tracker.example/p)"/></svg>'],
    ["foreign content", "<svg><foreignObject><div>x</div></foreignObject></svg>"],
    ["style element", "<svg><style>@import url(https://tracker.example/a.css)</style></svg>"],
    ["animation of a reference", '<svg><set attributeName="href" to="javascript:go()"/></svg>'],
    ["doctype with entities", '<!DOCTYPE svg [<!ENTITY e "x">]><svg></svg>'],
    ["script behind an empty HTML comment", "<svg><!--><script>go()</script>--></svg>"],
    ["script behind a --!> comment end", "<svg><!-- --!><script>go()</script>--></svg>"],
    ["handler after a quoted >", '<svg><path d=">" onclick="go()"/></svg>'],
    ["handler in a no-break-space value", '<svg><path d=\u00a0" onclick=go() "/></svg>'],
    ["unclosed comment", "<svg><path d='M0 0'/></svg><!--"],
    ["unclosed tag", "<svg><path d='M0 0'/></svg><path onclick=go()"],
    ["no svg root", '<path d="M0 0"/>']
  ])("refuses %s", (_label, markup) => {
    expect(isInertSvgLogo(markup)).toBe(false);
  });
});
