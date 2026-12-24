import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { latinEquivalentLength } from "../../../utils/text-segmentation.js";
import { loadProjectDesignSystem } from "../../../design/project-design-system.js";
import { AmbientInputStore } from "../ambient-inputs.js";
import { createDefaultContextSourceRegistry } from "../default-registry.js";
import { initializeContextEpoch, reconcileContextEpoch } from "../reconcile.js";
import { createDesignSystemContextSource } from "./design-system.js";

function chatProject(): { project: string; session: string } {
  const project = makeTempDirSync("design-project-");
  writeFileSync(path.join(project, ".mokun-chat-project.json"), "{}");
  const session = path.join(project, "chats", "sess-1");
  mkdirSync(session, { recursive: true });
  return { project, session };
}

describe("project design system", () => {
  it("reads DESIGN.md from the chat project root of a session folder", () => {
    const { project, session } = chatProject();
    expect(loadProjectDesignSystem(session)).toBeNull();
    writeFileSync(path.join(project, "DESIGN.md"), "# Minimal\n- **Primary:** `#111111`\n");
    const loaded = loadProjectDesignSystem(session);
    expect(loaded?.content).toContain("#111111");
    expect(loaded?.truncated).toBe(false);
  });

  it("names the folder of an imported system's files", () => {
    const { project, session } = chatProject();
    writeFileSync(path.join(project, "DESIGN.md"), "# Acme");
    const before = loadProjectDesignSystem(session);
    expect(before?.filesDir).toBeUndefined();
    mkdirSync(path.join(project, "design-system", "fonts"), { recursive: true });
    const loaded = loadProjectDesignSystem(session);
    expect(loaded?.filesDir).toBe(path.join(project, "design-system"));
    expect(loaded?.version).not.toBe(before?.version);
    const text = createDesignSystemContextSource(new AmbientInputStore()).renderBaseline({
      present: true,
      ...loaded!
    });
    expect(text).toContain(`Its files are in ${path.join(project, "design-system")}.`);
    expect(text).toContain("by the path design-system/<file>, relative to the page");
  });

  it("lists every file by kind and the token names by role", () => {
    const { project, session } = chatProject();
    writeFileSync(
      path.join(project, ".mokun-chat-project.json"),
      JSON.stringify({ id: "p", design: { outputType: "website" } })
    );
    writeFileSync(path.join(project, "DESIGN.md"), "# Glass");
    const files = path.join(project, "design-system");
    for (const dir of ["fonts", "assets/logos", "components/Button"]) {
      mkdirSync(path.join(files, dir), { recursive: true });
    }
    writeFileSync(path.join(files, "fonts", "Brand.woff2"), "w");
    writeFileSync(path.join(files, "assets", "logos", "mark.svg"), "<svg/>");
    writeFileSync(path.join(files, "components", "Button", "README.md"), "# Button");
    writeFileSync(path.join(files, "components", "bundle.css"), ".b{}");
    writeFileSync(
      path.join(files, "tokens.css"),
      `@font-face{font-family:"Brand";src:url("fonts/Brand.woff2")}
:root{--bg:#fff;--ink:#111;--pri:#6d4ae0;--chart-1:#6d4ae0;--coral:#ff4b4b;--space-s:8px;--radius-card:16px;--shadow-md:0 4px 8px #0002;--font-sans:"Brand", sans-serif}
:root[data-theme="dark"]{--bg:#000;--ink:#fff}`
    );
    const loaded = loadProjectDesignSystem(session)!;
    expect(loaded.files).toEqual({
      fonts: [{ file: "fonts/Brand.woff2", family: "Brand" }],
      images: ["assets/logos/mark.svg"],
      docs: ["components/Button/README.md"],
      styles: ["components/bundle.css"],
      more: 0
    });
    const text = createDesignSystemContextSource(new AmbientInputStore()).renderBaseline({
      present: true,
      ...loaded
    });
    expect(text).toContain(
      '- Stylesheet: design-system/tokens.css — put <link rel="stylesheet" href="design-system/tokens.css"> in every page\'s <head>; it declares the tokens below and loads the fonts.'
    );
    expect(text).toContain("- Other stylesheets: design-system/components/bundle.css");
    expect(text).toContain("- Fonts: Brand (design-system/fonts/Brand.woff2)");
    expect(text).toContain("- Logos and images: design-system/assets/logos/mark.svg");
    expect(text).toContain(path.join(files, "components", "Button", "README.md"));
    expect(text).not.toMatch(/references[^\n]*: components\/Button/);
    expect(text).toContain("The chat folder has no design-system/ folder");
    expect(text).toContain(`absolute path (${path.join(files, "<file>")})`);
    expect(text).toContain("so reading that file is not needed");
    expect(text).toContain("- colors: page --bg · text --ink · accent --pri");
    expect(text).toContain("- chart series, in order: --chart-1");
    expect(text).toContain("- other colors: --coral");
    expect(text).toContain("- fonts: body --font-sans (Brand)");
    expect(text).toContain("- spacing: --space-s");
    expect(text).toContain("- shadows: --shadow-md");
    expect(text).toContain('`:root[data-theme="dark"]`');
  });

  it("keeps its version when the system gains font files for its families", () => {
    const { project, session } = chatProject();
    writeFileSync(
      path.join(project, ".mokun-chat-project.json"),
      JSON.stringify({ id: "p", design: { outputType: "website" } })
    );
    writeFileSync(path.join(project, "DESIGN.md"), "# Pack");
    const files = path.join(project, "design-system");
    mkdirSync(files, { recursive: true });
    const tokens = ':root{--bg:#fff;--fg:#111;--font-body:"Inter", sans-serif}';
    writeFileSync(path.join(files, "tokens.css"), tokens);
    const before = loadProjectDesignSystem(session)!;
    mkdirSync(path.join(files, "fonts"));
    writeFileSync(path.join(files, "fonts", "inter-1.woff2"), "w");
    writeFileSync(
      path.join(files, "tokens.css"),
      `@font-face{font-family:'Inter';src:url("fonts/inter-1.woff2") format('woff2')}\n${tokens}`
    );
    expect(loadProjectDesignSystem(session)!.version.split(":").pop()).toBe(
      before.version.split(":").pop()
    );
  });

  it("tells the model to link the system's token stylesheet", () => {
    const { project, session } = chatProject();
    writeFileSync(path.join(project, "DESIGN.md"), "# Minimal");
    mkdirSync(path.join(project, "design-system"), { recursive: true });
    writeFileSync(path.join(project, "design-system", "extra.css"), "a{}");
    writeFileSync(path.join(project, "design-system", "tokens.css"), ":root{--bg:#fff}");
    const loaded = loadProjectDesignSystem(session);
    expect(loaded?.stylesheets).toEqual(["tokens.css", "extra.css"]);
    const text = createDesignSystemContextSource(new AmbientInputStore()).renderBaseline({
      present: true,
      ...loaded!
    });
    expect(text).toContain("link design-system/tokens.css and reference its custom properties");
    expect(text).toContain('<link rel="stylesheet" href="design-system/tokens.css">');
    expect(text).toContain("- Other stylesheets: design-system/extra.css");
  });

  it("cuts a very long file by token cost and says so", () => {
    const { project, session } = chatProject();
    writeFileSync(path.join(project, "DESIGN.md"), "設計".repeat(10_000));
    const loaded = loadProjectDesignSystem(session);
    expect(loaded?.truncated).toBe(true);
    expect(loaded!.content.length).toBeLessThan(20_000);
    const text = createDesignSystemContextSource(new AmbientInputStore()).renderBaseline({
      present: true,
      ...loaded!
    });
    expect(text).toContain("its beginning");
  });
});

