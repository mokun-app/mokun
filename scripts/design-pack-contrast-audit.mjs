/**
 * Template × design-system contrast audit. Renders every staged template example plain and
 * with each sampled system linked (a system with a dark variant also with `data-theme="dark"`),
 * runs the runtime's contrast check on each (decks: several slides), and reports the failures
 * a system introduces. Needs a built runtime (`npx tsc -b`) and a staged pack.
 *
 *   node scripts/design-pack-contrast-audit.mjs <stageDir> [--out report.json] [--summary summary.md]
 *     [--systems carbon,nord,…] [--templates design-deck/simple-deck,…] [--slides <cap>] [--parallel 8]
 *
 * A deck is checked on every slide (`--slides` caps it with an even spread); a template page
 * resolves `vendor/…` scripts from its skill like a design chat does (`design-page-vendor.ts`).
 */

import { createServer } from "node:http";
import { readFileSync, writeFileSync, existsSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright";

import { attributeScript } from "./design-pack-contrast-attribute.mjs";
import {
  COLOR_ROLES,
  designedPairs,
  linkSystem,
  rankTemplates,
  regressionPaths,
  renderSummary,
  sampleSlides,
  summarizeTemplate,
  weakVariants
} from "./design-pack-contrast-report.mjs";
import { loadRuntimeSource } from "./lib/runtime-source.mjs";

const { vendorSourceDirs } = await loadRuntimeSource(
  () => import("../packages/runtime/src/design/design-page-vendor.ts")
);

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const INSPECT = "packages/runtime/dist/tools/browser-verify/render-inspect.js";
const DEFAULT_SYSTEMS = [
  "carbon",
  "nord",
  "rose-pine",
  "tokyo-night",
  "catppuccin",
  "luxury",
  "neon",
  "cafe",
  "primer",
  "warm-editorial"
];
const MIME = {
  ".html": "text/html",
  ".css": "text/css",
  ".js": "text/javascript",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".png": "image/png",
  ".jpg": "image/jpeg"
};
const SETTLE_MS = 250;
const SLIDE_MS = 90;
const LOAD_TIMEOUT_MS = 15000;

const PROBE_ROLES = `(() => {
  const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const out = {};
  for (const role of ${JSON.stringify(COLOR_ROLES)}) {
    const el = document.createElement("i");
    el.style.color = "var(--" + role + ")";
    document.body.append(el);
    canvas.clearRect(0, 0, 1, 1);
    canvas.fillStyle = getComputedStyle(el).color;
    canvas.fillRect(0, 0, 1, 1);
    const [r, g, b] = canvas.getImageData(0, 0, 1, 1).data;
    out[role] = "#" + [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("");
    el.remove();
  }
  return out;
})()`;

const SETTLE = "document.getAnimations().forEach((a) => { try { a.finish(); } catch {} })";

function flag(args, name, fallback) {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : fallback;
}

/**
 * The file a request names: the staged file, or for `<skill>/templates/<id>/vendor/<rest>` the shared
 * script the skill stages outside the template folder (the folders a design chat copies it from).
 */
export function vendorFile(stageDir, pathname) {
  const file = path.join(stageDir, pathname);
  if (existsSync(file)) return file;
  const at = /^(.*\/skills\/[^/]+)\/templates\/[^/]+\/vendor\/(.+)$/.exec(pathname);
  if (!at) return file;
  const rest = at[2];
  if (rest.split("/").includes("..")) return file;
  const found = vendorSourceDirs(path.join(stageDir, at[1])).map((dir) => path.join(dir, rest));
  return found.find((candidate) => existsSync(candidate)) ?? file;
}

/** Serves the staged pack; `?s=<system>&t=dark` returns the page with that system linked, `/__probe` an empty page doing the same. */
function serve(stageDir) {
  const server = createServer((req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    const system = url.searchParams.get("s");
    const theme = url.searchParams.get("t");
    const link = system ? `/design-pack/design-systems/${system}/tokens.css` : null;
    if (url.pathname === "/__probe") {
      const rows = url.searchParams.has("pairs")
        ? designedPairs().map(
            ([fg, bg]) =>
              `<p style="margin:0;font-size:16px;color:var(--${fg});background:var(--${bg})">${fg} on ${bg}</p>`
          )
        : [];
      res.setHeader("content-type", "text/html");
      res.end(
        `<!doctype html><html${theme ? ` data-theme="${theme}"` : ""}><head><link rel="stylesheet" href="${link}"></head><body>${rows.join("")}</body></html>`
      );
      return;
    }
    const file = vendorFile(stageDir, decodeURIComponent(url.pathname));
    if (!file.startsWith(stageDir) || !existsSync(file) || !statSync(file).isFile()) {
      res.statusCode = 404;
      res.end();
      return;
    }
    res.setHeader("content-type", MIME[path.extname(file)] ?? "application/octet-stream");
    const body = readFileSync(file);
    res.end(link && file.endsWith(".html") ? linkSystem(body.toString("utf8"), link, theme) : body);
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server)));
}

async function renderSlides(page, url, script, maxSlides) {
  await page.goto(url, { waitUntil: "load", timeout: LOAD_TIMEOUT_MS });
  await page.waitForTimeout(SETTLE_MS);
  const total = await page.evaluate("window.mokunDeck ? window.mokunDeck.total : 0");
  const slides = [];
  for (const n of sampleSlides(total, maxSlides)) {
    if (total > 1) {
      await page.evaluate(`window.mokunDeck.go(${n})`);
      await page.waitForTimeout(SLIDE_MS);
    }
    await page.evaluate(SETTLE);
    slides.push({ slide: total > 1 ? n : 0, findings: await page.evaluate(script) });
  }
  return slides;
}

