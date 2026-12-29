import { describe, expect, it } from "vitest";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import {
  adaptDeckExample,
  keptDeckScripts,
  stageBlocks,
  toContainerQueries,
  toContainerUnits
} from "./design-pack-deck-stage.mjs";
import {
  DESIGN_PACK_AUTHORED,
  DESIGN_PACK_PIN,
  OUTPUT_TYPE_SKILLS,
  SKILL_PARTS,
  EVERY_DESIGN,
  partTarget,
  buildDesignPackIndex,
  buildNotice,
  readAuthoredSystems,
  designSystemSummary,
  designSystemSwatches,
  designSystemTitle,
  hostDirectiveFindings,
  isCatalogOnly,
  isSelected,
  packSelection,
  packTargets,
  portTailwindPage,
  alignTokenFonts,
  declaredFontFamilies,
  templateExampleFile,
  frontmatterList,
  readFrontmatter,
  sanitizeUpstreamHtml,
  sanitizeUpstreamMarkdown,
  sha256Buffer,
  stageDesignPack,
  stagedText,
  stagedTokensCss,
  tokenSwatches
} from "./stage-design-pack.mjs";
import { CODE_CRAFT_NOTES, CODE_REFERENCES, CODE_SKILL_ID } from "./design-pack-code-skill.mjs";
import { PAGE_BACKGROUND_RULE } from "./design-pack-page-background.mjs";
import {
  COLOR_ROLES,
  ROLE_NAMES,
  readLinkedScripts,
  readLinkedSheets,
  templateRoleFindings
} from "./design-pack-template-roles.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const AUTHORED = path.join(ROOT, DESIGN_PACK_AUTHORED);
const pin = JSON.parse(readFileSync(path.join(ROOT, DESIGN_PACK_PIN), "utf8"));
const readdirSyncIf = (dir) => (existsSync(dir) ? readdirSync(dir) : []);
const STAGE_HTML = readFileSync(path.join(AUTHORED, "parts", "deck-stage.html"), "utf8");

describe("design pack pin", () => {
  it("pins every selected file and nothing else", () => {
    const selection = packSelection(pin);
    const keys = Object.keys(pin.fileDigests);
    expect(keys.length).toBeGreaterThan(0);
    for (const key of keys) {
      const slash = key.indexOf("/");
      expect(isSelected(selection, key.slice(0, slash), key.slice(slash + 1))).toBe(true);
      expect(pin.fileDigests[key]).toMatch(/^[0-9a-f]{64}$/);
    }
    for (const entry of selection) {
      expect(keys).toContain(`${entry.source}/${entry.file}`);
    }
  });

  it("maps every pinned file to a staged target or the catalog", () => {
    for (const key of Object.keys(pin.fileDigests)) {
      const slash = key.indexOf("/");
      const [source, rel] = [key.slice(0, slash), key.slice(slash + 1)];
      if (isCatalogOnly(pin, source, rel)) {
        expect(packTargets(pin, source, rel), key).toEqual([]);
        continue;
      }
      expect(packTargets(pin, source, rel).length, key).toBeGreaterThan(0);
    }
  });

  it("uses only known output types and ships every system with its catalog facts", () => {
    for (const template of pin.templates) {
      expect(Object.keys(OUTPUT_TYPE_SKILLS)).toContain(template.outputType);
    }
    const systems = pin.designSystems;
    expect(new Set(systems.ids).size).toBe(systems.ids.length);
    // Only what Mokun reads: no translations, Tailwind, component fixtures or previews.
    expect(systems.files).toEqual(["DESIGN.md", "tokens.css"]);
    expect(systems.catalogFiles).toEqual(["manifest.json"]);
    // Systems named after a company's product are not vendored: their look is that company's
    // trade dress. Real open-source design systems ship as authored systems (below).
    expect(systems.brands).toBeUndefined();
    expect(systems.brandNotice).toBeUndefined();
    expect(pin.note).not.toMatch(/trademark risk/);
    expect(buildNotice(pin)).not.toMatch(/Brand-inspired/);
  });

  // Staged-guide ratchet: upstream guides were written for other hosts
  // (`<artifact>` blocks, "write index.html", their CLIs). They never reach
  // the model — every template's guide is authored, upstream markdown is
  // limited to the craft notes, and decks name their stage config.
  it("stages no upstream template guide or reference markdown", () => {
    for (const template of pin.templates) {
      expect(template.files, template.id).toBeInstanceOf(Array);
      for (const file of template.files) expect(file, template.id).not.toMatch(/\.md$/i);
      // The staged example.html: the template's own, or the upstream file `example` names.
      expect(template.files, template.id).toContain(template.example ?? "example.html");
      if (template.outputType === "deck") expect(template.deck, template.id).toBeTruthy();
    }
  });

  it("has an authored guide with a human title for every template, and no orphan guide", () => {
    const pinned = new Set();
    for (const template of pin.templates) {
      const skill = OUTPUT_TYPE_SKILLS[template.outputType];
      pinned.add(`${skill}/${template.id}`);
      const guide = path.join(AUTHORED, "skills", skill, "templates", template.id, "GUIDE.md");
      expect(existsSync(guide), template.id).toBe(true);
      const { data } = readFrontmatter(readFileSync(guide, "utf8"));
      expect(data.title, template.id).toMatch(/\S/);
      expect(data.title, template.id).not.toBe(template.id);
      expect(data.description, template.id).toMatch(/\S/);
    }
    for (const skill of readdirSync(path.join(AUTHORED, "skills"))) {
      const dir = path.join(AUTHORED, "skills", skill, "templates");
      if (!existsSync(dir)) continue;
      // A folder with its own example.html is an authored template (design-pack-prototype-shell.mjs).
      for (const id of readdirSync(dir)) {
        const authoredTemplate = existsSync(path.join(dir, id, "example.html"));
        expect(pinned.has(`${skill}/${id}`) || authoredTemplate, id).toBe(true);
      }
    }
  });

  it("names every pinned font an authored template's page loads from assets/fonts", () => {
    const listed = new Set(pin.fonts.files);
    for (const skill of readdirSync(path.join(AUTHORED, "skills"))) {
      const dir = path.join(AUTHORED, "skills", skill, "templates");
      for (const id of readdirSyncIf(dir)) {
        const example = path.join(dir, id, "example.html");
        if (!existsSync(example)) continue;
        const named = frontmatterList(
          readFileSync(path.join(dir, id, "GUIDE.md"), "utf8"),
          "fonts"
        );
        for (const file of named) expect(listed.has(file), `${id}: ${file} is pinned`).toBe(true);
        const used = [...readFileSync(example, "utf8").matchAll(/assets\/fonts\/([\w.-]+\.woff)/g)];
        for (const [, file] of used) expect(named, `${id} stages ${file}`).toContain(file);
      }
    }
  });

  it("lists every template in its skill so the model can find it", () => {
    for (const template of pin.templates) {
      const skill = OUTPUT_TYPE_SKILLS[template.outputType];
      const text = readFileSync(path.join(AUTHORED, "skills", skill, "SKILL.md"), "utf8");
      expect(text, `${skill} lists ${template.id}`).toContain(`\`templates/${template.id}\``);
    }
  });

  it("records the origin and license of vendored templates", () => {
    const notice = buildNotice(pin);
    for (const template of pin.templates.filter((t) => t.origin)) {
      expect(template.origin.license).toMatch(/\S/);
      expect(notice).toContain(template.origin.repo);
    }
    const huashu = pin.derived.find((d) => d.name === "huashu-design");
    // The pinned revision lives in the English mirror, not in the original repository.
    expect(huashu.repo).toBe("pc-software-org/huashu-design-en");
    expect(notice).toContain(`https://github.com/${huashu.repo}, revision`);
    expect(notice).toContain(huashu.upstream);
  });

  it("points every Apache-2.0 derived work at a license text that is the Apache License", () => {
    const text = readFileSync(path.join(AUTHORED, "licenses", "Apache-2.0.txt"), "utf8");
    expect(text).toContain("Apache License\n                           Version 2.0, January 2004");
    expect(text).toContain("END OF TERMS AND CONDITIONS");
    const notice = buildNotice(pin);
    for (const derived of pin.derived.filter((d) => d.license === "Apache-2.0")) {
      const section = notice.slice(notice.indexOf(`## ${derived.name}`));
      expect(section.split("\n## ")[0], derived.name).toContain(
        "License text: `licenses/apache-2.0-LICENSE`"
      );
    }
  });
});