describe("a system imported from an Office template", () => {
  const catalog = (layouts: unknown[]) =>
    JSON.stringify({
      source: "template/Fjord.potx",
      slideSize: { widthEmu: 9144000, heightEmu: 6858000 },
      layouts
    });

  function officeProject(layouts: unknown[], outputType?: string) {
    const { project, session } = chatProject();
    if (outputType) {
      writeFileSync(
        path.join(project, ".mokun-chat-project.json"),
        JSON.stringify({ id: "p", design: { outputType } })
      );
    }
    writeFileSync(path.join(project, "DESIGN.md"), "# Fjord\n\n## Slide layouts\n- Title Slide");
    const files = path.join(project, "design-system");
    mkdirSync(path.join(files, "layouts"), { recursive: true });
    mkdirSync(path.join(files, "assets"), { recursive: true });
    writeFileSync(path.join(files, "layouts", "01-title-slide.png"), "png");
    writeFileSync(path.join(files, "assets", "logo.svg"), "<svg/>");
    writeFileSync(path.join(files, "office-template.json"), catalog(layouts));
    return { project, session, files };
  }

  const render = (loaded: NonNullable<ReturnType<typeof loadProjectDesignSystem>>) =>
    createDesignSystemContextSource(new AmbientInputStore()).renderBaseline({
      present: true,
      ...loaded
    });

  it("reads the layouts into the system and keeps layout pictures out of the image listing", () => {
    const { session } = officeProject([
      { name: "Title Slide", picture: "layouts/01-title-slide.png" },
      { name: "Content" }
    ]);
    const loaded = loadProjectDesignSystem(session)!;
    expect(loaded.officeTemplate).toMatchObject({
      source: "template/Fjord.potx",
      slideRatio: "4:3",
      layouts: [{ name: "Title Slide", picture: "layouts/01-title-slide.png" }, { name: "Content" }]
    });
    expect(loaded.files?.images).toEqual(["assets/logo.svg"]);
  });

  it("renders the layouts, where the boxes are and the deck declaration", () => {
    const { session, files } = officeProject(
      [{ name: "Title Slide", picture: "layouts/01-title-slide.png" }, { name: "Content" }],
      "deck"
    );
    const text = render(loadProjectDesignSystem(session)!);
    expect(text).toContain(
      `This system comes from the Office template ${path.join(files, "template/Fjord.potx")} (slides 4:3).`
    );
    expect(text).toContain('"Title Slide" (layouts/01-title-slide.png), "Content"');
    expect(text).toContain(
      `The placeholder boxes of every layout, in percent of the slide, are in ${path.join(files, "office-template.json")}.`
    );
    expect(text).toContain('data-layout="<name exactly as listed>"');
    expect(text).toContain("data-layout-part");
    expect(text).toContain("The deck canvas stays 16:9 although the template is 4:3.");
    expect(text).toContain("- Logos and images: design-system/assets/logo.svg");
    expect(text).not.toContain("design-system/layouts/01-title-slide.png");
  });

  it("tells a plain chat project to build PowerPoint files on the original template", () => {
    const { session, files } = officeProject([
      { name: "Title Slide", picture: "layouts/01-title-slide.png" }
    ]);
    const text = render(loadProjectDesignSystem(session)!);
    expect(text).toContain(
      `This system comes from the Office template ${path.join(files, "template/Fjord.potx")}`
    );
    expect(text).toContain(
      "PowerPoint documents for this project are built on it, so its masters, layouts, logos and theme carry over"
    );
    expect(text).not.toContain('"Title Slide"');
    expect(text).not.toContain("data-layout");
    expect(text).not.toContain("canvas stays");
  });

  it("gives a design of another medium the template's look, never its slide layouts", () => {
    const { session, files } = officeProject(
      [{ name: "Title Slide", picture: "layouts/01-title-slide.png" }],
      "website"
    );
    const text = render(loadProjectDesignSystem(session)!);
    expect(text).toContain(
      `This system comes from the Office template ${path.join(files, "template/Fjord.potx")}. Its slide layouts belong to slide decks; for this website take its colors, type, icons and logos.`
    );
    expect(text).not.toContain('"Title Slide"');
    expect(text).not.toContain("office-template.json");
    expect(text).not.toContain("data-layout");
  });

  it("lists the layouts for a design whose medium is open, with the deck rule as a condition", () => {
    const { session } = officeProject([{ name: "Title Slide" }], "auto");
    const text = render(loadProjectDesignSystem(session)!);
    expect(text).toContain('"Title Slide"');
    expect(text).toContain("If this design becomes a slide deck, it follows the deck guidance");
    expect(text).toContain(
      "Any other medium takes only the system's colors, type, icons and logos."
    );
  });

  it("tells the design-system design to keep the template's catalog", () => {
    const { session } = officeProject([{ name: "Title Slide" }], "design_system");
    const text = render(loadProjectDesignSystem(session)!);
    expect(text).toContain('"Title Slide"');
    expect(text).toContain(
      "Keep `template/Fjord.potx`, office-template.json and the layout pictures unchanged in the system"
    );
    expect(text).not.toContain("data-layout-part");
  });

  it("changes the version when the medium changes, since the notice depends on it", () => {
    const { project, session } = officeProject([{ name: "Content" }], "deck");
    const deck = loadProjectDesignSystem(session)!;
    writeFileSync(
      path.join(project, ".mokun-chat-project.json"),
      JSON.stringify({ id: "p", design: { outputType: "website" } })
    );
    expect(loadProjectDesignSystem(session)!.version).not.toBe(deck.version);
  });

  it("does not mention the canvas for a 16:9 template", () => {
    const { project, session } = officeProject([{ name: "Content" }], "deck");
    writeFileSync(
      path.join(project, "design-system", "office-template.json"),
      JSON.stringify({
        source: "template/Fjord.potx",
        slideSize: { widthEmu: 12192000, heightEmu: 6858000 },
        layouts: [{ name: "Content" }]
      })
    );
    const text = render(loadProjectDesignSystem(session)!);
    expect(text).toContain("(slides 16:9)");
    expect(text).not.toContain("canvas stays");
  });

  it("counts the layouts beyond the listing bound", () => {
    const { session, files } = officeProject(
      Array.from({ length: 45 }, (_, i) => ({ name: `Layout ${i + 1}` })),
      "deck"
    );
    const text = render(loadProjectDesignSystem(session)!);
    expect(text).toContain(`(+5 more in ${path.join(files, "office-template.json")})`);
  });

  describe("components built on a layout", () => {
    const built = (id: string, layout: string) => ({
      id,
      title: id,
      layout,
      html: `components/${id}.html`,
      contains: {},
      notes: []
    });
    const withComponents = (
      layouts: unknown[],
      entries: ReturnType<typeof built>[],
      outputType?: string
    ) => {
      const project = officeProject(layouts, outputType);
      mkdirSync(path.join(project.files, "components"), { recursive: true });
      for (const entry of entries) {
        writeFileSync(path.join(project.files, entry.html), "<section data-slide></section>");
      }
      writeFileSync(path.join(project.files, "components.json"), JSON.stringify(entries));
      return project;
    };
    const layouts = [
      { name: "Title Slide", picture: "layouts/01-title-slide.png" },
      { name: "A  020 : agenda" },
      { name: "A 020 : agenda" },
      { name: "Closing" }
    ];
    const entries = [
      built("01-agenda", "A  020 : agenda"),
      built("02-agenda-b", "A  020 : agenda"),
      built("03-near", "a  020 : agenda"),
      built("04-title", "Title Slide")
    ];

    it("names the ids next to the layouts they are built on, matching the name as written", () => {
      const { session } = withComponents(layouts, entries, "deck");
      const text = render(loadProjectDesignSystem(session)!);
      expect(text).toContain(
        '"Title Slide" (layouts/01-title-slide.png; components 04-title), "A  020 : agenda" (components 01-agenda, 02-agenda-b), "A 020 : agenda", "Closing".'
      );
      expect(text).toContain(
        "A layout that names components has finished slides built on exactly it"
      );
    });

    it("bounds the ids named per layout", () => {
      const many = Array.from({ length: 9 }, (_, i) => built(`0${i + 1}-card`, "Closing"));
      const { session } = withComponents(layouts, many, "deck");
      const text = render(loadProjectDesignSystem(session)!);
      expect(text).toContain(
        '"Closing" (components 01-card, 02-card, 03-card, 04-card, 05-card, 06-card +3)'
      );
      const layoutLine = text.split("\n").find((line) => line.includes("Its slide layouts"));
      expect(layoutLine).not.toContain("07-card");
    });

    it("keeps the bound on the listed layouts when components exist", () => {
      const many = Array.from({ length: 45 }, (_, i) => ({ name: `Layout ${i + 1}` }));
      const { session, files } = withComponents(
        many,
        many.map((layout, i) => built(`${i + 1}-slide`, layout.name)),
        "deck"
      );
      const text = render(loadProjectDesignSystem(session)!);
      expect(text).toContain(`(+5 more in ${path.join(files, "office-template.json")})`);
      expect(text).toContain('"Layout 1" (components 1-slide)');
      expect(text).not.toContain('"Layout 41"');
    });

    it("leaves every other medium's layout line unchanged", () => {
      for (const medium of ["auto", "design_system", "website"]) {
        const { session } = withComponents(layouts, entries, medium);
        const text = render(loadProjectDesignSystem(session)!);
        expect(text).not.toContain("(layouts/01-title-slide.png; components");
        expect(text).not.toContain("finished slides built on exactly it");
        if (medium !== "website") {
          expect(text).toContain(
            '"Title Slide" (layouts/01-title-slide.png), "A  020 : agenda", "A 020 : agenda", "Closing"'
          );
        }
      }
    });

    it("changes the version when a component moves to another layout", () => {
      const { session, files } = withComponents(layouts, entries, "deck");
      const first = loadProjectDesignSystem(session)!;
      const moved = entries.map((entry) =>
        entry.id === "04-title" ? { ...entry, layout: "Closing" } : entry
      );
      writeFileSync(path.join(files, "components.json"), JSON.stringify(moved));
      expect(loadProjectDesignSystem(session)!.version).not.toBe(first.version);
    });
  });

  it("changes the version with the catalog and leaves a malformed one out", () => {
    const { session, files } = officeProject([{ name: "Content" }]);
    const first = loadProjectDesignSystem(session)!;
    writeFileSync(path.join(files, "office-template.json"), catalog([{ name: "Agenda" }]));
    const second = loadProjectDesignSystem(session)!;
    expect(second.version).not.toBe(first.version);
    writeFileSync(path.join(files, "office-template.json"), "{ broken");
    const broken = loadProjectDesignSystem(session)!;
    expect(broken.officeTemplate).toBeUndefined();
    expect(render(broken)).not.toContain("Office template");
    expect(broken.version).not.toBe(second.version);
  });
});

