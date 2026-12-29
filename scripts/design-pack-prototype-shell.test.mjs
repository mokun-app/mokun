import { describe, expect, it, vi } from "vitest";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync
} from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { JSDOM, VirtualConsole } from "jsdom";
import { makeTempDirSync } from "@mokun/core/test-support";
import { PHOSPHOR_ICON_NAMES } from "../packages/runtime/src/tools/phosphor-icon-names.generated.js";
import { CODE_CRAFT_NOTES } from "./design-pack-code-skill.mjs";
import {
  SHELL_SCRIPT_MARKER,
  SHELL_STYLE_MARKER,
  PROTOTYPE_TEMPLATE_NOTE,
  composePrototypePage,
  iphoneFrameCss,
  isComposedPrototypePage,
  markPrototypeTemplates,
  readAuthoredTemplates,
  readPrototypeShell,
  usesPrototypeShell
} from "./design-pack-prototype-shell.mjs";
import {
  DESIGN_PACK_AUTHORED,
  DESIGN_PACK_PIN,
  OUTPUT_TYPE_SKILLS,
  SKILL_PARTS,
  hostDirectiveFindings,
  readFrontmatter,
  sha256Buffer,
  stageDesignPack
} from "./stage-design-pack.mjs";

// The staging fixture keeps only the shell's templates, so the skills' links to the rest dangle on
// purpose; the link pass has its own tests and runs on the real pack in every stage.
vi.mock("./design-pack-skill-links.mjs", () => ({
  linkStagedSkills: () => ({ rewrites: 0, findings: [] })
}));

const ROOT = path.resolve(import.meta.dirname, "..");
const AUTHORED = path.join(ROOT, DESIGN_PACK_AUTHORED);
const SKILL_TYPES = Object.fromEntries(Object.entries(OUTPUT_TYPE_SKILLS).map(([t, s]) => [s, t]));
const shell = readPrototypeShell(AUTHORED);
const authoredTemplates = readAuthoredTemplates(AUTHORED, SKILL_TYPES);
// The shell runs the clickable phone prototypes; motion and 3D templates are authored too.
const shellTemplates = authoredTemplates.filter((t) => t.outputType === "app_mockup");
const PAGES = [
  { name: "starter", file: path.join(AUTHORED, "parts", "prototype-shell.html") },
  ...shellTemplates.map((t) => ({
    name: t.id,
    file: path.join(AUTHORED, "skills", t.skill, "templates", t.id, "example.html")
  }))
];

/** A composed page running in jsdom; `errors` collects script errors and console errors. */
async function openPage(file) {
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on("jsdomError", (e) => errors.push(String(e.detail ?? e.message)));
  virtualConsole.on("error", (e) => errors.push(String(e)));
  const html = composePrototypePage(readFileSync(file, "utf8"), shell, file);
  const dom = new JSDOM(html, {
    runScripts: "dangerously",
    pretendToBeVisual: true,
    url: "http://localhost/",
    virtualConsole
  });
  await new Promise((resolve) => setTimeout(resolve, 20));
  return { dom, win: dom.window, doc: dom.window.document, P: dom.window.Proto, errors };
}
const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));
const click = (win, el) => el.dispatchEvent(new win.MouseEvent("click", { bubbles: true }));