describe("authored skills", () => {
  it.each(Object.values(OUTPUT_TYPE_SKILLS))("%s is user-invoked chat skill", (skill) => {
    const text = readFileSync(path.join(AUTHORED, "skills", skill, "SKILL.md"), "utf8");
    const { data } = readFrontmatter(text);
    expect(data.name).toBe(skill);
    expect(data["disable-model-invocation"]).toBe("true");
    expect(data["user-invocable"]).toBe("false");
    // Pages land in artifacts/ (the preview lists them there): a declared
    // `owns_output: false` beats the word heuristic in skill-output-policy.ts,
    // which read "slide decks" / "HTML page" as a skill-owned deliverable.
    expect(data.owns_output).toBe("false");
    expect(data.mode).toBe("chat");
  });

  it("names every type skill in the auto skill", () => {
    const auto = readFileSync(path.join(AUTHORED, "skills", "design-auto", "SKILL.md"), "utf8");
    for (const [type, skill] of Object.entries(OUTPUT_TYPE_SKILLS)) {
      if (type !== "auto") expect(auto, skill).toContain(`\`${skill}\``);
    }
  });

  it("has every part file and stages parts only into known skills", () => {
    const skills = new Set(Object.values(OUTPUT_TYPE_SKILLS));
    for (const [part, partSkills] of Object.entries(SKILL_PARTS)) {
      expect(existsSync(path.join(AUTHORED, "parts", part)), part).toBe(true);
      for (const skill of partSkills) expect(skills.has(skill), `${part} → ${skill}`).toBe(true);
    }
  });

  it("stages page-script parts beside the vendored libraries, other parts in references", () => {
    expect(partTarget("design-animation", "motion-kit.js")).toBe(
      "skills/design-animation/references/vendor/motion-kit.js"
    );
    expect(partTarget("design-animation", "motion-stage.html")).toBe(
      "skills/design-animation/references/motion-stage.html"
    );
    expect(SKILL_PARTS["motion-stage.html"]).toEqual(["design-animation"]);
  });

  it("carries no host directive in authored text", () => {
    const files = readdirSync(AUTHORED, { recursive: true }).filter((rel) =>
      /\.(md|html)$/.test(rel)
    );
    const findings = files.flatMap((rel) =>
      hostDirectiveFindings(readFileSync(path.join(AUTHORED, rel), "utf8")).map(
        (f) => `${rel}:${f}`
      )
    );
    expect(findings).toEqual([]);
  });
});

describe("pack mapping", () => {
  it("stages template files under their output type's skill", () => {
    expect(
      packTargets(pin, "open-design", "design-templates/mobile-app/assets/template.html")
    ).toEqual(["skills/design-app-mockup/templates/mobile-app/assets/template.html"]);
    expect(packTargets(pin, "open-design", "design-templates/mobile-app/SKILL.md")).toEqual([]);
  });

  it("stages a template file renamed to example.html", () => {
    expect(
      packTargets(pin, "postmark-templates", "templates-inlined/basic-full/receipt/content.html")
    ).toEqual(["skills/design-html-email/templates/email-receipt/example.html"]);
  });

  it("copies craft notes into every skill and keeps unlisted files out", () => {
    const targets = packTargets(pin, "open-design", "craft/color.md");
    expect(targets).toHaveLength(Object.keys(OUTPUT_TYPE_SKILLS).length);
    expect(packTargets(pin, "open-design", "craft/README.md")).toEqual([]);
    expect(packTargets(pin, "open-design", "design-systems/stripe/DESIGN-de.md")).toEqual([]);
    expect(packTargets(pin, "open-design", "design-systems/stripe/tailwind-v4.css")).toEqual([]);
    expect(packTargets(pin, "open-design", "design-systems/minimal/components.html")).toEqual([]);
  });

  it("reads plain, quoted and block front-matter scalars", () => {
    const { data, body } = readFrontmatter(
      '---\nname: deck\nen_name: "A deck"\ndescription: |\n  line one\n  line two\nod:\n  mode: deck\n---\n# Body\n'
    );
    expect(data).toMatchObject({
      name: "deck",
      en_name: "A deck",
      description: "line one\nline two"
    });
    expect(body).toBe("# Body\n");
  });

  it("takes swatches from the color section", () => {
    const md =
      "# X\n## 1. Theme\n#000000 noise\n## 2. Color\n- **Primary:** `#0c0c09`\n- `#312C85` and `#0C0C09`\n## 3. Type\n#FFFFFF";
    expect(designSystemSwatches(md)).toEqual(["#0C0C09", "#312C85"]);
  });

  it("takes swatches from the token roles, else from DESIGN.md", () => {
    const css =
      "/* c */ :root {\n --bg: #fff; /* canvas */\n --fg: #061b31;\n --accent: #533AFD;\n --surface: var(--bg);\n --muted: #64748d;\n --success: #15be53; }\n[data-theme=dark] { --bg: #000; }";
    expect(tokenSwatches(css)).toEqual(["#FFFFFF", "#061B31", "#533AFD", "#64748D", "#15BE53"]);
    expect(tokenSwatches(":root { --bg: #fff; }", "## Color\n`#111111` `#222222`")).toEqual([
      "#111111",
      "#222222"
    ]);
  });

  it("titles and summarizes a system from its manifest and DESIGN.md", () => {
    expect(designSystemTitle("HUD Design System")).toBe("HUD");
    expect(designSystemTitle("Tom Modern Design")).toBe("Tom Modern");
    expect(designSystemTitle("Stripe")).toBe("Stripe");
    expect(
      designSystemSummary(
        "---\nname: x\n---\n# Design System Inspired by X\n\n> Category: Themed\n> Surface: web\n> A dark system —\n> with amber.\n\n## 1. Theme\n> later"
      )
    ).toBe("A dark system — with amber.");
    expect(
      designSystemSummary("# U\n\n> Category: Editorial\nUrdu-first pages.\n\n---\n## 1")
    ).toBe("Urdu-first pages.");
  });

  it("stages token files without the upstream pipeline's comments", () => {
    const css =
      "/* paste this block verbatim (see components.html) */\n:root {\n  --bg: #fff; /* canvas */\n}\n";
    const out = stagedTokensCss(css, "x tokens");
    expect(out).toBe("/* x tokens */\n:root {\n  --bg: #fff;\n}\n");
  });

  describe("font roles follow DESIGN.md", () => {
    const tokens =
      ':root {\n  --bg: #fff;\n  --font-display: Inter, system-ui, sans-serif;\n  --font-body: Inter, system-ui, sans-serif;\n  --font-mono: "Roboto Mono", ui-monospace, Menlo, monospace;\n  --font-body-weight: 400;\n}\n';
    const designMd = (families) =>
      `# Zephyr\n\n## Type\n\n- **Scale:** 1.25\n${families}\n- **Weights:** 400, 700\n`;

    it("reads the structured Families line by role", () => {
      expect(
        declaredFontFamilies(
          designMd("- **Families:** primary=Nunito, display=Playfair Display, mono=JetBrains Mono")
        )
      ).toEqual({ body: "Nunito", display: "Playfair Display", mono: "JetBrains Mono" });
      expect(declaredFontFamilies(designMd("- **Families:** body=Lato"))).toEqual({ body: "Lato" });
      expect(declaredFontFamilies("### Families\n\n- **Display / sans:** `Inter Tight`")).toEqual(
        {}
      );
    });

    it("leads each font role with the declared family and keeps the fallback stack", () => {
      const out = alignTokenFonts(
        tokens,
        designMd("- **Families:** primary=Nunito, display=Playfair Display, mono=Fira Code")
      );
      expect(out).toContain('--font-display: "Playfair Display", system-ui, sans-serif;');
      expect(out).toContain("--font-body: Nunito, system-ui, sans-serif;");
      expect(out).toContain('--font-mono: "Fira Code", ui-monospace, Menlo, monospace;');
      expect(out).toContain("--font-body-weight: 400;");
      expect(out).toContain("--bg: #fff;");
    });

    it("leaves tokens untouched without a Families line or when they already agree", () => {
      expect(alignTokenFonts(tokens, designMd(""))).toBe(tokens);
      expect(alignTokenFonts(tokens, null)).toBe(tokens);
      expect(
        alignTokenFonts(
          tokens,
          designMd("- **Families:** primary=Inter, display=Inter, mono=Roboto Mono")
        )
      ).toBe(tokens);
    });

    it("rewrites every declaration, multi-line ones and dark variants included", () => {
      const css =
        ':root {\n  --font-display:\n    -apple-system, "Segoe UI", sans-serif;\n  --font-body: sans-serif;\n}\n[data-theme=dark] {\n  --font-body: Inter, sans-serif;\n}\n';
      const out = alignTokenFonts(css, designMd("- **Families:** primary=Lato, display=Lato"));
      expect(out).toContain('--font-display:\n    Lato, -apple-system, "Segoe UI", sans-serif;');
      expect(out).toContain(":root {\n  --font-display:");
      expect(out.match(/--font-body: Lato, sans-serif;/g)).toHaveLength(2);
    });

    it("stages an upstream system's tokens from its DESIGN.md", () => {
      const rel = "design-systems/zephyr/tokens.css";
      const staged = stagedText(
        pin,
        pin.designSystems.source,
        rel,
        Buffer.from(tokens),
        STAGE_HTML,
        () => null,
        (sibling) =>
          sibling === "design-systems/zephyr/DESIGN.md"
            ? designMd("- **Families:** primary=Nunito, display=Nunito, mono=JetBrains Mono")
            : null
      );
      expect(staged).toContain("--font-body: Nunito, system-ui, sans-serif;");
      expect(staged).toContain('--font-mono: "JetBrains Mono", ui-monospace, Menlo, monospace;');
    });
  });

  it("builds a catalog from authored guide titles and system overrides", () => {
    const files = {
      "skills/design-deck/templates/html-ppt-zhangzara-monochrome/GUIDE.md":
        "---\ntitle: Monochrome ledger\ndescription: Ivory paper.\n---\n# x\n",
      "skills/design-deck/templates/html-ppt-zhangzara-monochrome/example.html": "<html></html>",
      "design-systems/minimal/manifest.json": '{"name":"Minimal","category":"Modern"}',
      "design-systems/minimal/DESIGN.md":
        "# Minimal\n> Category: Modern\n> Stripped back.\n## 2. Color\n`#111111`",
      "design-systems/kami/manifest.json": '{"name":"kami (紙 / 纸)"}',
      "design-systems/acme/DESIGN.md": "# Acme\n> Quiet by default.\n",
      "design-systems/acme/tokens.css": ":root { --bg: #fff; --fg: #061b31; --accent: #533afd; }"
    };
    const index = buildDesignPackIndex(
      {
        ...pin,
        templates: [pin.templates.find((t) => t.id === "html-ppt-zhangzara-monochrome")],
        designSystems: { ...pin.designSystems, ids: ["minimal", "kami"] }
      },
      (rel) => (rel.endsWith("manifest.json") ? null : (files[rel] ?? null)),
      (rel) => files[rel] ?? null,
      [{ id: "acme", source: { name: "Acme", category: "Open-source system" } }]
    );
    expect(index.templates[0]).toMatchObject({
      id: "html-ppt-zhangzara-monochrome",
      title: "Monochrome ledger",
      description: "Ivory paper.",
      skill: "design-deck",
      example: "templates/html-ppt-zhangzara-monochrome/example.html"
    });
    expect(index.designSystems[0]).toMatchObject({ title: "Minimal", summary: "Stripped back." });
    expect(index.designSystems[1].title).toBe("Kami paper");
    expect(index.designSystems[2]).toMatchObject({
      title: "Acme",
      category: "Open-source system",
      summary: "Quiet by default.",
      swatches: ["#FFFFFF", "#061B31", "#533AFD"]
    });
    expect(index.outputTypes.app_mockup.skill).toBe("design-app-mockup");
    expect(index.outputTypes.auto.skill).toBe("design-auto");
    const notice = buildNotice(pin);
    for (const source of Object.values(pin.sources)) expect(notice).toContain(source.repo);
    for (const derived of pin.derived) expect(notice).toContain(derived.repo);
  });
});