describe("components of a sample deck", () => {
  const entry = (
    id: string,
    section?: string,
    title: string = id,
    contains: Record<string, unknown> = {}
  ) => ({
    id,
    title,
    ...(section ? { section } : {}),
    layout: "Content",
    picture: `components/${id}.png`,
    html: `components/${id}.html`,
    contains: {
      text: 1,
      shapes: 0,
      pictures: 0,
      icons: [],
      tables: 0,
      charts: 0,
      groups: 0,
      ...contains
    },
    notes: []
  });

  function componentProject(
    outputType?: string,
    sheets: string[] = [],
    entries: ReturnType<typeof entry>[] = [
      entry("01-cover", "Opening", "Title page"),
      entry("02-metrics", "Results", "Key figures", { icons: ["chart-up", "clock"], charts: 1 }),
      entry("03-chart", "Results", "Bar chart", { tables: 1, pictures: 2 })
    ]
  ) {
    const { project, session } = chatProject();
    if (outputType) {
      writeFileSync(
        path.join(project, ".mokun-chat-project.json"),
        JSON.stringify({ id: "p", design: { outputType } })
      );
    }
    writeFileSync(path.join(project, "DESIGN.md"), "# Harbor");
    const files = path.join(project, "design-system");
    mkdirSync(path.join(files, "components"), { recursive: true });
    for (const item of entries) {
      writeFileSync(path.join(files, item.html), "<section data-slide></section>");
      writeFileSync(path.join(files, item.picture), "png");
    }
    writeFileSync(path.join(files, "components.json"), JSON.stringify(entries));
    for (const sheet of sheets) writeFileSync(path.join(files, sheet), ":root{}");
    return { session, files };
  }

  const render = (session: string) =>
    createDesignSystemContextSource(new AmbientInputStore()).renderBaseline({
      present: true,
      ...loadProjectDesignSystem(session)!
    });

  it("reads count, sections and what each holds, and keeps the snippets and pictures out of the file listing", () => {
    const { session } = componentProject("deck");
    const loaded = loadProjectDesignSystem(session)!;
    expect(loaded.components).toEqual({
      count: 3,
      file: "components.json",
      sections: [
        { name: "Opening", count: 1 },
        { name: "Results", count: 2 }
      ],
      byLayout: [["Content", ["01-cover", "02-metrics", "03-chart"]]],
      items: [
        { id: "01-cover", title: "Title page", section: "Opening", holds: [] },
        {
          id: "02-metrics",
          title: "Key figures",
          section: "Results",
          holds: ["icons chart-up/clock", "chart"]
        },
        { id: "03-chart", title: "Bar chart", section: "Results", holds: ["table", "2 pictures"] }
      ],
      picturePattern: "components/<id>.png",
      htmlPattern: "components/<id>.html"
    });
    expect(loaded.files?.docs).toEqual([]);
    expect(loaded.files?.images).toEqual([]);
  });

  it("tells a deck to build its slides from them", () => {
    const { session, files } = componentProject("deck");
    const text = render(session);
    expect(text).toContain(
      `3 components, grouped by section: Opening (1), Results (2) (slide compositions with exact geometry) in ${path.join(files, "components.json")}`
    );
    expect(text).toContain(
      "build slides from them: choose the closest component for each slide, look at its picture, copy its snippet with its data-component attributes"
    );
    expect(text).toContain(
      "Add no box, card, fill, shadow or icon treatment that no component shows."
    );
  });

  it("lists a deck's components per section with what they hold, naming the title only when the id does not", () => {
    const { session } = componentProject("deck");
    const text = render(session);
    expect(text).toContain(
      "Components by section — id, then the title when the id does not say it, then what it holds; for each id, picture components/<id>.png and snippet components/<id>.html, in the files folder:"
    );
    expect(text).toContain('- Opening: 01-cover "Title page"\n');
    expect(text).toContain(
      '- Results: 02-metrics "Key figures" (icons chart-up/clock, chart); 03-chart "Bar chart" (table, 2 pictures)'
    );
    expect(text).not.toContain("more in");
    const slugged = render(
      componentProject("deck", [], [entry("01-harbor-light", "Opening", "Harbor & Light")]).session
    );
    expect(slugged).toContain("- Opening: 01-harbor-light\n");
  });

  it("bounds the listing by token cost and names how many more the catalog holds", () => {
    const many = Array.from({ length: 150 }, (_, i) =>
      entry(
        `${String(i + 1).padStart(3, "0")}-slide-${i + 1}`,
        i < 75 ? "First half" : "Second half",
        `Titel ${i + 1} mit Überschrift`,
        {
          icons: ["alpha", "beta", "gamma", "delta"]
        }
      )
    );
    const { session, files } = componentProject("deck", [], many);
    const text = render(session);
    const listing = text.slice(text.indexOf("Components by section"), text.indexOf("\n\n# Harbor"));
    expect(latinEquivalentLength(listing)).toBeLessThanOrEqual(8_000 + 200);
    const shown = (listing.match(/\d{3}-slide-\d+/g) ?? []).length;
    expect(shown).toBeGreaterThan(20);
    expect(shown).toBeLessThan(150);
    expect(listing).toContain(`(+${150 - shown} more in ${path.join(files, "components.json")})`);
    expect(listing).toContain("icons alpha/beta/gamma+1");
    // The same catalog in a script that costs more per character shows fewer entries.
    const han = many.map((item, i) => ({
      ...item,
      title: `第${i + 1}页 概要说明 总结 数据分析 报告 汇总`
    }));
    const dense = render(componentProject("deck", [], han).session);
    expect((dense.match(/\d{3}-slide-\d+/g) ?? []).length).toBeLessThan(shown);
  });

  it("lists them for a deck and an open medium only", () => {
    expect(render(componentProject("auto").session)).toContain("Components by section");
    for (const medium of [undefined, "website", "design_system", "dashboard"]) {
      expect(render(componentProject(medium).session)).not.toContain("Components by section");
    }
  });

  it("changes the version only with the catalog", () => {
    const { session, files } = componentProject("deck");
    const first = loadProjectDesignSystem(session)!;
    expect(loadProjectDesignSystem(session)!.version).toBe(first.version);
    const entries = JSON.parse(readFileSync(path.join(files, "components.json"), "utf8"));
    entries[0].title = "Opening slide";
    writeFileSync(path.join(files, "components.json"), JSON.stringify(entries));
    expect(loadProjectDesignSystem(session)!.version).not.toBe(first.version);
  });

  it("gives an open medium the deck rule as a condition and any other medium only their look", () => {
    const auto = render(componentProject("auto").session);
    expect(auto).toContain("If this design becomes a slide deck, build slides from them");
    expect(auto).toContain("Any other medium: take their look");
    const web = render(componentProject("website", ["tokens.css", "components.css"]).session);
    expect(web).toContain("not their slide positions.");
    expect(web).toContain("Its classes are in design-system/components.css.");
    expect(web).not.toContain("build slides from them");
  });

  it("tells the design-system design to curate them and a chat project where they are", () => {
    const kit = render(componentProject("design_system").session);
    expect(kit).toContain("Curate them into the system's building kit");
    expect(kit).toContain("keep components.json and the snippets and pictures unchanged");
    const chat = componentProject();
    const text = render(chat.session);
    expect(text).toContain("This system also has 3 components");
    expect(text).not.toContain("build slides from them");
  });

  it("changes the version when a section is added and names no tool", () => {
    const { session, files } = componentProject("deck");
    const before = loadProjectDesignSystem(session)!;
    writeFileSync(
      path.join(files, "components.json"),
      JSON.stringify([entry("01-cover", "Opening"), entry("02-metrics", "Closing")])
    );
    expect(loadProjectDesignSystem(session)!.version).not.toBe(before.version);
    expect(render(session)).not.toMatch(/workspace_|\b(?:read_skill_file|request_user_input)\b/);
  });
});

