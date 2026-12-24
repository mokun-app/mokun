import { describe, expect, it } from "vitest";

import { readablePageMarkdown } from "./web-page-links.js";

const PAGE = "https://docs.example/guide/intro";

describe("readablePageMarkdown", () => {
  it("keeps link text, drops targets and menu-only lines", () => {
    const markdown = [
      "# Install",
      "* [Home](/) ",
      "* [Docs](/docs) | [Blog](/blog)",
      "",
      "Run the [installer](https://docs.example/get) first, then read [the notes](notes.md).",
      "The installer writes a config file to the home folder and prints its path."
    ].join("\n");
    const out = readablePageMarkdown(markdown, PAGE);
    expect(out).toContain("# Install");
    expect(out).toContain("Run the installer first, then read the notes.");
    expect(out).not.toContain("](");
    expect(out).not.toContain("Home");
  });

  it("keeps a link list inside the content with absolute targets, drops header and footer menus", () => {
    const markdown = [
      "* [Home](/) | [Docs](/docs)",
      "# Release 2.4",
      "This release adds offline mode and fixes the importer for large archives.",
      "## Downloads",
      "- [macOS build](files/app-2.4.dmg)",
      "- [Windows build](files/app-2.4.exe)",
      "Checksums are listed in the signed release notes for every build.",
      "* [Imprint](/imprint) | [Privacy](/privacy)"
    ].join("\n");
    const out = readablePageMarkdown(markdown, PAGE);
    expect(out).toContain("[macOS build](https://docs.example/guide/files/app-2.4.dmg)");
    expect(out).toContain("[Windows build](https://docs.example/guide/files/app-2.4.exe)");
    expect(out).not.toContain("Home");
    expect(out).not.toContain("Imprint");
  });

  it("keeps a heading that is a link", () => {
    const out = readablePageMarkdown(
      "## [Release notes](/notes)\n\nThe release fixes the parser and speeds up the build step.",
      PAGE
    );
    expect(out).toContain("## Release notes");
  });

  it("keeps the links of an index page, made absolute", () => {
    const index = ["# Topics", "- [Setup](setup)", "- [Usage](usage)", "- [FAQ](faq)"].join("\n");
    const out = readablePageMarkdown(index, PAGE);
    expect(out).toContain("[Setup](https://docs.example/guide/setup)");
    expect(out).toContain("[FAQ](https://docs.example/guide/faq)");
  });

  it("makes surviving image targets absolute and unwraps a linked image", () => {
    const out = readablePageMarkdown(
      "Intro text that is long enough to be prose.\n\n[![logo](img/logo.png)](/) Welcome back to the guide.",
      PAGE
    );
    expect(out).toContain("![logo](https://docs.example/guide/img/logo.png)");
    expect(out).not.toContain("](/)");
  });
});
