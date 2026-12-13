import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import {
  prepareDesignPageAssets,
  runDesignPageAssetsCheck,
  syncDesignSystemPageAssets
} from "./design-system-page-assets.js";
import { designSystemRefs } from "./design-system-page-copy.js";

const SESSION = "35d76c35-ca04-4e06-b60e-e89c676d9476";

function write(file: string, content: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
}

function designProject(design: unknown = { outputType: "website" }) {
  const root = makeTempDirSync("mokun-page-assets-");
  const chat = path.join(root, "chats", SESSION);
  mkdirSync(chat, { recursive: true });
  write(path.join(root, ".mokun-chat-project.json"), JSON.stringify({ id: "p", design }));
  write(path.join(root, "DESIGN.md"), "# Glass");
  const files = path.join(root, "design-system");
  write(
    path.join(files, "tokens.css"),
    '@font-face{font-family:"Brand";src:url("fonts/Brand.woff2") format("woff2")}\n:root{--bg:#fff}'
  );
  write(path.join(files, "fonts", "Brand.woff2"), "font-bytes");
  write(path.join(files, "assets", "logos", "mark.svg"), "<svg/>");
  write(
    path.join(files, "components", "bundle.css"),
    '@import "../tokens.css";.b{background:url(../assets/logos/mark.svg)}'
  );
  const page = path.join(chat, "artifacts", "home", "index.html");
  return { root, chat, page };
}

const PAGE = `<!doctype html><html><head>
<link rel="stylesheet" href="design-system/tokens.css">
<link rel="stylesheet" href="./design-system/components/bundle.css">
</head><body><img src="design-system/assets/logos/mark.svg" srcset="design-system/assets/logos/mark.svg 2x">
<img src="design-system/assets/missing.png"><a href="../design-system/tokens.css">x</a><img src="https://cdn.example/x.png">
</body></html>`;

describe("designSystemRefs", () => {
  it("reads page-relative design-system references only", () => {
    expect(designSystemRefs(PAGE).sort()).toEqual([
      "design-system/assets/logos/mark.svg",
      "design-system/assets/missing.png",
      "design-system/components/bundle.css",
      "design-system/tokens.css"
    ]);
  });
});

describe("syncDesignSystemPageAssets", () => {
  it("copies linked files and what linked stylesheets load, once", () => {
    const { chat, page } = designProject();
    write(page, PAGE);
    const captured: string[] = [];
    const first = syncDesignSystemPageAssets(chat, page, PAGE, (abs) => captured.push(abs))!;
    expect(first.copied.sort()).toEqual([
      "design-system/assets/logos/mark.svg",
      "design-system/components/bundle.css",
      "design-system/fonts/Brand.woff2",
      "design-system/tokens.css"
    ]);
    expect(first.missing).toEqual(["design-system/assets/missing.png"]);
    const dir = path.dirname(page);
    expect(readFileSync(path.join(dir, "design-system", "fonts", "Brand.woff2"), "utf8")).toBe(
      "font-bytes"
    );
    expect(captured.map((abs) => path.relative(dir, abs)).sort()).toEqual(
      first.copied.map((rel) => rel.split("/").join(path.sep)).sort()
    );
    expect(syncDesignSystemPageAssets(chat, page, PAGE)!.copied).toEqual([]);
  });

  it("skips a file whose checkpoint is refused and keeps going", () => {
    const { chat, page } = designProject();
    write(page, PAGE);
    const result = syncDesignSystemPageAssets(chat, page, PAGE, (abs) => {
      if (abs.endsWith("tokens.css")) throw new Error("refused");
    })!;
    expect(result.copied).not.toContain("design-system/tokens.css");
    expect(existsSync(path.join(path.dirname(page), "design-system", "tokens.css"))).toBe(false);
    expect(result.copied).toContain("design-system/assets/logos/mark.svg");
  });

  it("does nothing outside design projects or for a page beside the files", () => {
    const { root, chat, page } = designProject();
    write(path.join(root, ".mokun-chat-project.json"), JSON.stringify({ id: "p" }));
    expect(syncDesignSystemPageAssets(chat, page, PAGE)).toBeNull();
    const other = designProject();
    expect(
      syncDesignSystemPageAssets(other.chat, path.join(other.root, "index.html"), PAGE)
    ).toBeNull();
    expect(
      syncDesignSystemPageAssets(
        other.chat,
        path.join(other.root, "design-system", "preview.html"),
        PAGE
      )
    ).toBeNull();
  });
});