describe("code components of a codebase", () => {
  const sample = (id: string, title: string, extra: Record<string, unknown> = {}) => ({
    id,
    title,
    layout: "",
    html: `components/${id}.html`,
    contains: { text: 0, shapes: 0, pictures: 0, icons: [], tables: 0, charts: 0, groups: 0 },
    notes: [],
    readme: `components/${id}.md`,
    ...extra
  });

  const web = [
    sample("button", "Button", {
      section: "ui",
      source: "src/ui/Button.tsx",
      props: [
        { name: "variant", required: false, values: ["solid", "ghost"] },
        { name: "size", required: false }
      ],
      picture: "components/button.png"
    }),
    sample("tide-card", "TideCard", { section: "ui", source: "src/ui/TideCard.tsx" }),
    sample("nav-bar", "NavBar", { source: "src/NavBar.tsx" })
  ];
  const native = sample("chip-view", "ChipView", {
    section: "SwiftUI recreations",
    source: "Sources/Views/ChipView.swift",
    platform: "swiftui"
  });
  const DECLARATIONS = "interface LanternUIApi {}\ndeclare const LanternUI: LanternUIApi;\n";

  function codeProject(
    outputType?: string,
    options: {
      entries?: Array<Record<string, unknown>>;
      bundle?: boolean;
      pending?: string[];
    } = {}
  ) {
    const { project, session } = chatProject();
    if (outputType) {
      writeFileSync(
        path.join(project, ".mokun-chat-project.json"),
        JSON.stringify({ id: "p", design: { outputType } })
      );
    }
    writeFileSync(path.join(project, "DESIGN.md"), "# Lantern");
    const files = path.join(project, "design-system");
    mkdirSync(path.join(files, "components"), { recursive: true });
    const entries = options.entries ?? [...web, native];
    for (const entry of entries) writeFileSync(path.join(files, String(entry.html)), "<b></b>");
    writeFileSync(path.join(files, "components.json"), JSON.stringify(entries));
    if (options.bundle ?? true) {
      writeFileSync(path.join(files, "components", "bundle.js"), "window.LanternUI={};");
      writeFileSync(path.join(files, "components", "bundle.css"), ".b{}");
      writeFileSync(path.join(files, "components", "bundle.d.ts"), DECLARATIONS);
    }
    if (options.pending) {
      writeFileSync(
        path.join(project, ".mokun-system-sync.json"),
        JSON.stringify({ pending: options.pending })
      );
    }
    return { session, files, project };
  }

  const render = (session: string) =>
    createDesignSystemContextSource(new AmbientInputStore()).renderBaseline({
      present: true,
      ...loadProjectDesignSystem(session)!
    });

  it("lists them for a website with how a page copies a snippet or mounts the bundle", () => {
    const { session, files } = codeProject("website");
    const text = render(session);
    expect(text).toContain("This system has 4 code components (web, SwiftUI recreations)");
    expect(text).toContain(`listed in ${path.join(files, "components.json")}`);
    expect(text).toContain("Pages use these components, never look-alikes");
    expect(text).toContain(
      `a file in ${files}/components/) into the page with workspace_append \`from\``
    );
    expect(text).toContain(
      'link design-system/components/bundle.css in <head> and design-system/components/bundle.js before </body>, then call window.LanternUI.mount(element, "<Name>", props)'
    );
    expect(text).toContain("snippet components/<id>.html and README components/<id>.md");
    expect(text).toContain("- ui: button (props variant, size); tide-card");
    expect(text).toContain("- other: nav-bar");
    expect(text).toContain("- SwiftUI recreations: chip-view");
    expect(text).toContain("A SwiftUI component's snippet is a web recreation");
    expect(text).not.toContain("slide compositions");
    expect(text).not.toContain("stale");
  });

  it("tells every page medium the same rule and the others their own", () => {
    for (const medium of [undefined, "auto", "deck", "dashboard", "app_mockup", "document"]) {
      expect(render(codeProject(medium).session)).toContain("Pages use these components");
    }
    expect(render(codeProject("design_system").session)).toContain(
      "Curate them into the system's building kit"
    );
    const email = render(codeProject("html_email").session);
    expect(email).toContain("An email cannot load a bundle");
    expect(email).not.toContain("workspace_append");
  });

  it("copies a snippet and offers no mount where the system has no bundle", () => {
    const plain = render(codeProject("website", { bundle: false }).session);
    expect(plain).toContain("with workspace_append");
    expect(plain).not.toContain("mount the real component");
  });

  it("shows the stale flag and changes the version only when the stale set changes", () => {
    const fresh = codeProject("website");
    const before = loadProjectDesignSystem(fresh.session)!;
    expect(loadProjectDesignSystem(fresh.session)!.version).toBe(before.version);
    expect(render(fresh.session)).toBe(render(fresh.session));

    writeFileSync(
      path.join(fresh.project, ".mokun-system-sync.json"),
      JSON.stringify({ pending: ["button"] })
    );
    const stale = loadProjectDesignSystem(fresh.session)!;
    expect(stale.version).not.toBe(before.version);
    const text = render(fresh.session);
    expect(text).toContain("button (props variant, size, stale)");
    expect(text).toContain("(stale: the source changed after the snippet was built");
    expect(loadProjectDesignSystem(fresh.session)!.version).toBe(stale.version);

    writeFileSync(path.join(fresh.project, ".mokun-system-sync.json"), "{}");
    expect(loadProjectDesignSystem(fresh.session)!.version).toBe(before.version);
  });

  it("keeps the slide wording for slides and tells both in a mixed catalog", () => {
    const slide = {
      id: "01-cover",
      title: "Cover",
      layout: "Content",
      picture: "components/01-cover.png",
      html: "components/01-cover.html",
      section: "Opening",
      contains: { text: 1, shapes: 0, pictures: 0, icons: [], tables: 0, charts: 0, groups: 0 },
      notes: []
    };
    const text = render(codeProject("deck", { entries: [slide, ...web] }).session);
    expect(text).toContain("This system has 1 component, grouped by section: Opening (1)");
    expect(text).toContain("This system has 3 code components (web)");
    expect(text).toContain("- Opening: 01-cover");
  });

  it("tells the code surface to rebuild them in its own components", () => {
    const { project } = codeProject("website");
    const loaded = loadProjectDesignSystem(path.join(project, "chats", "sess-1"))!;
    const text = createDesignSystemContextSource(new AmbientInputStore()).renderBaseline({
      present: true,
      ...loaded,
      codeDir: "design"
    });
    expect(text).toContain("the codebase's own components win over a copy");
    expect(text).not.toContain("workspace_append");
  });
});

