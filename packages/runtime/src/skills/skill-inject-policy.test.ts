import { describe, expect, it } from "vitest";
import {
  buildCompactSkillFileMap,
  parseInjectAllowlist,
  parseInjectAssets,
  resolveSkillInjectAssetsMode,
  selectAssetsForInjection
} from "./skill-inject-policy.js";

describe("skill-inject-policy", () => {
  it("parses inject_assets modes", () => {
    expect(parseInjectAssets("none")).toBe("none");
    expect(parseInjectAssets("allowlist")).toBe("allowlist");
    expect(parseInjectAssets("greedy")).toBe("greedy");
    expect(parseInjectAssets("all")).toBe("greedy");
    expect(parseInjectAssets("nope")).toBeUndefined();
  });

  it("parses inject allowlists", () => {
    expect(parseInjectAllowlist(["reference/mokun.md", " templates/a.html "])).toEqual([
      "reference/mokun.md",
      "templates/a.html"
    ]);
  });

  it("defaults every skill to the on-demand file map; only frontmatter embeds", () => {
    expect(resolveSkillInjectAssetsMode({})).toBe("none");
    expect(resolveSkillInjectAssetsMode({ injectAssets: "greedy" })).toBe("greedy");
    expect(
      resolveSkillInjectAssetsMode({
        injectAssets: "allowlist",
        injectAllowlist: ["reference/mokun.md"]
      })
    ).toBe("allowlist");
  });

  it("treats empty allowlist as none", () => {
    expect(
      resolveSkillInjectAssetsMode({
        injectAssets: "allowlist",
        injectAllowlist: []
      })
    ).toBe("none");
  });

  it("selects no embeddable assets in none mode and builds a compact map", () => {
    const assets = [
      { relativePath: "examples/big.html", content: "<html>huge</html>" },
      { relativePath: "reference/blocks.md", content: "# blocks" },
      { relativePath: "assets/logo.png", content: null }
    ];
    const selected = selectAssetsForInjection(assets, "none", []);
    expect(selected.embeddable).toEqual([]);
    expect(selected.useCompactMap).toBe(true);
    const map = buildCompactSkillFileMap("/skill", assets);
    expect(map).toContain("read_skill_file");
    expect(map).toContain("reference/");
    expect(map).toContain("examples/");
    expect(map).not.toContain("<html>huge</html>");
  });

  it("allowlists only matching paths for embed", () => {
    const assets = [
      { relativePath: "reference/mokun.md", content: "paths" },
      { relativePath: "examples/a.html", content: "nope" }
    ];
    const selected = selectAssetsForInjection(assets, "allowlist", ["reference/mokun.md"]);
    expect(selected.embeddable.map((a) => a.relativePath)).toEqual(["reference/mokun.md"]);
    expect(selected.pathOnly.map((a) => a.relativePath)).toEqual(["examples/a.html"]);
  });
});