describe("upstream rewrites", () => {
  it("finds host directives and strips them from markdown and HTML", () => {
    expect(hostDirectiveFindings("Emit it between `<artifact>` tags.")).toHaveLength(1);
    expect(hostDirectiveFindings("Plain advice about type.")).toEqual([]);
    expect(hostDirectiveFindings("## Metadata (For OD Daemon)")).toHaveLength(1);
    const copy = "<p>Restart the daemon; the linter stays quiet.</p>";
    expect(hostDirectiveFindings(copy)).toHaveLength(1);
    expect(hostDirectiveFindings(copy, { page: true })).toEqual([]);
    expect(
      sanitizeUpstreamMarkdown("keep\n- Sections without `data-od-id` break.\nkeep too\n")
    ).toBe("keep\nkeep too\n");
    expect(sanitizeUpstreamHtml('<section class="a" data-od-id="hero">x</section>')).toBe(
      '<section class="a">x</section>'
    );
  });

  it("rewrites viewport units and viewport media queries for the fixed canvas", () => {
    expect(toContainerUnits("font-size: 4.5vw; height: 100vh; min-height: 100dvh")).toBe(
      "font-size: 4.5cqw; height: 100cqh; min-height: 100cqh"
    );
    expect(toContainerQueries("@media (max-width: 900px) { a{} }")).toBe(
      "@container (max-width: 900px) { a{} }"
    );
    expect(toContainerQueries("@media print { a{} }")).toBe("@media print { a{} }");
    expect(toContainerQueries("@media (prefers-reduced-motion: reduce) { a{} }")).toBe(
      "@media (prefers-reduced-motion: reduce) { a{} }"
    );
  });

  it("rebuilds a deck on the Mokun deck stage", () => {
    const upstream = `<!doctype html><html><head><style>.slide{height:100vh}</style>
<script src="assets/deck-stage.js"></script></head><body>
<nav id="dots"><a>1</a></nav>
<div class="deck">
  <!-- cover -->
  <section class="slide cover"><div class="slide">inner, not a slide</div></section>
  <section class="slide">two</section>
  <div class="footer">kept</div>
</div>
<script>document.querySelector('.slide').classList.add('active')</script>
</body></html>`;
    const { html, slides } = adaptDeckExample(
      upstream,
      { root: "div.deck", slide: "section.slide", slideClass: "active", drop: ["nav#dots"] },
      STAGE_HTML,
      "credit line"
    );
    expect(slides).toBe(2);
    expect(html).toContain('<div class="deck" data-deck data-slide-class="active">');
    expect(html).toContain('<section class="slide cover active" data-slide>');
    expect(html).toContain('<div class="slide">inner, not a slide</div>');
    expect(html).not.toContain("deck-stage.js");
    expect(html).not.toContain("classList.add('active')");
    expect(html).not.toContain('id="dots"');
    expect(html).toContain(".slide{height:100cqh}");
    expect(html).toContain("<style data-deck-stage>");
    expect(html).toContain("<script data-deck-stage>");
    expect(html).toContain("<!-- credit line -->");
    expect(hostDirectiveFindings(html)).toEqual([]);
  });

  it("takes only the stage's style and script from the starter file", () => {
    const { style, script } = stageBlocks(STAGE_HTML);
    expect(style.startsWith("<style data-deck-stage>")).toBe(true);
    expect(style.endsWith("</style>")).toBe(true);
    expect(script.startsWith("<script data-deck-stage>")).toBe(true);
    expect(script.endsWith("</script>")).toBe(true);
    const { html } = adaptDeckExample(
      "<html><head><title>Quarterly</title></head><body><div class='d'><section class='s'>a</section></div></body></html>",
      { root: "div.d", slide: "section.s" },
      STAGE_HTML,
      "c"
    );
    expect(html.match(/<!doctype/gi) ?? []).toHaveLength(0);
    expect(html.match(/<title>/g)).toHaveLength(1);
    expect(html.match(/<\/body>/g)).toHaveLength(1);
    expect(html).not.toContain("Deck title");
    expect(html.indexOf(style)).toBeLessThan(html.indexOf("</head>"));
    expect(html.indexOf(script)).toBeLessThan(html.indexOf("</body>"));
  });

  it("wraps body-level slides in a stage and fails loudly on a wrong config", () => {
    const { html, slides } = adaptDeckExample(
      "<html><head></head><body><section class='slide'>a</section><section class='slide'>b</section></body></html>",
      { root: "body", slide: "section.slide" },
      STAGE_HTML,
      "c"
    );
    expect(slides).toBe(2);
    expect(html).toMatch(/<div data-deck>\s*<section class='slide' data-slide>a<\/section>/);
    expect(() =>
      adaptDeckExample(
        "<html><body><main></main></body></html>",
        { root: "div.deck", slide: "section" },
        STAGE_HTML,
        "c"
      )
    ).toThrow(/root div\.deck not found/);
  });

  it("only rewrites the example of a template that declares a deck", () => {
    const html = Buffer.from('<html><body><p data-od-id="x">y</p></body></html>');
    expect(
      stagedText(pin, "open-design", "design-templates/pricing-page/example.html", html, STAGE_HTML)
    ).toBe("<html><body><p>y</p></body></html>");
    expect(stagedText(pin, "open-design", "LICENSE", Buffer.from("x"), STAGE_HTML)).toBeNull();
  });

  it("claims of the host's linter are rewritten, and a surviving claim is a finding", () => {
    const claim = "Rules the daemon's `lint-artifact` linter blocks.\n";
    expect(hostDirectiveFindings(claim)).toHaveLength(1);
    expect(hostDirectiveFindings("Mark it (guidance, not auto-checked).")).toHaveLength(1);
    expect(hostDirectiveFindings("Plain advice about type.")).toEqual([]);
    const staged = sanitizeUpstreamMarkdown(
      "These are the patterns the linter blocks at P0 (must-fix):\n- **Blob** *(guidance, not\n  auto-checked)* — meaningless geometry.\n"
    );
    expect(staged).toBe(
      "These are the P0 patterns (must-fix):\n- **Blob** — meaningless geometry.\n"
    );
  });

  // The pinned craft notes are staged into every skill: none may say a
  // checker Mokun lacks polices them. Reads the fetched cache when present.
  it("stages the pinned craft notes without claims of a host linter", () => {
    const craft = readdirSyncIf(path.join(ROOT, ".cache/design-pack", pin.craft.source)).flatMap(
      (rev) => {
        const dir = path.join(ROOT, ".cache/design-pack", pin.craft.source, rev, pin.craft.path);
        return existsSync(dir) ? pin.craft.files.map((file) => path.join(dir, file)) : [];
      }
    );
    for (const file of craft.filter((entry) => existsSync(entry))) {
      const staged = sanitizeUpstreamMarkdown(readFileSync(file, "utf8"));
      expect(hostDirectiveFindings(staged), path.basename(file)).toEqual([]);
    }
  });

  it("renames host attributes a page's own styles select by instead of dropping them", () => {
    expect(
      sanitizeUpstreamHtml(
        '<style>.s[data-od-id="hero"]{padding:9px}</style><div class="s" data-od-id="hero">'
      )
    ).toBe('<style>.s[data-tpl-id="hero"]{padding:9px}</style><div class="s" data-tpl-id="hero">');
  });

  it("finds the deck root outside comments and drops the upstream preamble", () => {
    const html =
      '<!doctype html>\n<!--\n  Pick a theme via `<body data-theme="x">`; do not touch the script.\n-->\n<html><head></head>' +
      '<body data-theme="a"><section class="slide">1</section><section class="slide">2</section></body></html>';
    const { html: out, slides } = adaptDeckExample(
      html,
      { root: "body", slide: "section.slide" },
      STAGE_HTML,
      "credit"
    );
    expect(slides).toBe(2);
    expect(out).not.toContain("do not touch the script");
    expect(out).toContain('<body data-theme="a">\n<div data-deck>');
  });

  it("keeps a deck's library scripts and its content-drawing script slice", () => {
    const html =
      '<html><head><script src="https://cdn.jsdelivr.net/npm/chart.js@4/chart.js"></script></head><body>' +
      '<div class="deck"><section class="slide"><canvas id="c"></canvas></section></div>' +
      "<script>function show(i){}\ndocument.onkeydown=show;\n// Charts\nnew Chart(c, {$x: 1});\nshow(0);</script></body></html>";
    const { html: out } = adaptDeckExample(
      html,
      {
        root: "div.deck",
        slide: "section.slide",
        keep: { libraries: true, from: "// Charts", to: "show(0);", append: "draw();" }
      },
      STAGE_HTML,
      "credit"
    );
    expect(out).toContain(
      '<script src="https://cdn.jsdelivr.net/npm/chart.js@4/chart.js"></script>'
    );
    expect(out).toMatch(/new Chart\(c, \{\$x: 1\}\);\s*draw\(\);/);
    expect(out).not.toContain("onkeydown");
    expect(() => keptDeckScripts(html, { from: "// missing" })).toThrow(/no inline script/);
  });

  it("replaces the Tailwind Play CDN with the committed utilities", () => {
    const html =
      '<head><script src="https://cdn.tailwindcss.com"></script></head><b class="p-4">x</b>';
    expect(portTailwindPage(html, ".p-4{padding:1rem}\n")).toBe(
      '<head><style data-tailwind-port>\n.p-4{padding:1rem}\n</style></head><b class="p-4">x</b>'
    );
    expect(() => portTailwindPage("<head></head>", "")).toThrow(/no Tailwind Play CDN/);
  });

  it("stages a template's named example file as example.html", () => {
    const template = {
      id: "clip",
      outputType: "animation",
      source: "open-design",
      path: "skills/clip",
      files: ["assets/template.html"],
      example: "assets/template.html"
    };
    const local = { ...pin, templates: [template] };
    expect(templateExampleFile(template)).toBe("assets/template.html");
    expect(packTargets(local, "open-design", "skills/clip/assets/template.html")).toEqual([
      "skills/design-animation/templates/clip/example.html"
    ]);
  });
});