describe("prototype shell sources", () => {
  it("builds every script into valid JavaScript", () => {
    expect(() => new vm.Script(shell.js)).not.toThrow();
    expect(shell.js).toContain("global.Proto = global.Proto");
    expect(shell.css).toContain(".ps-screen");
  });

  it("takes the iPhone frame style from device-frames.html", () => {
    const frames = readFileSync(path.join(AUTHORED, "parts", "device-frames.html"), "utf8");
    const css = iphoneFrameCss(frames);
    expect(css).toContain(".df-iphone .df-status");
    expect(css).toContain(".df-screen");
    expect(css).not.toContain(".df-android .df-screen");
    expect(() => iphoneFrameCss("<style>x</style>")).toThrow(/no "Shared" style/);
  });

  it("marks only the listed prototype templates in a skill's template list, once", () => {
    const list =
      "- `templates/a` — Clickable A.\n- `templates/b` — Static B.\nplain `templates/a` text";
    const marked = markPrototypeTemplates(list, new Set(["a"]));
    expect(marked).toBe(
      `- \`templates/a\` — Clickable A. ${PROTOTYPE_TEMPLATE_NOTE}\n- \`templates/b\` — Static B.\nplain \`templates/a\` text`
    );
    expect(markPrototypeTemplates(marked, new Set(["a"]))).toBe(marked);
  });

  it("inlines the shell at its two markers and refuses a page with one", () => {
    const page = `<head>${SHELL_STYLE_MARKER}</head><body>${SHELL_SCRIPT_MARKER}<script>Proto.start()</script></body>`;
    const out = composePrototypePage(page, { frameCss: "F{}", css: "S{}", js: "J()" });
    expect(out).toContain("<style data-mokun-shell data-mokun-chrome>\nF{}\n</style>");
    expect(out).toContain("<style data-mokun-shell>\nS{}\n</style>");
    expect(out).toContain("<script data-mokun-shell>\nJ()\n</script>");
    expect(out).not.toContain("mokun:prototype-shell");
    expect(usesPrototypeShell(page)).toBe(true);
    expect(usesPrototypeShell("<p>plain</p>")).toBe(false);
    expect(isComposedPrototypePage(out)).toBe(true);
    expect(isComposedPrototypePage(page)).toBe(false);
    expect(() => composePrototypePage(`<head>${SHELL_STYLE_MARKER}</head>`, shell)).toThrow(
      /needs both markers/
    );
  });

  it("names only parts and places in the guide that the shell and the starter have", () => {
    const parts = path.join(AUTHORED, "parts");
    const guide = readFileSync(path.join(parts, "prototype-shell.md"), "utf8");
    const section = guide.slice(guide.indexOf("You replace"), guide.indexOf("## The frame"));
    const css = readFileSync(path.join(parts, "prototype-shell", "shell.css"), "utf8");
    const starter = readFileSync(path.join(parts, "prototype-shell.html"), "utf8");
    const names = [...section.matchAll(/`((?:--)?ps-[a-z-]+)`/g)].map((match) => match[1]);
    expect(names.length).toBeGreaterThan(20);
    expect(names.filter((name) => !css.includes(name))).toEqual([]);
    for (const place of [
      "mokun-tweaks",
      "Starter defaults",
      "<!-- Tab root",
      "<!-- Pushed screen",
      "<!-- Layers",
      "const esc = Proto.esc"
    ]) {
      expect(section).toContain(place);
      expect(starter).toContain(place);
    }
  });

  it("maps the starter and its guide to the skills that build phone apps", () => {
    for (const part of ["prototype-shell.html", "prototype-shell.md"]) {
      expect(SKILL_PARTS[part]).toContain("design-app-mockup");
      expect(existsSync(path.join(AUTHORED, "parts", part))).toBe(true);
    }
    const skill = readFileSync(
      path.join(AUTHORED, "skills", "design-app-mockup", "SKILL.md"),
      "utf8"
    );
    expect(skill).toContain("references/prototype-shell.md");
    expect(skill).toMatch(/one interactive app in one iPhone frame/);
  });
});

