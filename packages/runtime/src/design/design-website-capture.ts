import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { captureRequestPolicy } from "../tools/browser-verify/render-network.js";
import {
  FINISH_ANIMATIONS_SCRIPT,
  settleFonts,
  withRenderPage
} from "../tools/browser-verify/render-page.js";
import { noteSuppressedError, unknownErrorMessage } from "../utils/unknown-error.js";
import { DesignRefusalError, refuse, type DesignRefusal } from "./design-error.js";
import {
  admitWebsiteUrl,
  fetchCapped,
  publicWebsiteGuard,
  type WebsiteGuard
} from "./design-website-fetch.js";
import { PAGE_SCRIPT, type RawPageCapture } from "../tools/browser-verify/website-page-script.js";
import { summarizeCapture, type WebsiteTokens } from "../tools/browser-verify/website-tokens.js";
import { takeLogos, takeStyles, type LogoFile, type StagedFile } from "./design-website-assets.js";
import { truncate } from "../utils/text-utils.js";
import { trimEnds } from "../utils/char-trim.js";

/**
 * A live website as a read-only design source: one page and the stylesheets
 * and logos it names, captured once into `<root>/<slug>/` —
 * `desktop.png` / `phone.png`, `extracted.json` (computed values by element
 * role, palette, type, radii, spacing, custom properties, logo candidates),
 * `styles/` (its own-origin stylesheets), `assets/` (logo candidates) and
 * `SOURCE.md`. The page renders in the one headless render page with network
 * allowed only for its own origin plus stylesheet and font hosts
 * (`captureRequestPolicy`); every address — page, redirect hop, stylesheet,
 * logo, shared host — passes the website guard, and every download has a
 * size and time cap. The draft replaces an earlier capture atomically.
 */

const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };
const MAX_SHOT_HEIGHT = 2400; // @provenance cap
const PAGE_BYTES = 6 * 1024 * 1024; // @provenance cap
/**
 * Safety caps on a user-requested site import (page, whole capture, one asset).
 * An import is rare and meets a different host each time, so there is no
 * repeated cost on this machine to learn a deadline from.
 * @provenance cap
 */
const PAGE_TIMEOUT_MS = 20_000;
// @provenance cap
const CAPTURE_DEADLINE_MS = 90_000;
const SETTLE_NETWORK_MS = 4_000; // @provenance cap
export interface WebsiteExtraction extends WebsiteTokens {
  logoCandidates: LogoFile[];
  /** Resources the capture could not take, and why. */
  notes: string[];
}

export interface WebsiteDraft {
  /** Absolute path of the draft folder. */
  path: string;
  slug: string;
  url: string;
  finalUrl: string;
  capturedAt: string;
  desktop: string;
  phone: string;
  warnings: string[];
}

export type WebsiteCaptureResult = { ok: true; draft: WebsiteDraft } | DesignRefusal;

export const websiteSlug = (url: URL): string => {
  const host =
    trimEnds(
      url.hostname
        .toLowerCase()
        .replace(/^www\./, "")
        .replace(/[^a-z0-9]+/g, "-"),
      "-"
    ).slice(0, 40) || "site";
  const key = `${url.origin}${url.pathname}${url.search}`.toLowerCase();
  return `${host}-${createHash("sha1").update(key).digest("hex").slice(0, 8)}`;
};

const inFlight = new Map<string, Promise<WebsiteCaptureResult>>();

/** Capture (or re-capture) a website; the same address already capturing joins that run. */
export async function captureWebsite(
  input: string,
  options: { root: string; guard?: WebsiteGuard }
): Promise<WebsiteCaptureResult> {
  const guard = options.guard ?? publicWebsiteGuard;
  const admitted = await admitWebsiteUrl(input, guard);
  if (!admitted.ok) return admitted;
  const slug = websiteSlug(admitted.url);
  const running = inFlight.get(slug);
  if (running) return running;
  const run = captureInto(admitted.url, slug, options.root, guard)
    .catch((error: unknown) =>
      error instanceof DesignRefusalError
        ? error.refusal
        : refuse("capture_failed", {
            detail: truncate(unknownErrorMessage(error).split("\n")[0]!, 200, "")
          })
    )
    .finally(() => inFlight.delete(slug));
  inFlight.set(slug, run);
  return run;
}

async function resolveLandingPage(url: URL, guard: WebsiteGuard): Promise<URL> {
  const response = await fetchCapped(url, {
    guard,
    maxBytes: PAGE_BYTES,
    timeoutMs: PAGE_TIMEOUT_MS,
    accept: "text/html,application/xhtml+xml"
  });
  if (!response) throw new Error("the page is larger than the size limit");
  if (!/html/.test(response.contentType)) throw new Error("the address is not a web page");
  return response.url;
}

interface RenderedPage {
  raw: RawPageCapture;
  desktop: Buffer;
  phone: Buffer;
  blocked: string[];
}