describe("a plain chat project (no design fact)", () => {
  /** A project whose manifest names no design; the system is `DESIGN.md` + `design-system/`. */
  function plainProject(withSystem = true) {
    const project = designProject(null);
    if (!withSystem) rmSync(path.join(project.root, "DESIGN.md"));
    return project;
  }

  it("copies the linked design-system files next to a page once it holds a system", () => {
    const { chat, page } = plainProject();
    write(page, PAGE);
    const result = syncDesignSystemPageAssets(chat, page, PAGE);
    expect(result?.copied).toContain("design-system/tokens.css");
    expect(existsSync(path.join(path.dirname(page), "design-system", "tokens.css"))).toBe(true);
  });

  it("prepares the page, fetching fonts, and the check reports a missing link", async () => {
    const { chat, page } = plainProject();
    write(page, PAGE);
    let asked = 0;
    await prepareDesignPageAssets({
      workspaceRoot: chat,
      written: [page],
      ensureFonts: async () => {
        asked += 1;
        return { added: [], unavailable: [] };
      }
    });
    expect(asked).toBe(1);
    rmSync(path.join(path.dirname(page), "design-system", "assets", "logos", "mark.svg"));
    const rows: unknown[] = [];
    runDesignPageAssetsCheck({
      workspaceRoot: chat,
      writes: [{ path: path.relative(chat, page) }],
      onChecked: (...row) => rows.push(row)
    });
    expect(rows).toContainEqual(["design_page_assets", "artifacts/home/index.html", "findings", 2]);
  });

  it("reports a complete page that links none of the system", () => {
    const { chat, page } = plainProject();
    write(
      page,
      "<!doctype html><html><head><style>:root{--bg:#fff}</style></head><body>x</body></html>"
    );
    const reports: string[] = [];
    runDesignPageAssetsCheck({
      workspaceRoot: chat,
      writes: [{ path: path.relative(chat, page) }],
      report: (message) => reports.push(message),
      onChecked: () => undefined
    });
    expect(reports).toHaveLength(1);
    expect(reports[0]).toContain("design-system/tokens.css");
  });

  it("changes nothing without a system: no copy, no font fetch, no report", async () => {
    const { chat, page } = plainProject(false);
    write(page, PAGE);
    expect(syncDesignSystemPageAssets(chat, page, PAGE)).toBeNull();
    let asked = 0;
    await prepareDesignPageAssets({
      workspaceRoot: chat,
      written: [page],
      ensureFonts: async () => {
        asked += 1;
        return { added: [], unavailable: [] };
      }
    });
    expect(asked).toBe(0);
    const rows: unknown[] = [];
    runDesignPageAssetsCheck({
      workspaceRoot: chat,
      writes: [{ path: path.relative(chat, page) }],
      report: (message) => rows.push(message),
      onChecked: (...row) => rows.push(row)
    });
    expect(rows).toEqual([]);
    expect(existsSync(path.join(path.dirname(page), "design-system"))).toBe(false);
  });

  it("never copies for a code workspace with DESIGN.md and design-system/ in its root", () => {
    const repo = makeTempDirSync("mokun-page-assets-repo-");
    write(path.join(repo, "DESIGN.md"), "# Repo docs");
    write(path.join(repo, "design-system", "tokens.css"), ":root{--bg:#fff}");
    const page = path.join(repo, "docs", "index.html");
    write(page, PAGE);
    expect(syncDesignSystemPageAssets(repo, page, PAGE)).toBeNull();
    expect(existsSync(path.join(repo, "docs", "design-system"))).toBe(false);
  });
});