describe("long DESIGN.md", () => {
  const section = (title: string, rows: number): string =>
    `## ${title}\n${"- token line with some words\n".repeat(rows)}\n`;

  it("is cut at a section boundary, lists what is left out and names the file to read", () => {
    const { project, session } = chatProject();
    writeFileSync(
      path.join(project, "DESIGN.md"),
      `# Brand\n\n${section("Colors", 200)}${section("Typography", 200)}${section("Agent Prompt Guide", 300)}${section("Do's and Don'ts", 100)}`
    );
    const loaded = loadProjectDesignSystem(session);
    expect(loaded?.truncated).toBe(true);
    expect(loaded?.content.endsWith("\n\n")).toBe(true);
    expect(loaded?.content).not.toContain("Agent Prompt Guide");
    expect(loaded?.omittedSections).toEqual(["Agent Prompt Guide", "Do's and Don'ts"]);
    expect(loaded?.designPath).toBe(path.join(project, "DESIGN.md"));
    const text = createDesignSystemContextSource(new AmbientInputStore()).renderBaseline({
      present: true,
      ...loaded!
    });
    expect(text).toContain("Not shown: Agent Prompt Guide, Do's and Don'ts.");
    expect(text).toContain(`workspace_read on ${path.join(project, "DESIGN.md")}`);
  });

  it("ignores headings inside code fences", () => {
    const { project, session } = chatProject();
    writeFileSync(
      path.join(project, "DESIGN.md"),
      `# Brand\n\n${section("Colors", 400)}\`\`\`sh\n# not a heading\n\`\`\`\n${section("Tail", 400)}`
    );
    expect(loadProjectDesignSystem(session)?.omittedSections).toEqual(["Tail"]);
  });

  it("an HTML email project is not told to link a stylesheet", () => {
    const { project, session } = chatProject();
    writeFileSync(
      path.join(project, ".mokun-chat-project.json"),
      JSON.stringify({ id: "p", design: { outputType: "html_email" } })
    );
    writeFileSync(path.join(project, "DESIGN.md"), "# Glass");
    mkdirSync(path.join(project, "design-system"), { recursive: true });
    writeFileSync(path.join(project, "design-system", "tokens.css"), ":root{--bg:#fff}");
    const loaded = loadProjectDesignSystem(session);
    expect(loaded?.outputType).toBe("html_email");
    const text = createDesignSystemContextSource(new AmbientInputStore()).renderBaseline({
      present: true,
      ...loaded!
    });
    expect(text).not.toContain("<link rel");
    expect(text).toContain("output type's skill");
    expect(text).toContain(`absolute path (${path.join(project, "design-system", "<file>")})`);
    expect(text).toContain("It overrides any default palette");
  });
});