async function auditTemplate(page, base, entry, variants, script, maxSlides) {
  const url = (v) =>
    `${base}/design-pack/${entry.example}${v ? `?s=${v.system}${v.theme === "dark" ? "&t=dark" : ""}` : ""}`;
  const result = {
    skill: entry.skill,
    id: entry.id,
    outputType: entry.outputType,
    plain: [],
    variants: []
  };
  try {
    result.plain = await renderSlides(page, url(null), script, maxSlides);
    for (const variant of variants) {
      result.variants.push({
        ...variant,
        slides: await renderSlides(page, url(variant), script, maxSlides)
      });
    }
    const paths = regressionPaths(result);
    if (paths.length) {
      await page.goto(url(null), { waitUntil: "load", timeout: LOAD_TIMEOUT_MS });
      const decls = await page.evaluate(attributeScript(paths));
      result.decls = Object.fromEntries(decls.map((d) => [d.path, d]));
    }
  } catch (error) {
    result.error = error instanceof Error ? error.message.split("\n")[0] : String(error);
  }
  return result;
}

/** Each variant's resolved role colors, and the pairings the system itself fails (the same check, on a page of role pairs). */
async function readRoles(context, base, variants, script) {
  const roles = {};
  const intrinsic = {};
  const page = await context.newPage();
  for (const { system, theme } of variants) {
    const query = `s=${system}${theme === "dark" ? "&t=dark" : ""}`;
    await page.goto(`${base}/__probe?${query}`);
    (roles[system] ??= {})[theme] = await page.evaluate(PROBE_ROLES);
    await page.goto(`${base}/__probe?${query}&pairs`);
    const failing = await page.evaluate(script);
    (intrinsic[system] ??= {})[theme] = failing.map((f) => ({
      pair: f.text,
      ratio: f.ratio,
      needs: f.needs
    }));
  }
  await page.close();
  return { roles, intrinsic };
}

export async function runAudit({
  stageDir,
  systems,
  only,
  maxSlides,
  parallel,
  log = console.error
}) {
  const { LOW_CONTRAST_DETAIL_SCRIPT } = await import(pathToFileURL(path.join(ROOT, INSPECT)).href);
  const index = JSON.parse(readFileSync(path.join(stageDir, "design-pack", "index.json"), "utf8"));
  const templates = index.templates
    .filter((t) => t.outputType !== "html_email" && (!only || only.includes(`${t.skill}/${t.id}`)))
    .map((t) => ({ ...t, example: `skills/${t.skill}/${t.example}` }));
  const darkSystems = systems.filter((id) =>
    /data-theme=["']?dark/.test(
      readFileSync(path.join(stageDir, "design-pack", "design-systems", id, "tokens.css"), "utf8")
    )
  );
  const variants = systems.flatMap((system) => [
    { system, theme: "light" },
    ...(darkSystems.includes(system) ? [{ system, theme: "dark" }] : [])
  ]);
  const server = await serve(stageDir);
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      reducedMotion: "reduce"
    });
    await context.route("**/*", (route) =>
      route.request().url().startsWith(base) ? route.continue() : route.abort()
    );
    const { roles, intrinsic } = await readRoles(
      context,
      base,
      variants,
      LOW_CONTRAST_DETAIL_SCRIPT
    );
    const queue = [...templates];
    const rendered = [];
    const worker = async () => {
      const page = await context.newPage();
      for (let entry = queue.shift(); entry; entry = queue.shift()) {
        rendered.push(
          await auditTemplate(page, base, entry, variants, LOW_CONTRAST_DETAIL_SCRIPT, maxSlides)
        );
        if (rendered.length % 20 === 0)
          log(`[contrast-audit] ${rendered.length}/${templates.length}`);
      }
      await page.close();
    };
    await Promise.all(Array.from({ length: parallel }, worker));
    const weak = weakVariants(intrinsic);
    const rolesOf = (system, theme) => roles[system]?.[theme] ?? {};
    return {
      systems,
      darkSystems,
      roles,
      intrinsic,
      weakVariants: [...weak],
      templates: rankTemplates(
        rendered.map((r) =>
          summarizeTemplate(r, {
            rolesOf,
            declsOf: (p) => r.decls?.[p],
            isWeakVariant: (system, theme) => weak.has(`${system}/${theme}`),
            intrinsicOf: (system, theme) =>
              new Set((intrinsic[system]?.[theme] ?? []).map((f) => f.pair))
          })
        )
      )
    };
  } finally {
    await browser.close();
    server.close();
  }
}

async function main(args) {
  const stageDir = args[0] && !args[0].startsWith("--") ? path.resolve(args[0]) : null;
  if (!stageDir || !existsSync(path.join(stageDir, "design-pack", "index.json")))
    throw new Error(
      "usage: design-pack-contrast-audit.mjs <stageDir> [--out report.json] [--summary summary.md] [--systems a,b] [--templates skill/id,…] [--slides <cap>] [--parallel 8]"
    );
  const report = await runAudit({
    stageDir,
    systems: (flag(args, "--systems") ?? DEFAULT_SYSTEMS.join(",")).split(","),
    only: flag(args, "--templates")?.split(","),
    maxSlides: Number(flag(args, "--slides", Infinity)),
    parallel: Number(flag(args, "--parallel", 8))
  });
  const out = flag(args, "--out");
  const summary = renderSummary(report);
  if (out) writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
  const summaryOut = flag(args, "--summary");
  if (summaryOut) writeFileSync(summaryOut, `${summary}\n`);
  else console.log(summary);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
