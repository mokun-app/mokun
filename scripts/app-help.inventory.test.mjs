import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { REPO_ROOT, SKILL_DIR, staleAppHelpFiles } from "./app-help/generate-app-help.mjs";

const skillRoot = path.join(REPO_ROOT, SKILL_DIR);
const skillText = () => readFileSync(path.join(skillRoot, "SKILL.md"), "utf8");
const topicFiles = () =>
  readdirSync(path.join(skillRoot, "topics")).map((name) => path.join(skillRoot, "topics", name));

describe("mokun-help skill inventory", () => {
  it("is generated from the current manual and contract", async () => {
    // Fix with `npm run app-help:generate`, never by hand.
    expect(await staleAppHelpFiles()).toEqual([]);
  });

  it("links only Settings panes the clients have", () => {
    const contract = JSON.parse(
      readFileSync(path.join(REPO_ROOT, "contracts/settings-panes.json"), "utf8")
    );
    const panes = new Set(contract.panes.map((pane) => pane.id));
    const linked = [skillText(), ...topicFiles().map((file) => readFileSync(file, "utf8"))]
      .flatMap((text) => [...text.matchAll(/mokun:\/\/settings\/([A-Za-z]+)/g)])
      .map((match) => match[1]);
    expect(linked.filter((id) => !panes.has(id))).toEqual([]);
  });

  it("lists only topic files that exist", () => {
    const listed = [...skillText().matchAll(/`(topics\/[^`]+\.md)`/g)].map((match) => match[1]);
    expect(listed.length).toBeGreaterThan(0);
    expect(listed.filter((rel) => !existsSync(path.join(skillRoot, rel)))).toEqual([]);
  });
});
