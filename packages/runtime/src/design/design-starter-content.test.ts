import fs from "node:fs";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { DesignPageDraft } from "../agent/design-page-draft.js";
import { listChatArtifactPreviews } from "../chat/chat-artifact-previews.js";
import { chatSessionRoot } from "../workspace/chat-session-layout.js";
import {
  isStarterCopy,
  noteStarterCopy,
  resetStarterCopiesForTests,
  settleStarterCopies,
  starterSlidesOf
} from "./design-starter-copy-check.js";

const REF = "artifacts/kiln/kiln.html";

const STARTER = [
  "<!doctype html><html><head><title>Sample shop</title></head><body>",
  "<header><h1>Sample shop</h1><nav>Home</nav></header>",
  "<main><p>Lorem one.</p><p>Lorem two.</p><p>Lorem three.</p></main>",
  "</body></html>"
].join("\n");

const DECK = [
  "<!doctype html><html><body><div data-deck>",
  "<section data-slide><h2>Sample title</h2></section>",
  "<section data-slide><h2>Sample agenda</h2></section>",
  "</div></body></html>"
].join("\n");

afterEach(() => resetStarterCopiesForTests());

/** A chat folder holding a freshly copied starter at `REF`. */
function copied(source: string, sourceRel = "references/shell.html") {
  const project = makeTempDirSync("starter-content-");
  const root = chatSessionRoot(project, "session-1");
  const abs = path.join(root, REF);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, source);
  noteStarterCopy(abs, sourceRel);
  const listed = () =>
    listChatArtifactPreviews(project, "session-1").units.flatMap((unit) =>
      unit.pages.map((page) => page.ref)
    );
  return { root, abs, listed };
}

const edit = (abs: string, from: string, to: string) =>
  fs.writeFileSync(abs, fs.readFileSync(abs, "utf8").replace(from, to));

function patch(root: string, pairs: Array<[string, string]>) {
  const draft = new DesignPageDraft({ chatRoot: root });
  return draft.observe(
    "call-1",
    "workspace_replace",
    JSON.stringify({
      path: REF,
      edits: pairs.map(([old_string, new_string]) => ({ old_string, new_string }))
    })
  );
}

describe("a copied starter is not the user's page", () => {
  it("counts HTML pages of references and templates as starters", () => {
    expect(isStarterCopy("references/shell.html", "a/shell.html")).toBe(true);
    expect(isStarterCopy("templates/shop/example.html", "a/a.html")).toBe(true);
    expect(isStarterCopy("templates/shop", "a/example.html")).toBe(true);
    expect(isStarterCopy("templates/shop/logo.svg", "a/logo.svg")).toBe(false);
    expect(isStarterCopy("assets/page.html", "a/page.html")).toBe(false);
  });

  it("stays unlisted while most of its text is still the starter's", () => {
    const { abs, listed } = copied(STARTER);
    expect(listed()).toEqual([]);
    edit(abs, "Sample shop</h1>", "Kiln and Clay</h1>");
    expect(listed()).toEqual([]);
    edit(
      abs,
      "<p>Lorem one.</p><p>Lorem two.</p><p>Lorem three.</p>",
      "<p>Bowls.</p><p>Cups.</p><p>Jugs.</p>"
    );
    expect(listed()).toEqual([REF]);
  });

  it("is the result once the run that edited it ends; an untouched shell stays hidden", () => {
    const touched = copied(STARTER);
    edit(touched.abs, "Sample shop</h1>", "Kiln and Clay</h1>");
    settleStarterCopies(touched.root);
    expect(touched.listed()).toEqual([REF]);
    const untouched = copied(STARTER);
    settleStarterCopies(untouched.root);
    expect(untouched.listed()).toEqual([]);
  });

  it("shows a template taken as it is once the run ends", () => {
    const template = copied(STARTER, "templates/shop/example.html");
    expect(template.listed()).toEqual([]);
    settleStarterCopies(template.root);
    expect(template.listed()).toEqual([REF]);
  });

  it("publishes the draft of a small edit as not visible, of a rewrite as visible", () => {
    const { root } = copied(STARTER);
    expect(patch(root, [["Sample shop</h1>", "Kiln and Clay</h1>"]])?.visible).toBe(false);
    expect(
      patch(root, [
        ["Sample shop</h1>", "Kiln and Clay</h1>"],
        ["<nav>Home</nav>", "<nav>Glazes</nav>"],
        ["<p>Lorem one.</p><p>Lorem two.</p>", "<p>Bowls.</p><p>Cups.</p>"]
      ])?.visible
    ).toBe(true);
  });

  it("shows a deck once its first slide is written and names the slides still to come", () => {
    const { abs, listed } = copied(DECK);
    edit(abs, "Sample agenda", "Firing plan");
    expect(listed()).toEqual([]);
    expect([...starterSlidesOf(abs)]).toEqual([0]);
    edit(abs, "Sample title", "Kiln and Clay");
    expect(listed()).toEqual([REF]);
    expect([...starterSlidesOf(abs)]).toEqual([]);
  });
});