describe("front-matter lists", () => {
  it("reads a block list, an inline list and a missing key", () => {
    const text =
      '---\ntitle: T\nfonts:\n  - Inter-var.woff\n  - "Poppins-700.woff"\nnext: x\n---\nbody\n- not-a-font';
    expect(frontmatterList(text, "fonts")).toEqual(["Inter-var.woff", "Poppins-700.woff"]);
    expect(frontmatterList("---\nfonts: [A.woff, 'B.woff']\n---\n", "fonts")).toEqual([
      "A.woff",
      "B.woff"
    ]);
    expect(frontmatterList("---\ntitle: T\n---\n", "fonts")).toEqual([]);
    expect(frontmatterList("no front matter\n  - x", "fonts")).toEqual([]);
  });
});

describe("stageDesignPack", () => {
  function fixtureRoot({ guide = true, hostLine = false, mobileHtml } = {}) {
    const root = makeTempDirSync("design-pack-");
    const files = {
      "design-templates/mobile-app/example.html":
        mobileHtml ?? '<html><body data-od-id="x">App</body></html>',
      "design-templates/deck/example.html":
        '<html><head></head><body><div class="deck"><section class="slide">1</section></div><script>nav()</script></body></html>',
      "design-systems/minimal/DESIGN.md": "## Color\n`#123456`",
      "design-systems/minimal/tokens.css": "/* paste it */:root{}",
      "design-systems/minimal/manifest.json": '{"name":"Minimal"}',
      "craft/color.md": hostLine ? "color\nRun this before emitting `<artifact>`.\n" : "color\n",
      ...Object.fromEntries(
        CODE_CRAFT_NOTES.filter((note) => note !== "color.md").map((note) => [
          `craft/${note}`,
          `${note}\n`
        ])
      ),
      LICENSE: "Apache"
    };
    const fixturePin = {
      sources: {
        "open-design": {
          repo: "o/d",
          revision: "abc",
          license: "Apache-2.0",
          licenseFile: "LICENSE"
        }
      },
      templates: [
        {
          id: "mobile-app",
          outputType: "app_mockup",
          source: "open-design",
          path: "design-templates/mobile-app",
          files: ["example.html"]
        },
        {
          id: "deck",
          outputType: "deck",
          source: "open-design",
          path: "design-templates/deck",
          files: ["example.html"],
          origin: { repo: "someone/decks", license: "MIT" },
          deck: { root: "div.deck", slide: "section.slide" }
        }
      ],
      designSystems: {
        source: "open-design",
        files: ["DESIGN.md", "tokens.css"],
        catalogFiles: ["manifest.json"],
        ids: ["minimal"]
      },
      craft: {
        source: "open-design",
        path: "craft",
        files: ["color.md", ...CODE_CRAFT_NOTES.filter((note) => note !== "color.md")]
      },
      fileDigests: Object.fromEntries(
        Object.entries(files).map(([rel, text]) => [
          `open-design/${rel}`,
          sha256Buffer(Buffer.from(text))
        ])
      )
    };
    mkdirSync(path.join(root, "scripts"), { recursive: true });
    writeFileSync(path.join(root, DESIGN_PACK_PIN), JSON.stringify(fixturePin));
    const authored = path.join(root, DESIGN_PACK_AUTHORED);
    for (const skill of Object.values(OUTPUT_TYPE_SKILLS)) {
      const dir = path.join(authored, "skills", skill);
      mkdirSync(dir, { recursive: true });
      writeFileSync(path.join(dir, "SKILL.md"), `---\nname: ${skill}\n---\n`);
    }
    for (const [skill, id] of [
      ["design-app-mockup", "mobile-app"],
      ["design-deck", "deck"]
    ]) {
      if (!guide && id === "deck") continue;
      const dir = path.join(authored, "skills", skill, "templates", id);
      mkdirSync(dir, { recursive: true });
      writeFileSync(
        path.join(dir, "GUIDE.md"),
        `---\ntitle: ${id} look\ndescription: d\n---\nGuide`
      );
    }
    const acme = path.join(authored, "design-systems", "acme");
    mkdirSync(acme, { recursive: true });
    writeFileSync(path.join(acme, "DESIGN.md"), "# Acme\n> Quiet by default.\n");
    writeFileSync(
      path.join(acme, "tokens.css"),
      ":root { --bg: #fff; --fg: #111; --accent: #33f; }"
    );
    writeFileSync(path.join(acme, "LICENSE"), "MIT License text");
    writeFileSync(
      path.join(acme, "source.json"),
      JSON.stringify({
        name: "Acme UI",
        category: "Open-source system",
        license: "MIT",
        repo: "acme/ui",
        revision: "0".repeat(40),
        copyright: "Copyright (c) Acme"
      })
    );
    mkdirSync(path.join(authored, "shared"), { recursive: true });
    writeFileSync(path.join(authored, "shared", "workflow.md"), "w");
    cpSync(path.join(AUTHORED, EVERY_DESIGN), path.join(authored, EVERY_DESIGN));
    mkdirSync(path.join(authored, "parts"), { recursive: true });
    for (const part of Object.keys(SKILL_PARTS)) {
      writeFileSync(
        path.join(authored, "parts", part),
        part === "deck-stage.html" ? STAGE_HTML : part
      );
    }
    // The code skill rewrites the real notes, so the fixture carries them as they are.
    cpSync(path.join(AUTHORED, "code-skill"), path.join(authored, "code-skill"), {
      recursive: true
    });
    for (const { from } of CODE_REFERENCES) {
      cpSync(path.join(AUTHORED, from), path.join(authored, from));
    }
    return { root, files };
  }

  const fakeFetch =
    (files, tamper = false) =>
    async (url) => {
      const rel = url.split("/abc/")[1];
      const text = tamper ? `${files[rel]}!` : files[rel];
      return {
        ok: text !== undefined,
        status: text === undefined ? 404 : 200,
        arrayBuffer: async () => Buffer.from(text ?? "")
      };
    };

  it("stages skills, guides, parts, rewritten templates, systems, catalog and notice", async () => {
    const { root, files } = fixtureRoot();
    const dest = path.join(root, "out");
    const result = await stageDesignPack({
      root,
      runtimeDest: dest,
      strict: true,
      log: () => {},
      fetchImpl: fakeFetch(files)
    });
    expect(result.staged).toBe(true);
    const pack = path.join(dest, "design-pack");
    const read = (rel) => readFileSync(path.join(pack, rel), "utf8");
    expect(read("skills/design-app-mockup/templates/mobile-app/GUIDE.md")).toContain("Guide");
    expect(read("skills/design-app-mockup/templates/mobile-app/example.html")).toBe(
      `<style>${PAGE_BACKGROUND_RULE}</style>\n<html><body>App</body></html>`
    );
    const deck = read("skills/design-deck/templates/deck/example.html");
    expect(deck).toContain("data-deck");
    expect(deck).not.toContain("nav()");
    expect(deck).toContain("someone/decks (MIT)");
    expect(existsSync(path.join(pack, "skills/design-deck/references/workflow.md"))).toBe(true);
    expect(existsSync(path.join(pack, "skills/design-deck/references/deck-stage.html"))).toBe(true);
    expect(existsSync(path.join(pack, "skills/design-html-email/references/icons.md"))).toBe(false);
    expect(existsSync(path.join(pack, "skills/design-deck/references/craft/color.md"))).toBe(true);
    expect(readdirSync(path.join(pack, "design-systems/minimal")).sort()).toEqual([
      "DESIGN.md",
      "tokens.css"
    ]);
    expect(read("design-systems/minimal/tokens.css")).not.toContain("paste");
    const index = JSON.parse(read("index.json"));
    expect(index.designSystems[0]).toMatchObject({ id: "minimal", title: "Minimal" });
    expect(index.templates.map((t) => [t.id, t.title])).toEqual([
      ["mobile-app", "mobile-app look"],
      ["deck", "deck look"]
    ]);
    expect(read("design-systems/acme/tokens.css")).toContain("--accent");
    expect(read("licenses/design-system-acme-LICENSE")).toBe("MIT License text");
    expect(index.designSystems.at(-1)).toMatchObject({
      id: "acme",
      title: "Acme UI"
    });
    expect(read("NOTICE.md")).toContain("https://github.com/acme/ui");
    expect(read("NOTICE.md")).toContain("o/d");
    expect(read("NOTICE.md")).toContain("someone/decks");
    expect(existsSync(path.join(pack, "licenses/open-design-LICENSE"))).toBe(true);
  });

  it("ends every output type's skill with how to draft and how to talk to the person", async () => {
    const { root, files } = fixtureRoot();
    const dest = path.join(root, "out");
    await stageDesignPack({
      root,
      runtimeDest: dest,
      strict: true,
      log: () => {},
      fetchImpl: fakeFetch(files)
    });
    const closing = readFileSync(path.join(AUTHORED, EVERY_DESIGN), "utf8");
    for (const skill of Object.values(OUTPUT_TYPE_SKILLS)) {
      const staged = readFileSync(
        path.join(dest, "design-pack", "skills", skill, "SKILL.md"),
        "utf8"
      );
      expect(staged.endsWith(closing)).toBe(true);
    }
  });

  it("stages the code surface's design skill beside the output types' skills, outside the catalog", async () => {
    const { root, files } = fixtureRoot();
    const dest = path.join(root, "out");
    await stageDesignPack({
      root,
      runtimeDest: dest,
      strict: true,
      log: () => {},
      fetchImpl: fakeFetch(files)
    });
    const skill = path.join(dest, "design-pack", "skills", CODE_SKILL_ID);
    expect(readFrontmatter(readFileSync(path.join(skill, "SKILL.md"), "utf8")).data).toMatchObject({
      name: CODE_SKILL_ID,
      mode: "code"
    });
    expect(readFileSync(path.join(skill, "references/craft/color.md"), "utf8")).toBe("color\n");
    expect(existsSync(path.join(skill, "references/page-tokens.md"))).toBe(true);
    const index = JSON.parse(readFileSync(path.join(dest, "design-pack", "index.json"), "utf8"));
    expect(Object.values(index.outputTypes).map((type) => type.skill)).not.toContain(CODE_SKILL_ID);
  });

  it("fails staging when a part names a file its skill does not ship", async () => {
    const { root, files } = fixtureRoot();
    const part = path.join(root, DESIGN_PACK_AUTHORED, "parts", "motion.md");
    writeFileSync(part, "A paused timeline (`references/animejs.md`) does this.");
    await expect(
      stageDesignPack({
        root,
        runtimeDest: path.join(root, "out"),
        strict: true,
        log: () => {},
        fetchImpl: fakeFetch(files)
      })
    ).rejects.toThrow(/skills\/design-website\/references\/motion\.md:1: references\/animejs\.md/);
  });

  describe("template token contract", () => {
    const MOBILE =
      "<html><head><style>:root{--paper:#123456;--pad:8px}body{color:#123456;background:#fafafa}</style></head><body>App</body></html>";
    const rolesFile = (root, skill, id) =>
      path.join(root, DESIGN_PACK_AUTHORED, "skills", skill, "templates", id, "roles.json");
    const stage = (ctx, logs = [], rolesDrafts = null) =>
      stageDesignPack({
        root: ctx.root,
        runtimeDest: path.join(ctx.root, "out"),
        strict: true,
        rolesDrafts,
        log: (line) => logs.push(line),
        fetchImpl: fakeFetch(ctx.files)
      });
    const staged = (ctx, rel) => readFileSync(path.join(ctx.root, "out/design-pack", rel), "utf8");

    it("stages a roles draft in place of the authored roles.json", async () => {
      const ctx = fixtureRoot({ mobileHtml: MOBILE });
      writeFileSync(
        rolesFile(ctx.root, "design-app-mockup", "mobile-app"),
        JSON.stringify({ colors: { "#123456": "fg" } })
      );
      const drafts = path.join(ctx.root, "drafts");
      mkdirSync(path.join(drafts, "design-app-mockup"), { recursive: true });
      writeFileSync(
        path.join(drafts, "design-app-mockup", "mobile-app.json"),
        JSON.stringify({ colors: { "#123456": "fg", "#fafafa": "bg" } })
      );
      await stage(ctx, [], drafts);
      const html = staged(ctx, "skills/design-app-mockup/templates/mobile-app/example.html");
      expect(html).toContain("body{color:var(--fg);background:var(--bg)}");
    });

    it("binds a pinned example to its roles.json and does not stage the file", async () => {
      const ctx = fixtureRoot({ mobileHtml: MOBILE });
      writeFileSync(
        rolesFile(ctx.root, "design-app-mockup", "mobile-app"),
        JSON.stringify({ colors: { "#123456": "fg", "#fafafa": "bg" } })
      );
      await stage(ctx);
      const html = staged(ctx, "skills/design-app-mockup/templates/mobile-app/example.html");
      expect(html).toContain("@layer defaults{:root{--paper:var(--fg);--pad:8px;--fg: #123456");
      expect(html).toContain("body{color:var(--fg);background:var(--bg)}");
      expect(
        existsSync(
          path.join(
            ctx.root,
            "out/design-pack/skills/design-app-mockup/templates/mobile-app/roles.json"
          )
        )
      ).toBe(false);
    });

    it("fails staging for a roles.json that leaves a literal unbound", async () => {
      const ctx = fixtureRoot({ mobileHtml: MOBILE });
      writeFileSync(
        rolesFile(ctx.root, "design-app-mockup", "mobile-app"),
        JSON.stringify({ colors: { "#123456": "fg" } })
      );
      await expect(stage(ctx)).rejects.toThrow(
        /design-app-mockup\/mobile-app:\n\s+3: body background: #fafafa/
      );
    });

    it("fails staging for a template without a roles.json that breaks the contract", async () => {
      const ctx = fixtureRoot({ mobileHtml: MOBILE });
      await expect(stage(ctx)).rejects.toThrow(
        /design-app-mockup\/mobile-app:\n[\s\S]*3: body background: #fafafa/
      );
    });

    it("refuses an upstream example that claims to be viewer chrome", async () => {
      const ctx = fixtureRoot({ mobileHtml: "<html><style data-mokun-chrome>a{}</style></html>" });
      await expect(stage(ctx)).rejects.toThrow(
        /design-app-mockup\/mobile-app carries data-mokun-chrome/
      );
    });

    it("marks the composed deck stage as chrome", async () => {
      const ctx = fixtureRoot();
      await stage(ctx);
      const deck = staged(ctx, "skills/design-deck/templates/deck/example.html");
      expect(deck).toContain("<style data-deck-stage data-mokun-chrome>");
      expect(deck).toContain("<script data-deck-stage>");
    });

    it("binds and checks an authored example", async () => {
      const ctx = fixtureRoot();
      const dir = path.join(ctx.root, DESIGN_PACK_AUTHORED, "skills/design-website/templates/own");
      mkdirSync(dir, { recursive: true });
      writeFileSync(path.join(dir, "GUIDE.md"), "---\ntitle: Own\ndescription: d\n---\n");
      writeFileSync(path.join(dir, "roles.json"), "{}");
      writeFileSync(
        path.join(dir, "example.html"),
        "<html><head><style>:root{--bg:#fff}body{color:#123456}</style></head><body></body></html>"
      );
      await expect(stage(ctx)).rejects.toThrow(/design-website\/own:\n\s+3: body color: #123456/);
      writeFileSync(
        path.join(dir, "example.html"),
        "<html><head><style>:root{--bg:#fff;--fg:#123456}body{color:var(--fg)}</style></head><body></body></html>"
      );
      await stage(ctx);
      const html = staged(ctx, "skills/design-website/templates/own/example.html");
      expect(html).toContain("@layer defaults{:root{--bg:#fff;--fg:#123456;}}");
      expect(
        existsSync(
          path.join(ctx.root, "out/design-pack/skills/design-website/templates/own/roles.json")
        )
      ).toBe(false);
    });
  });

  describe("pinned libraries and fonts", () => {
    const MIN_JS = 'var anime={};/* <artifact id="x"> */';
    const WOFF = Buffer.from([0x77, 0x4f, 0x46, 0x46, 0xff, 0xfe, 0x00, 0x3c, 0x61, 0x72, 0x74]);
    const LICENSES_MD = "# Fonts\nThe daemon of <artifact> stays as shipped.\r\n";

    /** The fixture plus an Anime.js-style library and a fonts folder (bytes keyed by upstream path). */
    function withAssets(ctx) {
      const assets = {
        "dist/bundles/anime.umd.min.js": Buffer.from(MIN_JS),
        "LICENSE.md": Buffer.from("MIT Julian"),
        "fonts/Inter-var.woff": WOFF,
        "fonts/index.json": Buffer.from(
          JSON.stringify([
            { file: "Inter-var.woff", family: "Inter", style: "normal", weight: "100 900" }
          ])
        ),
        "fonts/LICENSES.md": Buffer.from(LICENSES_MD),
        "fonts/OFL.txt": Buffer.from("SIL OPEN FONT LICENSE Version 1.1")
      };
      const pinPath = path.join(ctx.root, DESIGN_PACK_PIN);
      const fixturePin = JSON.parse(readFileSync(pinPath, "utf8"));
      fixturePin.sources.animejs = {
        repo: "j/anime",
        revision: "abc",
        license: "MIT",
        licenseFile: "LICENSE.md",
        attribution: "Anime.js (j/anime), Copyright (c) Julian Garnier"
      };
      fixturePin.sources["huashu-motion"] = { repo: "h/motion", revision: "abc", license: "MIT" };
      fixturePin.libraries = [
        {
          source: "animejs",
          path: "dist/bundles",
          files: ["anime.umd.min.js"],
          skills: ["design-animation", "design-object-3d"]
        }
      ];
      fixturePin.fonts = {
        source: "huashu-motion",
        path: "fonts",
        files: ["Inter-var.woff", "index.json", "LICENSES.md", "OFL.txt"],
        skills: ["design-animation", "design-object-3d"]
      };
      const owner = (rel) => (rel.startsWith("fonts/") ? "huashu-motion" : "animejs");
      for (const [rel, bytes] of Object.entries(assets)) {
        fixturePin.fileDigests[`${owner(rel)}/${rel}`] = sha256Buffer(bytes);
      }
      writeFileSync(pinPath, JSON.stringify(fixturePin));
      return { ...ctx, pin: fixturePin, files: { ...ctx.files, ...assets } };
    }

    const stage = (ctx, fetchImpl) =>
      stageDesignPack({
        root: ctx.root,
        runtimeDest: path.join(ctx.root, "out"),
        strict: true,
        log: () => {},
        fetchImpl: fetchImpl ?? fakeFetch(ctx.files)
      });
    const fakeFetchBytes = (files, tamper) => async (url) => {
      const bytes = files[url.split("/abc/")[1]];
      return {
        ok: bytes !== undefined,
        status: bytes === undefined ? 404 : 200,
        arrayBuffer: async () =>
          Buffer.concat([Buffer.from(bytes ?? ""), tamper ? Buffer.from("!") : Buffer.alloc(0)])
      };
    };

    it("stages the library and its license beside it, for the listed skills only", async () => {
      const ctx = withAssets(fixtureRoot());
      await stage(ctx, fakeFetchBytes(ctx.files));
      const pack = path.join(ctx.root, "out", "design-pack");
      for (const skill of ["design-animation", "design-object-3d"]) {
        const vendor = path.join(pack, "skills", skill, "references", "vendor");
        expect(readdirSync(vendor).sort()).toEqual([
          "anime.umd.min.js",
          "animejs-LICENSE.md",
          "motion-kit.js"
        ]);
        expect(readFileSync(path.join(vendor, "anime.umd.min.js"), "utf8")).toBe(MIN_JS);
      }
      expect(existsSync(path.join(pack, "skills/design-deck/references/vendor"))).toBe(false);
      expect(readFileSync(path.join(pack, "licenses/animejs-LICENSE"), "utf8")).toBe("MIT Julian");
    });

    it("stages fonts byte for byte to the pack root and the listed skills only", async () => {
      const ctx = withAssets(fixtureRoot());
      await stage(ctx, fakeFetchBytes(ctx.files));
      const pack = path.join(ctx.root, "out", "design-pack");
      const want = ["Inter-var.woff", "LICENSES.md", "OFL.txt", "index.json"];
      for (const dir of [
        "fonts",
        "skills/design-animation/fonts",
        "skills/design-object-3d/fonts"
      ]) {
        // The README is generated for the skills only; the pack root keeps the pinned files.
        expect(readdirSync(path.join(pack, dir)).sort()).toEqual(
          dir === "fonts" ? want : [...want, "README.md"].sort()
        );
        expect(readFileSync(path.join(pack, dir, "Inter-var.woff")).equals(WOFF)).toBe(true);
        // Not sanitized: the CRLF and the host-looking line survive.
        expect(readFileSync(path.join(pack, dir, "LICENSES.md"), "utf8")).toBe(LICENSES_MD);
      }
      expect(existsSync(path.join(pack, "skills/design-deck/fonts"))).toBe(false);
    });

    it("writes a fonts README into the listed skills from the fonts' index", async () => {
      const ctx = withAssets(fixtureRoot());
      await stage(ctx, fakeFetchBytes(ctx.files));
      const pack = path.join(ctx.root, "out", "design-pack");
      for (const skill of ["design-animation", "design-object-3d"]) {
        const readme = readFileSync(path.join(pack, "skills", skill, "fonts", "README.md"), "utf8");
        expect(readme).toContain("| Inter | 100 900 | `fonts/Inter-var.woff` |");
        expect(readme).toContain(
          "read_skill_file path=fonts/Inter-var.woff to=artifacts/<name>/assets/fonts/Inter-var.woff"
        );
      }
      expect(existsSync(path.join(pack, "skills/design-deck/fonts/README.md"))).toBe(false);
    });

    it("fails staging when the fonts' index is not a list of font entries", async () => {
      const ctx = withAssets(fixtureRoot());
      const bad = Buffer.from('{"fonts":["Inter"]}');
      const files = { ...ctx.files, "fonts/index.json": bad };
      const pinPath = path.join(ctx.root, DESIGN_PACK_PIN);
      const pinned = JSON.parse(readFileSync(pinPath, "utf8"));
      pinned.fileDigests["huashu-motion/fonts/index.json"] = sha256Buffer(bad);
      writeFileSync(pinPath, JSON.stringify(pinned));
      await expect(stage(ctx, fakeFetchBytes(files))).rejects.toThrow(/fonts\/index\.json/);
    });

    it("scans neither the binaries nor the vendored text for host directives", async () => {
      const ctx = withAssets(fixtureRoot());
      // The minified library and the fonts' markdown both carry lines a scan would flag.
      expect(hostDirectiveFindings(MIN_JS)).not.toEqual([]);
      expect(hostDirectiveFindings(LICENSES_MD)).not.toEqual([]);
      await expect(stage(ctx, fakeFetchBytes(ctx.files))).resolves.toMatchObject({ staged: true });
    });

    it("lists the library and the fonts in NOTICE.md", async () => {
      const ctx = withAssets(fixtureRoot());
      await stage(ctx, fakeFetchBytes(ctx.files));
      const notice = readFileSync(path.join(ctx.root, "out", "design-pack", "NOTICE.md"), "utf8");
      expect(notice).toContain("## Bundled libraries");
      expect(notice).toContain("`anime.umd.min.js` — Anime.js (j/anime)");
      expect(notice).toContain("`animejs-LICENSE.md`");
      expect(notice).toContain("## Fonts");
      expect(notice).toContain("SIL Open Font License 1.1");
      expect(notice).toContain("`fonts/LICENSES.md`");
    });

    it("fails on a library or font digest mismatch", async () => {
      const ctx = withAssets(fixtureRoot());
      await expect(stage(ctx, fakeFetchBytes(ctx.files, true))).rejects.toThrow(/digest mismatch/);
    });

    it("fails when a listed file is missing upstream or has no digest", async () => {
      const ctx = withAssets(fixtureRoot());
      const gone = { ...ctx.files };
      delete gone["fonts/OFL.txt"];
      await expect(stage(ctx, fakeFetchBytes(gone))).rejects.toThrow(/fonts\/OFL\.txt: HTTP 404/);
      const pinPath = path.join(ctx.root, DESIGN_PACK_PIN);
      const unpinned = { ...ctx.pin, fileDigests: { ...ctx.pin.fileDigests } };
      delete unpinned.fileDigests["huashu-motion/fonts/Inter-var.woff"];
      writeFileSync(pinPath, JSON.stringify(unpinned));
      await expect(stage(ctx, fakeFetchBytes(ctx.files))).rejects.toThrow(
        /huashu-motion\/fonts\/Inter-var\.woff has no digest/
      );
    });

    /** An authored animation template whose guide names `fonts` (example.html beside it). */
    function withAuthoredTemplate(ctx, fonts) {
      const dir = path.join(
        ctx.root,
        DESIGN_PACK_AUTHORED,
        "skills/design-animation/templates/spin"
      );
      mkdirSync(dir, { recursive: true });
      const list = fonts.map((name) => `  - ${name}`).join("\n");
      writeFileSync(
        path.join(dir, "GUIDE.md"),
        `---\ntitle: Spin\ndescription: A spin.\nfonts:\n${list}\n---\nGuide`
      );
      writeFileSync(path.join(dir, "example.html"), "<html><body>spin</body></html>");
      return ctx;
    }

    it("copies the fonts an authored template names beside its example, byte for byte", async () => {
      const ctx = withAuthoredTemplate(withAssets(fixtureRoot()), ["Inter-var.woff"]);
      await stage(ctx, fakeFetchBytes(ctx.files));
      const pack = path.join(ctx.root, "out", "design-pack");
      const template = path.join(pack, "skills/design-animation/templates/spin");
      expect(readdirSync(template).sort()).toEqual(["GUIDE.md", "assets", "example.html"]);
      expect(readdirSync(path.join(template, "assets/fonts"))).toEqual(["Inter-var.woff"]);
      expect(readFileSync(path.join(template, "assets/fonts/Inter-var.woff")).equals(WOFF)).toBe(
        true
      );
      const index = JSON.parse(readFileSync(path.join(pack, "index.json"), "utf8"));
      expect(index.templates.find((t) => t.id === "spin")).toMatchObject({
        title: "Spin",
        source: "mokun",
        example: "templates/spin/example.html"
      });
    });

    it("stages no fonts folder for a template that names none", async () => {
      const ctx = withAuthoredTemplate(withAssets(fixtureRoot()), []);
      await stage(ctx, fakeFetchBytes(ctx.files));
      const template = path.join(
        ctx.root,
        "out/design-pack/skills/design-animation/templates/spin"
      );
      expect(existsSync(path.join(template, "assets"))).toBe(false);
    });

    it("fails staging when a template names a font the pin does not list", async () => {
      const unknown = withAuthoredTemplate(withAssets(fixtureRoot()), ["Nope-400.woff"]);
      await expect(stage(unknown, fakeFetchBytes(unknown.files))).rejects.toThrow(
        /template design-animation\/spin names unknown font Nope-400\.woff/
      );
      const traversal = withAuthoredTemplate(withAssets(fixtureRoot()), ["../Inter-var.woff"]);
      await expect(stage(traversal, fakeFetchBytes(traversal.files))).rejects.toThrow(
        /names unknown font/
      );
      const noFonts = withAuthoredTemplate(fixtureRoot(), ["Inter-var.woff"]);
      await expect(stage(noFonts)).rejects.toThrow(/names unknown font Inter-var\.woff/);
    });

    it("rejects a skill the pack does not have", () => {
      const bad = { ...pin, fonts: { ...pin.fonts, skills: ["design-nope"] } };
      expect(() => packTargets(bad, "huashu-motion", "fonts/Inter-var.woff")).toThrow(
        /unknown skills design-nope/
      );
    });
  });

  it("stages one Apache-2.0 text for the derived works under it", async () => {
    const { root, files } = fixtureRoot();
    const pinPath = path.join(root, DESIGN_PACK_PIN);
    const fixturePin = JSON.parse(readFileSync(pinPath, "utf8"));
    fixturePin.derived = [
      { name: "skill", repo: "a/b", revision: "1".repeat(40), license: "Apache-2.0", usedFor: "x" }
    ];
    writeFileSync(pinPath, JSON.stringify(fixturePin));
    const dest = path.join(root, "out");
    const stage = () =>
      stageDesignPack({
        root,
        runtimeDest: dest,
        strict: true,
        log: () => {},
        fetchImpl: fakeFetch(files)
      });
    await expect(stage()).rejects.toThrow(/Apache-2\.0\.txt missing/);
    mkdirSync(path.join(root, DESIGN_PACK_AUTHORED, "licenses"), { recursive: true });
    writeFileSync(
      path.join(root, DESIGN_PACK_AUTHORED, "licenses", "Apache-2.0.txt"),
      "Apache text"
    );
    await stage();
    const pack = path.join(dest, "design-pack");
    expect(readFileSync(path.join(pack, "licenses/apache-2.0-LICENSE"), "utf8")).toBe(
      "Apache text"
    );
    expect(readFileSync(path.join(pack, "NOTICE.md"), "utf8")).toContain(
      "License text: `licenses/apache-2.0-LICENSE`"
    );
  });

  it("drops host lines from upstream markdown", async () => {
    const { root, files } = fixtureRoot({ hostLine: true });
    const dest = path.join(root, "out");
    await stageDesignPack({
      root,
      runtimeDest: dest,
      strict: true,
      log: () => {},
      fetchImpl: fakeFetch(files)
    });
    expect(
      readFileSync(
        path.join(dest, "design-pack/skills/design-deck/references/craft/color.md"),
        "utf8"
      )
    ).toBe("color\n");
  });

  it("refuses a template without an authored guide", async () => {
    const { root, files } = fixtureRoot({ guide: false });
    await expect(
      stageDesignPack({
        root,
        runtimeDest: path.join(root, "out"),
        strict: true,
        log: () => {},
        fetchImpl: fakeFetch(files)
      })
    ).rejects.toThrow(/template deck has no authored GUIDE\.md/);
  });

  it("fails on a digest mismatch even when not strict", async () => {
    const { root, files } = fixtureRoot();
    await expect(
      stageDesignPack({
        root,
        runtimeDest: path.join(root, "out"),
        log: () => {},
        fetchImpl: fakeFetch(files, true)
      })
    ).rejects.toThrow(/digest mismatch/);
  });

  it("skips the pack on a download failure unless strict", async () => {
    const { root } = fixtureRoot();
    const offline = async () => {
      throw new Error("getaddrinfo ENOTFOUND raw.githubusercontent.com");
    };
    const result = await stageDesignPack({
      root,
      runtimeDest: path.join(root, "out"),
      log: () => {},
      fetchImpl: offline
    });
    expect(result.staged).toBe(false);
    await expect(
      stageDesignPack({
        root,
        runtimeDest: path.join(root, "out"),
        strict: true,
        log: () => {},
        fetchImpl: offline
      })
    ).rejects.toThrow(/ENOTFOUND/);
  });
});

describe("authored open-source design systems", () => {
  const upstreamIds = pin.designSystems.ids;
  const systems = readAuthoredSystems(AUTHORED, upstreamIds);

  it("ships each system with its license, source and the token roles the pack reads", () => {
    for (const { id, source } of systems) {
      const base = path.join(AUTHORED, "design-systems", id);
      expect(source.revision, id).toMatch(/^[0-9a-f]{40}$/);
      expect(source.license, id).toMatch(/^(MIT|Apache-2\.0|CC0-1\.0|BSD-3-Clause)$/);
      expect(readFileSync(path.join(base, "LICENSE"), "utf8").length, id).toBeGreaterThan(500);
      const tokens = readFileSync(path.join(base, "tokens.css"), "utf8");
      for (const role of ["bg", "fg", "accent", "surface", "border", "font-body", "space-4"]) {
        expect(tokens, `${id} --${role}`).toMatch(new RegExp(`--${role}:`));
      }
      expect(readFileSync(path.join(base, "DESIGN.md"), "utf8"), id).toMatch(/^# /m);
    }
  });

  it("names each system in the notice and refuses an incomplete or shadowing one", () => {
    const notice = buildNotice(pin, systems);
    for (const { id, source } of systems) {
      expect(notice).toContain(`https://github.com/${source.repo}`);
      expect(notice).toContain(`licenses/design-system-${id}-LICENSE`);
    }
  });

  it("refuses an incomplete system and one that shadows an upstream system", () => {
    const root = makeTempDirSync();
    const dir = path.join(root, "design-systems", "acme");
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, "DESIGN.md"), "# Acme");
    expect(() => readAuthoredSystems(root)).toThrow(/no tokens\.css/);
    for (const file of ["tokens.css", "LICENSE"]) writeFileSync(path.join(dir, file), "x");
    writeFileSync(path.join(dir, "source.json"), JSON.stringify({ name: "Acme" }));
    expect(() => readAuthoredSystems(root)).toThrow(/lacks category, license/);
    writeFileSync(
      path.join(dir, "source.json"),
      JSON.stringify({
        name: "A",
        category: "c",
        license: "MIT",
        repo: "a/b",
        revision: "r",
        copyright: "c"
      })
    );
    expect(readAuthoredSystems(root).map((s) => s.id)).toEqual(["acme"]);
    expect(() => readAuthoredSystems(root, ["acme"])).toThrow(/shadows/);
  });
});