describe("prepareDesignPageAssets / runDesignPageAssetsCheck", () => {
  it("fetches fonts within the wait, copies, then the check traces clean", async () => {
    const { chat, page } = designProject();
    write(page, PAGE.replace(/<img src="design-system\/assets\/missing.png">/, ""));
    let asked = 0;
    await prepareDesignPageAssets({
      workspaceRoot: chat,
      written: [page, path.join(chat, "notes.md")],
      ensureFonts: async () => {
        asked += 1;
        return { added: [], unavailable: [] };
      }
    });
    expect(asked).toBe(1);
    const rows: unknown[] = [];
    runDesignPageAssetsCheck({
      workspaceRoot: chat,
      writes: [{ path: path.relative(chat, page) }],
      onChecked: (...row) => rows.push(row)
    });
    expect(rows).toEqual([
      ["design_page_assets", "artifacts/home/index.html", "clean", 0],
      ["design_fonts", "design-system/tokens.css", "clean", 0]
    ]);
  });

  it("hands a page the fonts a slow fetch adds after the write stopped waiting", async () => {
    const { root, chat, page } = designProject();
    write(page, PAGE.replace(/<img src="design-system\/assets\/missing.png">/, ""));
    let settle: (result: { added: string[]; unavailable: string[] }) => void = () => undefined;
    await prepareDesignPageAssets({
      workspaceRoot: chat,
      written: [page],
      waitMs: 5,
      ensureFonts: () => new Promise((resolve) => (settle = resolve))
    });
    const copy = path.join(path.dirname(page), "design-system");
    expect(readFileSync(path.join(copy, "tokens.css"), "utf8")).not.toContain("Zorbel Sans");

    // The fetch finishes: the project's stylesheet declares the family, its file is beside it.
    const files = path.join(root, "design-system");
    write(path.join(files, "fonts", "zorbel-1.woff2"), "zorbel-bytes");
    write(
      path.join(files, "tokens.css"),
      '@font-face{font-family:"Zorbel Sans";src:url("fonts/zorbel-1.woff2") format("woff2")}\n:root{--bg:#fff}'
    );
    settle({ added: ["Zorbel Sans"], unavailable: [] });
    await vi.waitFor(() => {
      expect(readFileSync(path.join(copy, "tokens.css"), "utf8")).toContain("Zorbel Sans");
    });
    expect(readFileSync(path.join(copy, "fonts", "zorbel-1.woff2"), "utf8")).toBe("zorbel-bytes");
  });

  it("never waits on a font fetch that does not finish", async () => {
    const { chat, page } = designProject();
    write(page, PAGE);
    const started = Date.now();
    await prepareDesignPageAssets({
      workspaceRoot: chat,
      written: [page],
      ensureFonts: () => new Promise(() => undefined)
    });
    expect(Date.now() - started).toBeLessThan(4_000);
    expect(existsSync(path.join(path.dirname(page), "design-system", "tokens.css"))).toBe(true);
  }, 10_000);
});

describe("runDesignPageAssetsCheck: pages that link no design system", () => {
  const LITERAL_PAGE = `<!doctype html><html><head><style>:root{--bg:#fff;--accent:#e85d04}</style>
<link href="https://fonts.example/css?family=Inter" rel="stylesheet"></head><body>x</body></html>`;

  function run(chat: string, pages: string[], runKey: object = {}) {
    const rows: unknown[] = [];
    const reports: string[] = [];
    runDesignPageAssetsCheck({
      workspaceRoot: chat,
      writes: pages.map((abs) => ({ path: path.relative(chat, abs) })),
      runKey,
      report: (message) => reports.push(message),
      onChecked: (...row) => rows.push(row)
    });
    return { rows, reports, runKey };
  }

  it("traces a finding and reports a complete page once per run", () => {
    const { chat, page } = designProject();
    write(page, LITERAL_PAGE);
    const first = run(chat, [page]);
    expect(first.rows).toEqual([
      ["design_page_assets", "artifacts/home/index.html", "findings", 1]
    ]);
    expect(first.reports).toHaveLength(1);
    expect(first.reports[0]).toContain("artifacts/home/index.html");
    expect(first.reports[0]).toContain("design-system/tokens.css");
    expect(run(chat, [page], first.runKey).reports).toEqual([]);
    expect(run(chat, [page]).reports).toHaveLength(1);
  });

  it("leaves a page that is still being written, a linked page and a system page alone", () => {
    const { root, chat, page } = designProject();
    write(page, "<html><head><style>:root{--bg:#fff}</style>");
    expect(run(chat, [page]).rows).toEqual([]);
    write(page, PAGE);
    expect(run(chat, [page]).reports).toEqual([]);
    const preview = path.join(root, "design-system", "preview.html");
    write(preview, LITERAL_PAGE);
    expect(run(chat, [preview]).rows).toEqual([]);
  });

  it("exempts output types that cannot link a stylesheet", () => {
    const { chat, page } = designProject({ outputType: "html_email" });
    write(page, LITERAL_PAGE);
    expect(run(chat, [page]).rows).toEqual([]);
  });

  it("finds nothing to link when the system has no token stylesheet", () => {
    const { root, chat, page } = designProject();
    rmSync(path.join(root, "design-system", "tokens.css"));
    rmSync(path.join(root, "design-system", "components", "bundle.css"));
    write(page, LITERAL_PAGE);
    expect(run(chat, [page])).toMatchObject({ rows: [], reports: [] });
  });
});

