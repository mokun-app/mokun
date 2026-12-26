/**
 * The files a website capture downloads beside the screenshots: its own-origin
 * stylesheets and logo candidates, each behind the website guard with a size
 * and time cap.
 */

import path from "node:path";

import { noteSuppressedError, unknownErrorMessage } from "../utils/unknown-error.js";
import { fetchCapped, type WebsiteGuard } from "./design-website-fetch.js";
import { isInertSvgLogo } from "./design-svg-logo.js";
import type { RawPageCapture } from "../tools/browser-verify/website-page-script.js";

const STYLE_FILE_BYTES = 1024 * 1024; // @provenance cap
const STYLE_TOTAL_BYTES = 4 * 1024 * 1024; // @provenance cap
const MAX_STYLE_FILES = 12; // @provenance cap
const LOGO_BYTES = 1536 * 1024; // @provenance cap
const MAX_LOGOS = 6; // @provenance cap
// @provenance cap
const ASSET_TIMEOUT_MS = 10_000;

const IMAGE_EXTENSIONS: Readonly<Record<string, string>> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
  "image/svg+xml": "svg",
  "image/x-icon": "ico",
  "image/vnd.microsoft.icon": "ico"
};

export interface LogoFile {
  file: string;
  from: "header" | "icon" | "social-image";
  url?: string;
  linksHome: boolean;
  contentType: string;
  width?: number;
  height?: number;
}

export interface StagedFile {
  rel: string;
  bytes: Buffer | string;
}

export async function takeStyles(
  raw: RawPageCapture,
  landing: URL,
  guard: WebsiteGuard,
  notes: string[]
): Promise<StagedFile[]> {
  const files: StagedFile[] = [];
  let total = 0;
  const sameOrigin = raw.stylesheets.filter((href) => new URL(href).origin === landing.origin);
  for (const href of sameOrigin.slice(0, MAX_STYLE_FILES)) {
    try {
      const sheet = await fetchCapped(new URL(href), {
        guard,
        maxBytes: Math.min(STYLE_FILE_BYTES, STYLE_TOTAL_BYTES - total),
        timeoutMs: ASSET_TIMEOUT_MS,
        accept: "text/css,*/*"
      });
      if (!sheet) {
        notes.push(`${href}: left out (size limit)`);
        continue;
      }
      total += sheet.body.length;
      const name = `${String(files.length + 1).padStart(2, "0")}-${path.basename(new URL(href).pathname) || "style"}`;
      files.push({
        rel: `styles/${name.replace(/[^\w.-]+/g, "_").replace(/(\.css)?$/, ".css")}`,
        bytes: `/* ${href} */\n${sheet.body.toString("utf8")}`
      });
    } catch (error) {
      noteSuppressedError("design-website-assets.style", error, "best-effort");
      notes.push(`${href}: ${unknownErrorMessage(error).split("\n")[0]}`);
    }
  }
  const skipped = raw.stylesheets.length - sameOrigin.length;
  if (skipped > 0)
    notes.push(`${skipped} stylesheet(s) from other hosts were listed, not downloaded`);
  return files;
}

interface LogoSource {
  from: LogoFile["from"];
  url?: string;
  markup?: string;
  linksHome: boolean;
  width?: number;
  height?: number;
}

function logoSources(raw: RawPageCapture, landing: URL): LogoSource[] {
  const header: LogoSource[] = raw.logos
    .map((logo) => ({
      from: "header" as const,
      linksHome: logo.linksHome,
      width: Math.round(logo.width),
      height: Math.round(logo.height),
      ...(logo.src ? { url: logo.src } : {}),
      ...(logo.markup ? { markup: logo.markup } : {})
    }))
    .sort((a, b) => Number(b.linksHome) - Number(a.linksHome));
  const area = (sizes: string) => Number(/^(\d+)x/.exec(sizes)?.[1] ?? 0);
  const icons = [...raw.icons]
    .sort((a, b) => area(b.sizes) - area(a.sizes))
    .map((icon) => ({ from: "icon" as const, url: icon.href, linksHome: false }));
  const social = raw.ogImage
    ? [{ from: "social-image" as const, url: new URL(raw.ogImage, landing).href, linksHome: false }]
    : [];
  return [...header, ...icons, ...social];
}

export async function takeLogos(
  raw: RawPageCapture,
  landing: URL,
  guard: WebsiteGuard,
  notes: string[]
): Promise<{ files: StagedFile[]; logos: LogoFile[] }> {
  const files: StagedFile[] = [];
  const logos: LogoFile[] = [];
  const seen = new Set<string>();
  for (const source of logoSources(raw, landing)) {
    if (logos.length >= MAX_LOGOS) break;
    const key = source.url ?? source.markup ?? "";
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const index = String(logos.length + 1).padStart(2, "0");
    const meta = {
      from: source.from,
      linksHome: source.linksHome,
      ...(source.url ? { url: source.url } : {}),
      ...(source.width ? { width: source.width, height: source.height } : {})
    };
    if (source.markup) {
      if (!isInertSvgLogo(source.markup)) continue;
      const file = `assets/logo-${index}.svg`;
      files.push({ rel: file, bytes: source.markup });
      logos.push({ ...meta, file, contentType: "image/svg+xml" });
      continue;
    }
    try {
      const image = await fetchCapped(new URL(source.url!, landing), {
        guard,
        maxBytes: LOGO_BYTES,
        timeoutMs: ASSET_TIMEOUT_MS,
        accept: "image/*"
      });
      const extension = image ? IMAGE_EXTENSIONS[image.contentType] : undefined;
      if (!image || !extension) {
        notes.push(`${source.url}: not a usable image (size limit or type)`);
        continue;
      }
      if (extension === "svg" && !isInertSvgLogo(image.body.toString("utf8"))) continue;
      const file = `assets/logo-${index}.${extension}`;
      files.push({ rel: file, bytes: image.body });
      logos.push({ ...meta, file, contentType: image.contentType });
    } catch (error) {
      noteSuppressedError("design-website-assets.logo", error, "best-effort");
      notes.push(`${source.url}: ${unknownErrorMessage(error).split("\n")[0]}`);
    }
  }
  return { files, logos };
}