describe("staged design systems from the pinned upstream cache", () => {
  const cached = path.join(
    ROOT,
    ".cache/design-pack",
    pin.designSystems.source,
    pin.sources[pin.designSystems.source].revision
  );

  it.skipIf(!existsSync(path.join(cached, "design-systems")))(
    "declare in tokens.css the font families their DESIGN.md names",
    () => {
      let checked = 0;
      for (const id of pin.designSystems.ids) {
        const designMd = readFileSync(path.join(cached, "design-systems", id, "DESIGN.md"), "utf8");
        const declared = declaredFontFamilies(designMd);
        if (Object.keys(declared).length === 0) continue;
        const staged = stagedText(
          pin,
          pin.designSystems.source,
          `design-systems/${id}/tokens.css`,
          readFileSync(path.join(cached, "design-systems", id, "tokens.css")),
          STAGE_HTML,
          () => null,
          (rel) => readFileSync(path.join(cached, rel), "utf8")
        );
        for (const [role, family] of Object.entries(declared)) {
          const first = new RegExp(`--font-${role}\\s*:\\s*([^,;]+)`).exec(staged)?.[1];
          if (first === undefined) continue;
          expect(first.trim().replace(/^["']|["']$/g, ""), `${id} --font-${role}`).toBe(family);
          checked++;
        }
      }
      expect(checked).toBeGreaterThan(0);
    }
  );
});

describe("staged pack against the template token contract", () => {
  const cacheReady = Object.keys(pin.fileDigests ?? {}).every((key) => {
    const slash = key.indexOf("/");
    const source = key.slice(0, slash);
    return existsSync(
      path.join(
        ROOT,
        ".cache/design-pack",
        source,
        pin.sources[source].revision,
        key.slice(slash + 1)
      )
    );
  });

  it.skipIf(!cacheReady)(
    "stages with every roles.json template conforming and every system defining the roles",
    async () => {
      const dest = makeTempDirSync("design-pack-contract-");
      await stageDesignPack({ root: ROOT, runtimeDest: dest, strict: true, log: () => {} });
      const pack = path.join(dest, "design-pack");
      const templates = [];
      for (const skill of readdirSyncIf(path.join(pack, "skills"))) {
        for (const id of readdirSyncIf(path.join(pack, "skills", skill, "templates"))) {
          const example = path.join(pack, "skills", skill, "templates", id, "example.html");
          const rolesFile = path.join(AUTHORED, "skills", skill, "templates", id, "roles.json");
          if (existsSync(example) && existsSync(rolesFile))
            templates.push([`${skill}/${id}`, example]);
        }
      }
      for (const [key, example] of templates) {
        const html = readFileSync(example, "utf8");
        const sheets = [...readLinkedSheets(html, path.dirname(example)).values()];
        const scripts = readLinkedScripts(html, path.dirname(example));
        expect(templateRoleFindings(html, sheets, scripts), key).toEqual([]);
      }
      const roles = [
        ...COLOR_ROLES.filter((r) => r !== "focus"),
        ...ROLE_NAMES.filter((r) => /^(font|radius)-/.test(r))
      ];
      for (const id of readdirSyncIf(path.join(pack, "design-systems"))) {
        const css = readFileSync(path.join(pack, "design-systems", id, "tokens.css"), "utf8");
        for (const role of roles)
          expect(css, `${id} --${role}`).toMatch(new RegExp(`--${role}\\s*:`));
      }
    }
  );
});

describe("the control names the skills tell the person about", () => {
  const repo = path.resolve(import.meta.dirname, "..");
  const read = (rel) => readFileSync(path.join(repo, rel), "utf8");
  const names = [
    ...new Set(
      [...read(`packages/runtime/design-pack/${EVERY_DESIGN}`).matchAll(/\*\*([^*]+)\*\*/g)].map(
        (match) => match[1]
      )
    )
  ];

  it("are labels both clients show", () => {
    const mac = JSON.parse(read("packages/swift-gui/Mokun/Localizable.xcstrings")).strings;
    const sections = "apps/tauri-gui/src/i18n/catalogs/sections";
    const tauri = readdirSync(path.join(repo, sections))
      .map((file) => read(`${sections}/${file}`))
      .join("\n");
    expect(names.length).toBeGreaterThan(0);
    const missing = names.filter((name) => !(name in mac) || !tauri.includes(`"${name}"`));
    expect(missing).toEqual([]);
  });
});