describe("runDesignPageAssetsCheck: a deck page against the system's kit", () => {
  const GLOBE = "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z";
  const LOCK = "M6 10V8a6 6 0 0 1 12 0v2";
  const KEY = "M4 4h16v16H4z";
  const svgFile = (d: string): string =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="${d}" fill="none" stroke="currentColor"/></svg>`;

  function kitProject(options: { marked?: boolean; components?: boolean; icons?: boolean } = {}) {
    const project = designProject({ outputType: "deck" });
    const files = path.join(project.root, "design-system");
    if (options.components !== false) {
      const mark = options.marked === false ? "" : ' data-component="01-cover"';
      write(
        path.join(files, "components", "01-cover.html"),
        `<section data-slide${mark}></section>`
      );
      write(
        path.join(files, "components.json"),
        JSON.stringify(
          ["01-cover", "02-metrics"].map((id) => ({
            id,
            title: id,
            layout: "Content",
            html: `components/${id}.html`,
            contains: {},
            notes: []
          }))
        )
      );
    }
    if (options.icons !== false) {
      const entries = [
        ["globe", GLOBE],
        ["lock", LOCK],
        ["key", KEY]
      ] as const;
      for (const [name, d] of entries)
        write(path.join(files, "assets", "icons", `${name}.svg`), svgFile(d));
      write(
        path.join(files, "icons.json"),
        JSON.stringify(
          entries.map(([name]) => ({ name, file: `assets/icons/${name}.svg`, monochrome: true }))
        )
      );
    }
    return project;
  }

  const deck = (...slides: string[]): string =>
    `<!doctype html><html><head><link rel="stylesheet" href="design-system/tokens.css"></head><body><div data-deck>${slides.join("")}</div></body></html>`;
  const own = (d: string, size = 32): string =>
    `<svg width="${size}" height="${size}" viewBox="0 0 24 24"><circle cx="12" cy="12" r="12"/><path d="${d}"/></svg>`;
  const ownIcons = (count: number): string =>
    Array.from({ length: count }, (_, i) => own(`M${i} 0h4v4H${i}z`)).join("");

  function run(chat: string, page: string, runKey: object = {}, report?: (m: string) => void) {
    const rows: unknown[] = [];
    const reports: string[] = [];
    runDesignPageAssetsCheck({
      workspaceRoot: chat,
      writes: [{ path: path.relative(chat, page) }],
      runKey,
      report: report ?? ((message) => reports.push(message)),
      onChecked: (...row) => rows.push(row)
    });
    return { rows, reports, runKey };
  }
  const kitRows = (rows: unknown[]) => rows.filter((row) => (row as unknown[])[0] === "design_kit");

  it("says nothing of a deck that takes a component and the system's icons, inlined or linked", () => {
    const { chat, page } = kitProject();
    write(
      page,
      deck(
        `<section data-slide data-component="01-cover"><svg viewBox="0 0 24 24" width="48" height="48" fill="red"><path  d="${GLOBE.replace(" ", "  ")}"/></svg>${ownIcons(2)}</section>`,
        `<section data-slide><img src="design-system/assets/icons/lock.svg" width="40" height="40"><img src="design-system/assets/icons/key.svg" style="width:40px"></section>`
      )
    );
    const result = run(chat, page);
    expect(kitRows(result.rows)).toEqual([["design_kit", "artifacts/home/index.html", "clean", 0]]);
    expect(result.reports).toEqual([]);
  });

  it("reports a deck that builds on no component and draws its own icons, once per page per run", () => {
    const { chat, page } = kitProject();
    write(
      page,
      deck(
        `<section data-slide>${ownIcons(4)}<svg width="24" height="24" viewBox="0 0 24 24"><path d="${GLOBE}"/></svg></section>`
      )
    );
    const first = run(chat, page);
    expect(kitRows(first.rows)).toEqual([
      ["design_kit", "artifacts/home/index.html", "findings", 2]
    ]);
    expect(first.reports).toHaveLength(1);
    expect(first.reports[0]).toBe(
      "[RENDER CHECK] artifacts/home/index.html does not use the project's design-system kit: no slide is built from one of the system's 2 components (none carries its data-component mark): choose the closest component for each slide, copy its snippet with its data-component attributes and replace only the content; 4 icons on the page are not from the system's icon set (1 are): take every icon from the set. This check does not block anything."
    );
    expect(run(chat, page, first.runKey).reports).toEqual([]);
    expect(run(chat, page).reports).toHaveLength(1);
  });

  it("reports only what is missing, and not components whose snippets carry no mark", () => {
    const withIcons = kitProject();
    write(
      withIcons.page,
      deck(`<section data-slide data-component="02-metrics">${ownIcons(3)}</section>`)
    );
    const iconsOnly = run(withIcons.chat, withIcons.page).reports;
    expect(iconsOnly).toHaveLength(1);
    expect(iconsOnly[0]).toContain("3 icons on the page are not from the system's icon set");
    expect(iconsOnly[0]).not.toContain("no slide is built");

    const old = kitProject({ marked: false });
    write(old.page, deck(`<section data-slide>${ownIcons(1)}</section>`));
    expect(kitRows(run(old.chat, old.page).rows)).toEqual([
      ["design_kit", "artifacts/home/index.html", "clean", 0]
    ]);
  });

  it("leaves a few own icons, large artwork, hidden sprites and the system's own logos alone", () => {
    const { chat, page } = kitProject();
    write(
      page,
      deck(
        `<section data-slide data-component="01-cover">${ownIcons(2)}
<svg width="400" height="400" viewBox="0 0 24 24"><path d="M0 0h9v9H0z"/></svg>
<svg viewBox="0 0 1920 200"><path d="M0 0h9v9H0z"/></svg>
<svg width="0" height="0" style="display:none"><path d="M1 1h9v9H1z"/></svg>
<img src="design-system/assets/logos/mark.svg" width="60" height="60">
<img src="photo.jpg" width="60" height="60"></section>`
      )
    );
    const result = run(chat, page);
    expect(kitRows(result.rows)).toEqual([["design_kit", "artifacts/home/index.html", "clean", 0]]);
    expect(result.reports).toEqual([]);
  });

  it("counts own svg images and small inline svgs without a size by their viewBox", () => {
    const { chat, page } = kitProject();
    write(
      page,
      deck(
        `<section data-slide data-component="01-cover"><img src="assets/a.svg" width="40" height="40"><img src="data:image/svg+xml;utf8,%3Csvg%3E" style="width:32px;height:32px"><svg viewBox="0 0 20 20"><path d="M0 0h2v2H0z"/></svg></section>`
      )
    );
    expect(run(chat, page).reports[0]).toContain("3 icons on the page are not from");
  });

  it("does not look at a page that is not a deck, or at a system without a kit", () => {
    const { chat, page } = kitProject();
    write(
      page,
      `<!doctype html><html><head><link rel="stylesheet" href="design-system/tokens.css"></head><body>${ownIcons(5)}</body></html>`
    );
    expect(kitRows(run(chat, page).rows)).toEqual([]);
    expect(run(chat, page).reports).toEqual([]);

    const bare = designProject({ outputType: "deck" });
    write(bare.page, deck(`<section data-slide>${ownIcons(5)}</section>`));
    const result = run(bare.chat, bare.page);
    expect(kitRows(result.rows)).toEqual([]);
    expect(result.reports).toEqual([]);

    const still = kitProject();
    write(still.page, `<html><head></head><body><div data-deck><section data-slide>${ownIcons(5)}`);
    expect(kitRows(run(still.chat, still.page).rows)).toEqual([]);
  });

  it("judges a deck against the code components by their mark, with or without a slide kit", () => {
    const { chat, page, root } = kitProject({ components: false, icons: false });
    const files = path.join(root, "design-system");
    write(
      path.join(files, "components", "button.html"),
      '<button data-component="button">Go</button>'
    );
    write(
      path.join(files, "components.json"),
      JSON.stringify([
        {
          id: "button",
          title: "Button",
          layout: "",
          html: "components/button.html",
          contains: {},
          notes: [],
          source: "src/Button.tsx"
        }
      ])
    );
    write(page, deck('<section data-slide><p>Plain</p><button class="own">Go</button></section>'));
    const plain = run(chat, page);
    expect(kitRows(plain.rows)).toEqual([
      ["design_kit", "artifacts/home/index.html", "findings", 1]
    ]);
    expect(plain.reports[0]).toContain("1 code components");
    write(
      page,
      deck('<section data-slide><button class="btn" data-component="button">Go</button></section>')
    );
    expect(kitRows(run(chat, page).rows)).toEqual([
      ["design_kit", "artifacts/home/index.html", "clean", 0]
    ]);
  });

  it("fails open on an unreadable catalog and on a report that throws", () => {
    const broken = kitProject();
    write(path.join(broken.root, "design-system", "components.json"), "{ nope");
    write(path.join(broken.root, "design-system", "icons.json"), "[1,");
    write(broken.page, deck(`<section data-slide>${ownIcons(5)}</section>`));
    expect(() => run(broken.chat, broken.page)).not.toThrow();
    expect(kitRows(run(broken.chat, broken.page).rows)).toEqual([]);

    const thrower = kitProject();
    write(thrower.page, deck(`<section data-slide>${ownIcons(5)}</section>`));
    expect(() =>
      run(thrower.chat, thrower.page, {}, () => {
        throw new Error("sink closed");
      })
    ).not.toThrow();
  });
});
