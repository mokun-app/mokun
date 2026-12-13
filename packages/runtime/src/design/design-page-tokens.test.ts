import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { makeTempDir } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { readPageDesignTokens, readPageDesignTweaks } from "./design-page-tokens.js";

describe("page design tokens", () => {
  it("reads a linked local stylesheet and refuses one outside the project", async () => {
    const root = await makeTempDir("mokun-tokens-");
    const project = path.join(root, "project");
    await mkdir(path.join(project, "artifacts", "site"), { recursive: true });
    await writeFile(
      path.join(project, "artifacts", "site", "tokens.css"),
      ":root { --ink: #123456; }"
    );
    await writeFile(path.join(root, "secret.css"), ":root { --secret: 1; }");
    const page = path.join(project, "artifacts", "site", "index.html");
    await writeFile(
      page,
      `<html><head>
<link rel="stylesheet" href="tokens.css?v=2">
<link rel="stylesheet" href="../../../secret.css">
<link rel="stylesheet" href="https://example.test/x.css">
<style>:root { --gap: 8px; }</style></head><body></body></html>`
    );
    expect(readPageDesignTokens(page, project).map((token) => token.name)).toEqual([
      "--ink",
      "--gap"
    ]);
  });

  it("reads declared tweaks with values from a linked stylesheet", async () => {
    const root = await makeTempDir("mokun-tweaks-");
    await writeFile(path.join(root, "tokens.css"), ":root { --density: 1.2; }");
    const page = path.join(root, "index.html");
    await writeFile(
      page,
      `<html data-hero="centered"><head><link rel="stylesheet" href="tokens.css">
<script type="application/json" id="mokun-tweaks">{"tweaks":[
{"id":"density","label":"Dichte","kind":"range","var":"--density","min":0.8,"max":1.4},
{"id":"hero","label":"Hero","kind":"select","attribute":"data-hero",
 "options":[{"label":"A","value":"split"},{"label":"B","value":"centered"}]}]}</script>
</head><body></body></html>`
    );
    expect(readPageDesignTweaks(page, root).map((tweak) => [tweak.id, tweak.value])).toEqual([
      ["density", 1.2],
      ["hero", "centered"]
    ]);
  });
});
