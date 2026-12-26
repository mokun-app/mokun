import { stat } from "node:fs/promises";
import path from "node:path";
import {
  DEFAULT_SCAN_IGNORED_DIRS,
  findWorkspaceFiles,
  normalizeRelPath,
  readScannableText,
  resolveCandidateScanPaths,
  workspaceScanPath
} from "../../workspace/workspace-scan-utils.js";
import { notJudgedField } from "../../workspace/third-party-source.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

type AssetSeverity = "error" | "warning";

export interface AssetIntegrationFinding {
  severity: AssetSeverity;
  file: string;
  message: string;
  detail?: string;
}

const IMAGE_FILE_RE = /\.(?:png|jpe?g|gif|webp|svg)$/i;
const ZIP_FILE_RE = /\.zip$/i;
/** Markup, scripts, styles, and SVG that can wire an on-disk image. */
const IMAGE_WIRING_FILE_RE = /\.(?:html?|[cm]?[jt]sx?|css|svg)$/i;

/** Structural image-wiring cues — canvas APIs, HTML img/srcset, CSS url(), SVG use, masks. */
const IMAGE_LOAD_RE =
  /\b(?:drawImage|createImageBitmap|loadImage|new\s+Image\s*\(|HTMLImageElement|ImageBitmap)\b|<img\b|<use\b|<image\b|\bsrcset\s*=|\b(?:background-image|mask-image|-webkit-mask-image)\b|url\s*\(|\b(?:next\/image|react-native)\b|\bImage\s*\.\s*(?:src|create)|from\s+['"]next\/image['"]/i;

const QUOTED_IMAGE_PATH_RE = /['"`]([^'"`]*\.(?:png|jpe?g|gif|webp|svg))['"`]/gi;

const PROCEDURAL_CANVAS_RE =
  /\b(?:getContext\s*\(\s*["']2d["']|CanvasRenderingContext2D|requestAnimationFrame|\.fillRect\s*\(|\.strokeRect\s*\(|\.arc\s*\(|\.lineTo\s*\(|\.moveTo\s*\(|\.fillText\s*\()/;

/** Images under documentation folders illustrate docs; no code is expected to load them. */
const DOC_DIR_RE = /(?:^|\/)(?:docs?|documentation)\//i;
const HTML_FILE_RE = /\.html?$/i;

async function collectWorkspaceAssetFiles(
  workspaceRoot: string,
  limit: number
): Promise<{
  images: string[];
  zips: string[];
}> {
  const images = await findWorkspaceFiles({
    workspaceRoot,
    limit,
    filePattern: IMAGE_FILE_RE,
    ignoredDirs: DEFAULT_SCAN_IGNORED_DIRS
  });
  const zips = await findWorkspaceFiles({
    workspaceRoot,
    limit: Math.min(limit, 40),
    filePattern: ZIP_FILE_RE,
    ignoredDirs: DEFAULT_SCAN_IGNORED_DIRS
  });
  return { images, zips };
}

function collectQuotedImageRefs(content: string): string[] {
  const refs: string[] = [];
  for (const match of content.matchAll(QUOTED_IMAGE_PATH_RE)) {
    const ref = match[1]?.trim();
    if (ref && !ref.startsWith("data:")) refs.push(ref);
  }
  return refs;
}

async function fileExists(workspaceRoot: string, relPath: string): Promise<boolean> {
  const abs = workspaceScanPath(workspaceRoot, relPath);
  if (!abs) return false;
  try {
    const info = await stat(abs);
    return info.isFile();
  } catch (error) {
    noteSuppressedError("workspace-asset-integration-check.fileExists", error, "probe");
    return false;
  }
}

/** How the code loads images: by element or canvas, and which quoted paths name no file. */
async function scanImageWiring(
  workspaceRoot: string,
  codePaths: readonly string[]
): Promise<{
  usesImageLoading: boolean;
  usesProceduralCanvas: boolean;
  missingRefs: Set<string>;
}> {
  let usesImageLoading = false;
  let usesProceduralCanvas = false;
  const missingRefs = new Set<string>();

  for (const relPath of codePaths) {
    const abs = workspaceScanPath(workspaceRoot, relPath);
    const content = abs ? await readScannableText(abs) : null;
    if (content === null) continue;

    if (IMAGE_LOAD_RE.test(content)) usesImageLoading = true;
    if (PROCEDURAL_CANVAS_RE.test(content)) usesProceduralCanvas = true;

    for (const ref of collectQuotedImageRefs(content)) {
      const normalizedRef = normalizeRelPath(ref.replace(/^\.\//, ""));
      if (await fileExists(workspaceRoot, normalizedRef)) continue;
      // Resolve relative to the code file directory.
      const fromCodeDir = normalizeRelPath(path.join(path.dirname(relPath), normalizedRef));
      if (await fileExists(workspaceRoot, fromCodeDir)) continue;
      missingRefs.add(`${relPath} → ${ref}`);
    }
  }

  return { usesImageLoading, usesProceduralCanvas, missingRefs };
}

function assetFindings(facts: {
  zips: string[];
  images: string[];
  codePaths: string[];
  hasHtmlSurface: boolean;
  usesImageLoading: boolean;
  usesProceduralCanvas: boolean;
  missingRefs: Set<string>;
}): AssetIntegrationFinding[] {
  const { zips, images, codePaths, missingRefs } = facts;
  const { hasHtmlSurface, usesImageLoading, usesProceduralCanvas } = facts;
  const findings: AssetIntegrationFinding[] = [];

  if (zips.length > 0 && images.length === 0 && !usesProceduralCanvas) {
    findings.push({
      severity: "warning",
      file: zips[0]!,
      message:
        "Zip archive present but no raster/vector images found — assets may not be extracted.",
      detail:
        "Run `unzip -o <archive> -d assets/` (allow unzip in shell permissions) and load sprites via drawImage or new Image()."
    });
  }

  // Without a page or a canvas the code has no render path an image could be wired into.
  const hasRenderSurface = hasHtmlSurface || usesProceduralCanvas || usesImageLoading;
  if (images.length > 0 && hasRenderSurface && !usesImageLoading) {
    findings.push({
      severity: "error",
      file: images[0]!,
      message: `${images.length} image file(s) on disk but no image-loading code (drawImage, <img>, srcset, CSS url(), new Image).`,
      detail:
        "Images are not wired into the page or render path — UI may still use placeholders only."
    });
  }

  if (missingRefs.size > 0) {
    const sample = [...missingRefs].slice(0, 6).join("; ");
    findings.push({
      severity: "warning",
      file: codePaths[0] ?? "workspace",
      message: `${missingRefs.size} quoted image path(s) in code do not resolve to files.`,
      detail: sample
    });
  }

  return findings;
}

export async function workspaceAssetIntegrationCheck(
  workspaceRoot: string,
  args: Record<string, unknown> = {}
): Promise<string> {
  const maxFiles = Math.max(1, Math.min(200, Math.floor(Number(args.max_files) || 120)));
  const requestedPaths = Array.isArray(args.paths)
    ? (args.paths as unknown[])
        .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
        .map((item) => normalizeRelPath(item.trim()))
    : undefined;

  const { paths: scanPaths, thirdParty } = await resolveCandidateScanPaths({
    workspaceRoot,
    ...(requestedPaths && requestedPaths.length > 0 ? { requestedPaths } : {}),
    filePattern: IMAGE_WIRING_FILE_RE,
    maxFiles
  });

  const wiringFromDisk = await findWorkspaceFiles({
    workspaceRoot,
    limit: maxFiles,
    filePattern: IMAGE_WIRING_FILE_RE,
    ignoredDirs: DEFAULT_SCAN_IGNORED_DIRS
  });
  const wiringPaths = [...new Set([...scanPaths, ...wiringFromDisk])];
  const codePaths = wiringPaths.filter((filePath) => IMAGE_WIRING_FILE_RE.test(filePath));
  const collected = await collectWorkspaceAssetFiles(workspaceRoot, maxFiles);
  const zips = collected.zips;
  const images = collected.images.filter((file) => !DOC_DIR_RE.test(file));

  const hasHtmlSurface = codePaths.some((filePath) => HTML_FILE_RE.test(filePath));
  const { usesImageLoading, usesProceduralCanvas, missingRefs } = await scanImageWiring(
    workspaceRoot,
    codePaths
  );

  const findings = assetFindings({
    zips,
    images,
    codePaths,
    hasHtmlSurface,
    usesImageLoading,
    usesProceduralCanvas,
    missingRefs
  });

  const errors = findings.filter((f) => f.severity === "error");
  const warnings = findings.filter((f) => f.severity === "warning");
  const success = errors.length === 0;

  return JSON.stringify({
    success,
    summary: success
      ? warnings.length > 0
        ? `Asset integration check passed with ${warnings.length} warning(s).`
        : `Asset integration check passed (${images.length} image(s)).`
      : `Asset integration check failed: ${errors.length} error(s), ${warnings.length} warning(s).`,
    image_count: images.length,
    zip_count: zips.length,
    error_count: errors.length,
    warning_count: warnings.length,
    ...notJudgedField(thirdParty),
    findings: findings.slice(0, 40)
  });
}