describe("mokun/design-system history source", () => {
  const value = (version: string, content: string) => ({ version, content, truncated: false });

  it("writes the file once, a changed file once more, and a removal notice", async () => {
    const store = new AmbientInputStore();
    const registry = createDefaultContextSourceRegistry(store);
    store.set({
      env: { workspaceSummary: "chat", cwd: "/tmp", surface: "chat" },
      designSystem: null
    });
    const init = await initializeContextEpoch(registry);
    if (init.tag !== "Ready") throw new Error(init.tag);
    expect(init.baseline).not.toContain("[DESIGN SYSTEM]");

    store.set({ designSystem: value("1", "# Minimal") });
    const first = await reconcileContextEpoch(registry, init.snapshot, { baseline: init.baseline });
    expect(first.tag).toBe("Updated");
    expect(first.tag === "Updated" && first.notices.join("\n")).toContain("[DESIGN SYSTEM]");
    expect(first.tag === "Updated" && first.notices.join("\n")).toContain("# Minimal");
    expect(first.baseline).toBe(init.baseline);

    const same = await reconcileContextEpoch(registry, first.snapshot, { baseline: init.baseline });
    expect(same.tag).toBe("Unchanged");

    store.set({ designSystem: value("2", "# Editorial") });
    const changed = await reconcileContextEpoch(registry, same.snapshot, {
      baseline: init.baseline
    });
    expect(changed.tag === "Updated" && changed.notices.join("\n")).toContain(
      "replaces the earlier one"
    );
    expect(changed.tag === "Updated" && changed.notices.join("\n")).toContain("# Editorial");

    store.set({ designSystem: null });
    const removed = await reconcileContextEpoch(registry, changed.snapshot, {
      baseline: init.baseline
    });
    expect(removed.tag === "Updated" && removed.notices.join("\n")).toContain(
      "no longer has a DESIGN.md"
    );
  });
});