describe("authored templates", () => {
  it("are discovered with their output type, and refuse a shadow or a missing guide", () => {
    expect(shellTemplates.map((t) => t.id).sort()).toEqual([
      "interactive-app",
      "onboarding-pager",
      "onboarding-stories",
      "settings-profile"
    ]);
    const root = makeTempDirSync("authored-templates-");
    const dir = path.join(root, "skills", "design-app-mockup", "templates", "x");
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, "example.html"), "<html></html>");
    expect(() => readAuthoredTemplates(root, SKILL_TYPES)).toThrow(/has no GUIDE\.md/);
    writeFileSync(path.join(dir, "GUIDE.md"), "---\ntitle: X\n---\n");
    expect(readAuthoredTemplates(root, SKILL_TYPES)).toHaveLength(1);
    expect(() =>
      readAuthoredTemplates(root, SKILL_TYPES, new Set(["design-app-mockup/x"]))
    ).toThrow(/shadows a pinned one/);
  });

  it.each(authoredTemplates)("$id has a human guide and is listed in its skill", (t) => {
    const base = path.join(AUTHORED, "skills", t.skill, "templates", t.id);
    const { data } = readFrontmatter(readFileSync(path.join(base, "GUIDE.md"), "utf8"));
    expect(data.title).toMatch(/\S/);
    expect(data.title).not.toBe(t.id);
    expect(data.description).toMatch(/\S/);
    const skill = readFileSync(path.join(AUTHORED, "skills", t.skill, "SKILL.md"), "utf8");
    expect(skill).toContain(`\`templates/${t.id}\``);
  });

  it.each(shellTemplates)("$id runs on the prototype shell", (t) => {
    const example = path.join(AUTHORED, "skills", t.skill, "templates", t.id, "example.html");
    expect(usesPrototypeShell(readFileSync(example, "utf8"))).toBe(true);
  });

  it("differ in structure: each owns screens the others lack", () => {
    const screens = Object.fromEntries(
      PAGES.map((p) => [
        p.name,
        new Set(
          [...readFileSync(p.file, "utf8").matchAll(/data-screen="([\w-]+)"/g)].map((m) => m[1])
        )
      ])
    );
    const pager = screens["onboarding-pager"];
    const stories = screens["onboarding-stories"];
    expect([...pager].filter((s) => stories.has(s))).toEqual([]);
    expect(readFileSync(PAGES.find((p) => p.name === "onboarding-pager").file, "utf8")).toContain(
      'data-pager="intro"'
    );
    expect(readFileSync(PAGES.find((p) => p.name === "onboarding-stories").file, "utf8")).toContain(
      'data-mode="fade"'
    );
  });
});

describe.each(PAGES)("$name page", ({ file }) => {
  it("is clean pack text: no host directive, no network but the icon stylesheet", () => {
    const html = composePrototypePage(readFileSync(file, "utf8"), shell, file);
    expect(hostDirectiveFindings(html, { page: true })).toEqual([]);
    expect(html).not.toContain("mokun:prototype-shell");
    const hosts = [...html.matchAll(/https?:\/\/([a-z0-9.-]+)/gi)].map((m) => m[1]);
    expect([...new Set(hosts)]).toEqual(["cdn.jsdelivr.net"]);
    expect(html).not.toMatch(/location\.hash|pushState|localStorage/);
  });

  it("starts without errors and passes its own audit", async () => {
    const { P, errors, doc } = await openPage(file);
    expect(errors).toEqual([]);
    expect(doc.documentElement.dataset.proto).toBe("ready");
    const audit = P.audit();
    expect(audit).toMatchObject({ unreachable: [], dead: [], missing: [], ok: true });
    expect(audit.screens.length).toBeGreaterThanOrEqual(4);
  });

  it("shows exactly one live screen and every other is inert", async () => {
    const { win, doc, P } = await openPage(file);
    for (const id of P.screens()) {
      P.visit(id);
      await tick(5);
      const live = [...doc.querySelectorAll(".ps-screen")].filter((e) => !e.hasAttribute("inert"));
      expect(
        live.map((e) => e.dataset.screen),
        id
      ).toEqual([id]);
      expect(P.current().id).toBe(id);
    }
    expect(win.Proto.state().route.id).toBe(P.current().id);
  });

  it("uses only Phosphor icons that exist, in markup and in rendered views", async () => {
    const { P, doc } = await openPage(file);
    for (const id of P.screens()) P.visit(id);
    await tick(5);
    const names = new Set(
      [...doc.querySelectorAll("i[class*='ph-']")].flatMap((el) =>
        [...el.classList].filter((c) => c.startsWith("ph-"))
      )
    );
    expect(names.size).toBeGreaterThan(0);
    expect([...names].filter((n) => !PHOSPHOR_ICON_NAMES.has(n))).toEqual([]);
  });

  it("targets at least 44px or says so: every button names itself", async () => {
    const { doc } = await openPage(file);
    const unnamed = [...doc.querySelectorAll(".ps-app button")].filter(
      (b) =>
        !b.textContent.trim() &&
        !b.getAttribute("aria-label") &&
        !b.hasAttribute("data-bind") &&
        !b.closest("[data-dots-for]")
    );
    expect(unnamed.map((b) => b.outerHTML.slice(0, 80))).toEqual([]);
  });
});

