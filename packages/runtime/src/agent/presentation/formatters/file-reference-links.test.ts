import { mkdirSync, writeFileSync } from "node:fs";
import * as path from "node:path";
import { pathToFileURL } from "node:url";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { makeWorkspaceGrant } from "../../../tools/sandbox-roots.js";
import { plainFileReferences, resolveFileReferenceLinks } from "./file-reference-links.js";

function workspace(): { root: string; url: (rel: string) => string } {
  const root = makeTempDirSync("mokun-file-links-");
  mkdirSync(path.join(root, "src"), { recursive: true });
  writeFileSync(path.join(root, "src", "app.ts"), "export {};\n");
  writeFileSync(path.join(root, "package.json"), "{}\n");
  writeFileSync(path.join(root, "My Notes.md"), "# notes\n");
  return { root, url: (rel) => pathToFileURL(path.join(root, rel)).href };
}

describe("plainFileReferences", () => {
  it("takes the links back out and names the place a label leaves open", () => {
    const { root, url } = workspace();
    const written =
      "See `src/app.ts:42`, [the app](src/app.ts#L1-L2) and [web](https://example.com).";
    const linked = resolveFileReferenceLinks(written, { workspaceRoot: root });
    expect(linked).toContain("file://");
    expect(plainFileReferences(linked, root)).toBe(
      "See `src/app.ts:42`, the app (src/app.ts:1-2) and [web](https://example.com)."
    );
    expect(plainFileReferences(`[notes](${url("My Notes.md")})`, root)).toBe("notes (My Notes.md)");
  });
});

describe("resolveFileReferenceLinks", () => {
  it("links code-span paths that name an existing file, with line anchors", () => {
    const { root, url } = workspace();
    const text = "See `src/app.ts:42`, `src/app.ts:3-9`, `src/app.ts:7:5` and `package.json`.";
    expect(resolveFileReferenceLinks(text, { workspaceRoot: root })).toBe(
      `See [\`src/app.ts:42\`](${url("src/app.ts")}#L42), ` +
        `[\`src/app.ts:3-9\`](${url("src/app.ts")}#L3-L9), ` +
        `[\`src/app.ts:7:5\`](${url("src/app.ts")}#L7) and ` +
        `[\`package.json\`](${url("package.json")}).`
    );
  });

  it("reads a shortened path as the one file the chat worked on that ends in it", () => {
    const { root, url } = workspace();
    mkdirSync(path.join(root, "docs"));
    writeFileSync(path.join(root, "docs", "app.ts"), "// copy\n");
    const link = (knownFiles: string[]) =>
      resolveFileReferenceLinks("See `app.ts:23-39`.", {
        workspaceRoot: root,
        knownFiles: () => knownFiles
      });
    const linked = `See [\`app.ts:23-39\`](${url("src/app.ts")}#L23-L39).`;
    expect(link(["src/app.ts", path.join(root, "src", "app.ts"), "src/gone/app.ts"])).toBe(linked);
    expect(link(["src/app.ts", "docs/app.ts"])).toBe("See `app.ts:23-39`.");
    expect(link(["src/myapp.ts"])).toBe("See `app.ts:23-39`.");
  });

  it("makes relative markdown links absolute and drops hrefs that resolve to nothing", () => {
    const { root, url } = workspace();
    const text =
      "Open [the app](src/app.ts#L12-L20), [notes](<My Notes.md>), [gone](src/missing.ts) and [dir](src).";
    expect(resolveFileReferenceLinks(text, { workspaceRoot: root })).toBe(
      `Open [the app](${url("src/app.ts")}#L12-L20), [notes](${url("My Notes.md")}), gone and dir.`
    );
  });

  it("keeps URLs, citations, anchors, unresolvable images, commands and fenced code untouched", () => {
    const { root } = workspace();
    const text = [
      "[1](file:///x/report.pdf#page=2) [web](https://example.com) [top](#intro) ![img](https://example.com/a.png) ![gone](shots/missing.png)",
      "`npm run build` `localhost:3000` `v1.2.3` `src/missing.ts` `https://x.y/app.ts`",
      "```sh\ncat src/app.ts\n```"
    ].join("\n");
    expect(resolveFileReferenceLinks(text, { workspaceRoot: root })).toBe(text);
  });

  it("resolves relative paths in the working folder first and never outside the read roots", () => {
    const { root } = workspace();
    const folder = makeTempDirSync("mokun-file-links-folder-");
    writeFileSync(path.join(folder, "Bericht.docx"), "x");
    const outside = makeTempDirSync("mokun-file-links-outside-");
    writeFileSync(path.join(outside, "secret.txt"), "x");
    const ctx = {
      workspaceRoot: root,
      grants: [makeWorkspaceGrant("working-folder", folder, "write")]
    };
    const secret = path.join(outside, "secret.txt");
    expect(resolveFileReferenceLinks(`\`Bericht.docx\` and \`${secret}\``, ctx)).toBe(
      `[\`Bericht.docx\`](${pathToFileURL(path.join(folder, "Bericht.docx")).href}) and \`${secret}\``
    );
  });

  it("links a code span inside a link label once, through its link", () => {
    const { root, url } = workspace();
    expect(resolveFileReferenceLinks("[`app.ts`](src/app.ts:4)", { workspaceRoot: root })).toBe(
      `[\`app.ts\`](${url("src/app.ts")}#L4)`
    );
  });

  it("gives a markdown image its absolute file URL, keeping the title and the alt text", () => {
    const { root, url } = workspace();
    mkdirSync(path.join(root, ".mokun", "shots"), { recursive: true });
    writeFileSync(path.join(root, ".mokun", "shots", "a b.png"), "png");
    const abs = path.join(root, ".mokun", "shots", "a b.png");
    const ctx = { workspaceRoot: root };
    expect(resolveFileReferenceLinks('![Home page](.mokun/shots/a%20b.png "Home")', ctx)).toBe(
      `![Home page](${pathToFileURL(abs).href} "Home")`
    );
    expect(resolveFileReferenceLinks(`![x](<${abs}>)`, ctx)).toBe(
      `![x](${pathToFileURL(abs).href})`
    );
    expect(resolveFileReferenceLinks("![x](data:image/png;base64,AAAA)", ctx)).toBe(
      "![x](data:image/png;base64,AAAA)"
    );
    expect(url("src/app.ts")).toContain("file://");
  });
});