async function renderPage(landing: URL, guard: WebsiteGuard): Promise<RenderedPage> {
  const sharedHost = async (host: string) =>
    (await guard.admit(new URL(`https://${host}/`))) === null;
  const rendered = await withRenderPage(
    {
      javaScript: true,
      width: DESKTOP.width,
      height: DESKTOP.height,
      network: captureRequestPolicy({ pageOrigin: landing.origin, sharedHost }),
      freshNetwork: true,
      deadlineMs: CAPTURE_DEADLINE_MS
    },
    async (page, network) => {
      page.setDefaultTimeout(PAGE_TIMEOUT_MS);
      await page.goto(landing.href, { waitUntil: "load", timeout: PAGE_TIMEOUT_MS });
      await page
        .waitForLoadState("networkidle", { timeout: SETTLE_NETWORK_MS })
        .catch((error: unknown) =>
          noteSuppressedError("design-website-capture.idle", error, "probe")
        );
      await settleFonts(page);
      await page.evaluate(FINISH_ANIMATIONS_SCRIPT);
      const raw = await page.evaluate<RawPageCapture>(PAGE_SCRIPT);
      const shot = async (width: number, minHeight: number) => {
        const height = await page.evaluate<number>("document.documentElement.scrollHeight");
        return page.screenshot({
          fullPage: true,
          clip: {
            x: 0,
            y: 0,
            width,
            height: Math.min(Math.max(height, minHeight), MAX_SHOT_HEIGHT)
          }
        });
      };
      const desktop = await shot(DESKTOP.width, DESKTOP.height);
      await page.setViewportSize(PHONE);
      await page.waitForTimeout(400);
      const phone = await shot(PHONE.width, PHONE.height);
      return { raw, desktop, phone, blocked: network?.report().blocked ?? [] };
    }
  );
  if (!rendered) throw new Error("the headless browser is not available");
  return rendered;
}

function sourceNote(
  draft: Omit<WebsiteDraft, "path" | "desktop" | "phone" | "warnings">,
  e: WebsiteExtraction,
  styles: number,
  blocked: string[]
): string {
  return [
    `# Website source: ${draft.url}`,
    "",
    `Captured ${draft.capturedAt}${draft.finalUrl !== draft.url ? ` (the address redirected to ${draft.finalUrl})` : ""}. One page, rendered once in a headless browser; nothing else of the site was visited.`,
    "",
    "## What is here",
    "",
    "- `desktop.png` (1440 px wide) and `phone.png` (390 px wide): the page as rendered, cut at 2400 px.",
    "- `extracted.json`: values measured from computed styles. `roles` holds the most frequent value per element role (`h1`…`h6`, `paragraph`, `link`, `button`, `input`, `card`, `nav`, `header`, `footer`, `page`); `palette`, `typography`, `radii`, `shadows` and `spacing` count the whole page; `customProperties` are the `:root` variables its stylesheets declare (`dark` from `prefers-color-scheme: dark` rules); `logoCandidates` list the files in `assets/`.",
    `- \`styles/\`: ${styles} stylesheet(s) served from the page's own origin, as fetched.`,
    `- \`assets/\`: ${e.logoCandidates.length} logo candidate(s): images in the page header, the declared icons and the social-share image.`,
    "",
    "## Limits",
    "",
    "- The page was loaded without cookies or a sign-in, and no consent banner was dismissed; what it shows to a first-time visitor is what was measured.",
    "- Only the landing page was read. Other pages, hover and focus states, and dark mode toggled by a script (not by `prefers-color-scheme`) are not captured.",
    "- Stylesheets, fonts and images from other hosts were not downloaded, so their custom properties may be missing from `customProperties`.",
    "- Counts and `accents` are measurements, not decisions: which color is the brand's accent is for the design-system step to judge against the screenshots.",
    "- Logos and images belong to the site's owner; keep them for the user's own brand work.",
    ...(blocked.length > 0
      ? ["", "## Requests the capture blocked", "", ...blocked.map((entry) => `- ${entry}`)]
      : []),
    ...(e.notes.length > 0
      ? ["", "## Not captured", "", ...e.notes.map((note) => `- ${note}`)]
      : []),
    ""
  ].join("\n");
}

async function captureInto(
  url: URL,
  slug: string,
  root: string,
  guard: WebsiteGuard
): Promise<WebsiteCaptureResult> {
  const landing = await resolveLandingPage(url, guard);
  const rendered = await renderPage(landing, guard);
  const notes: string[] = [];
  const styles = await takeStyles(rendered.raw, landing, guard, notes);
  const { files: logoFiles, logos } = await takeLogos(rendered.raw, landing, guard, notes);
  const capturedAt = new Date().toISOString();
  const extraction: WebsiteExtraction = {
    ...summarizeCapture(rendered.raw, { url: url.href, finalUrl: landing.href, capturedAt }),
    logoCandidates: logos,
    notes
  };
  const draft = {
    url: url.href,
    finalUrl: landing.href,
    slug,
    capturedAt
  };
  const staged: StagedFile[] = [
    { rel: "desktop.png", bytes: rendered.desktop },
    { rel: "phone.png", bytes: rendered.phone },
    { rel: "extracted.json", bytes: `${JSON.stringify(extraction, null, 2)}\n` },
    { rel: "SOURCE.md", bytes: sourceNote(draft, extraction, styles.length, rendered.blocked) },
    {
      rel: ".mokun-design-source.json",
      bytes: `${JSON.stringify({ kind: "website", ...draft }, null, 2)}\n`
    },
    ...styles,
    ...logoFiles
  ];
  const target = path.join(root, slug);
  const staging = path.join(root, `.${slug}-${process.pid}-${randomBytes(4).toString("hex")}`);
  try {
    for (const file of staged) {
      const abs = path.join(staging, ...file.rel.split("/"));
      mkdirSync(path.dirname(abs), { recursive: true });
      writeFileSync(abs, file.bytes);
    }
    rmSync(target, { recursive: true, force: true });
    renameSync(staging, target);
  } finally {
    if (existsSync(staging)) rmSync(staging, { recursive: true, force: true });
  }
  return {
    ok: true,
    draft: {
      ...draft,
      path: target,
      desktop: path.join(target, "desktop.png"),
      phone: path.join(target, "phone.png"),
      warnings: notes
    }
  };
}