describe("the shell at work (starter)", () => {
  const starter = PAGES[0].file;

  it("navigates with tab stacks, push, pop and layers", async () => {
    const { win, doc, P } = await openPage(starter);
    click(win, doc.querySelector('[data-go="note"][data-id="2"]'));
    await tick();
    expect(P.current()).toMatchObject({ id: "note", tab: "notes", params: { id: "2" } });
    expect(P.current().stack).toEqual(["notes", "note"]);
    expect(doc.querySelector(".ps-app").dataset.tabbar).toBe("on");
    click(win, doc.querySelector('[data-tab-btn="search"]'));
    expect(P.current().id).toBe("search");
    click(win, doc.querySelector('[data-tab-btn="notes"]'));
    expect(P.current().stack).toEqual(["notes", "note"]);
    click(win, doc.querySelector('[data-tab-btn="notes"]'));
    expect(P.current().stack).toEqual(["notes"]);
    P.go("note", { id: 1 });
    P.open("share");
    await tick();
    expect(doc.querySelector('[data-layer="share"]').classList.contains("ps-open")).toBe(true);
    expect(doc.querySelector(".ps-screen.ps-in").hasAttribute("inert")).toBe(true);
    doc.dispatchEvent(new win.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(doc.querySelector(".ps-layer.ps-open")).toBeNull();
    expect(P.current().id).toBe("note");
    doc.dispatchEvent(new win.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(P.current().id).toBe("notes");
    expect(doc.querySelector(".ps-screen.ps-in").hasAttribute("inert")).toBe(false);
  });

  it("keeps the store, bindings and views in step", async () => {
    const { P, doc } = await openPage(starter);
    P.set("query", "moss");
    await tick();
    expect(doc.querySelector("#hits").textContent).toContain("Moss on the north wall");
    P.set("query", "zzz");
    await tick();
    expect(doc.querySelector("#hits").textContent).toContain("Nothing called");
    P.visit("note");
    await tick();
    expect(doc.querySelector('[data-bind="note.title"]').textContent).toBe("Heron at the weir");
    expect(P.get("route.params")).toEqual({ id: 1 });
    expect(P.get("notes.length")).toBe(2);
  });

  it("validates a form, shows state and runs the submit lifecycle", async () => {
    const { win, doc, P } = await openPage(starter);
    P.submit("account", async () => {});
    const form = doc.querySelector('[data-form="account"]');
    const email = form.querySelector('[name="email"]');
    const save = form.querySelector("[type=submit]");
    expect(save.disabled).toBe(true);
    email.value = "nope";
    email.dispatchEvent(new win.Event("input", { bubbles: true }));
    email.dispatchEvent(new win.Event("focusout", { bubbles: true }));
    expect(form.querySelector('[data-error-for="email"]').textContent).toMatch(/valid email/);
    expect(email.getAttribute("aria-invalid")).toBe("true");
    expect(email.closest(".ps-field").dataset.state).toBe("invalid");
    expect(save.disabled).toBe(false);
    form.dispatchEvent(new win.Event("submit", { bubbles: true, cancelable: true }));
    await tick();
    expect(form.dataset.state).toBe("invalid");
    email.value = "ana@example.org";
    email.dispatchEvent(new win.Event("input", { bubbles: true }));
    expect(form.querySelector('[data-error-for="email"]').textContent).toBe("");
    P.failNext("account", "Server said no");
    form.dispatchEvent(new win.Event("submit", { bubbles: true, cancelable: true }));
    expect(form.dataset.state).toBe("submitting");
    await tick(600);
    expect(form.dataset.state).toBe("error");
    form.dispatchEvent(new win.Event("submit", { bubbles: true, cancelable: true }));
    await tick(5);
    expect(form.dataset.state).toBe("success");
    expect(form.dataset.dirty).toBe("false");
  });

  it("opens a sheet form, rejects an empty field and focuses it", async () => {
    const { win, doc, P } = await openPage(starter);
    P.open("add-note");
    const form = doc.querySelector('[data-form="add-note"]');
    form.dispatchEvent(new win.Event("submit", { bubbles: true, cancelable: true }));
    await tick();
    expect(form.querySelector('[data-error-for="title"]').textContent).toMatch(/required/);
    expect(doc.activeElement.name).toBe("title");
  });
});

describe("pagers, guards and reverts", () => {
  it("drives a swipe pager: dots, store flags, bounds, refresh", async () => {
    const { win, doc, P } = await openPage(PAGES.find((p) => p.name === "onboarding-pager").file);
    expect(doc.querySelectorAll('[data-dots-for="intro"] .ps-dot')).toHaveLength(4);
    expect(P.get("pager.intro")).toMatchObject({
      index: 0,
      n: 1,
      count: 4,
      first: true,
      last: false
    });
    P.pager("intro").go(2);
    expect(P.get("pager.intro.n")).toBe(3);
    expect(doc.querySelector(".ps-track").style.transform).toBe("translateX(-200%)");
    expect(doc.querySelector(".welcome").classList.contains("tone-3")).toBe(false);
    await tick();
    expect(doc.querySelector(".welcome").classList.contains("tone-3")).toBe(true);
    P.pager("intro").go(99);
    expect(P.get("pager.intro.last")).toBe(true);
    await tick();
    expect(doc.querySelector('.foot [data-go="perm-notify"]').hidden).toBe(false);
    expect(doc.querySelector(".foot [data-pager-next]").hidden).toBe(true);
    const ends = [];
    P.on("pager-end", (id) => ends.push(id));
    click(win, doc.querySelector('[data-dots-for="intro"] .ps-dot'));
    expect(P.pager("intro").index).toBe(0);
    P.pager("intro").go(3);
    P.pager("intro").next();
    expect(ends).toEqual(["intro"]);
  });

  it("keeps an unsaved form on back and restores it on revert", async () => {
    const { win, doc, P } = await openPage(PAGES.find((p) => p.name === "settings-profile").file);
    P.go("edit");
    await tick();
    const first = doc.querySelector('[name="first"]');
    first.value = "Changed";
    first.dispatchEvent(new win.Event("input", { bubbles: true }));
    expect(P.get("forms.edit.dirty")).toBe(true);
    P.back();
    expect(P.current().id).toBe("edit");
    expect(doc.querySelector('[data-layer="discard"]').classList.contains("ps-open")).toBe(true);
    P.closeAll();
    P.form("edit").revert();
    expect(first.value).toBe("Imani");
    expect(P.get("forms.edit.dirty")).toBe(false);
    P.back();
    expect(P.current().id).toBe("profile");
  });

  it("scales the theme and text size from the store", async () => {
    const { P, doc } = await openPage(PAGES.find((p) => p.name === "settings-profile").file);
    P.set("theme", "dark").set("ts", 120);
    await tick();
    expect(doc.documentElement.dataset.theme).toBe("dark");
    expect(doc.documentElement.style.getPropertyValue("--ts")).toBe("120");
    P.set("theme", "auto");
    await tick();
    expect(doc.documentElement.hasAttribute("data-theme")).toBe(false);
  });

  it("derives the shopping badge and progress from shared state", async () => {
    const { P, doc } = await openPage(PAGES.find((p) => p.name === "interactive-app").file);
    expect(P.get("shop.left")).toBe(3);
    expect(doc.querySelector(".ps-badge").hidden).toBe(false);
    P.update("shop.items", (l) => l.map((i) => ({ ...i, done: true })));
    await tick();
    expect(P.get("shop.left")).toBe(0);
    expect(doc.querySelector(".ps-badge").hidden).toBe(true);
    expect(P.get("shop.pct")).toBe(100);
  });
});

describe("authored pack hygiene", () => {
  it("has no stray files in the shell folder", () => {
    expect(readdirSync(path.join(AUTHORED, "parts", "prototype-shell")).sort()).toEqual([
      "1-core.js",
      "2-nav.js",
      "3-layers.js",
      "4-pager.js",
      "5-forms.js",
      "6-audit.js",
      "shell.css"
    ]);
  });
});

describe("staging", () => {
  it("inlines the shell into the starter and the authored templates and lists them", async () => {
    const root = makeTempDirSync("proto-stage-");
    const authored = path.join(root, DESIGN_PACK_AUTHORED);
    cpSync(AUTHORED, authored, { recursive: true });
    // Keep the shell's authored templates and one pinned template's guide; the rest belong to the
    // real pin (and other authored templates need its fonts).
    const example = "<html><body>App</body></html>";
    const shellIds = new Set(shellTemplates.map((t) => t.id));
    for (const skill of readdirSync(path.join(authored, "skills"))) {
      const dir = path.join(authored, "skills", skill, "templates");
      if (!existsSync(dir)) continue;
      for (const id of readdirSync(dir)) {
        const keep = shellIds.has(id) || id === "mobile-app";
        if (!keep) rmSync(path.join(dir, id), { recursive: true });
      }
    }
    rmSync(path.join(authored, "design-systems"), { recursive: true, force: true });
    const key = "open-design/design-templates/mobile-app/example.html";
    mkdirSync(path.join(root, "scripts"), { recursive: true });
    writeFileSync(
      path.join(root, DESIGN_PACK_PIN),
      JSON.stringify({
        sources: { "open-design": { repo: "o/d", revision: "abc", license: "Apache-2.0" } },
        templates: [
          {
            id: "mobile-app",
            outputType: "app_mockup",
            source: "open-design",
            path: "design-templates/mobile-app",
            files: ["example.html"]
          }
        ],
        // The code surface's design skill carries craft notes read from the staged pin.
        craft: { source: "open-design", path: "craft", files: CODE_CRAFT_NOTES },
        fileDigests: Object.fromEntries(
          [key, ...CODE_CRAFT_NOTES.map((note) => `open-design/craft/${note}`)].map((file) => [
            file,
            sha256Buffer(Buffer.from(example))
          ])
        )
      })
    );
    const fetchImpl = async () => ({
      ok: true,
      status: 200,
      arrayBuffer: async () => Buffer.from(example)
    });
    const dest = path.join(root, "out");
    await stageDesignPack({ root, runtimeDest: dest, strict: true, log: () => {}, fetchImpl });
    const pack = path.join(dest, "design-pack");
    const read = (rel) => readFileSync(path.join(pack, rel), "utf8");

    for (const t of shellTemplates) {
      const page = read(`skills/${t.skill}/templates/${t.id}/example.html`);
      expect(isComposedPrototypePage(page)).toBe(true);
      expect(page).toContain("<style data-mokun-shell>");
      expect(page).toContain("<script data-mokun-shell>");
      expect(page).not.toContain("mokun:prototype-shell");
      expect(existsSync(path.join(pack, "skills", t.skill, "templates", t.id, "GUIDE.md"))).toBe(
        true
      );
    }
    for (const skill of SKILL_PARTS["prototype-shell.html"]) {
      expect(read(`skills/${skill}/references/prototype-shell.html`)).toContain("Proto.start");
      expect(read(`skills/${skill}/references/prototype-shell.md`)).toContain("Proto.audit()");
    }
    expect(existsSync(path.join(pack, "skills/design-deck/references/prototype-shell.md"))).toBe(
      false
    );
    const index = JSON.parse(read("index.json"));
    const ours = index.templates.filter((t) => t.source === "mokun");
    expect(ours.map((t) => t.id).sort()).toEqual(shellTemplates.map((t) => t.id).sort());
    for (const t of ours) {
      expect(t).toMatchObject({
        outputType: "app_mockup",
        skill: "design-app-mockup",
        guide: `templates/${t.id}/GUIDE.md`,
        example: `templates/${t.id}/example.html`
      });
      expect(t.title).toMatch(/\S/);
      expect(t.prototype, t.id).toBe(true);
    }
    expect(index.templates.find((t) => t.id === "mobile-app").prototype).toBeUndefined();
    const skillText = read("skills/design-app-mockup/SKILL.md");
    for (const t of ours) {
      expect(skillText, t.id).toMatch(
        new RegExp(
          `^- \`templates/${t.id}\` — .* ${PROTOTYPE_TEMPLATE_NOTE.replace(/[[\]]/g, "\\$&")}$`,
          "m"
        )
      );
    }
    expect(skillText).not.toMatch(/`templates\/mobile-app` — .*multi-screen clickable prototype/);
    expect(index.templates.some((t) => t.id === "mobile-app" && t.source === "open-design")).toBe(
      true
    );
  });
});
