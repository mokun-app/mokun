// The notice's lines about the files of the design-system folder.
import { readPath, isCode, linked, list } from "./design-system-refs.js";
import {
  type ProjectDesignSystem,
  NO_STYLESHEET_OUTPUT_TYPES
} from "../../../design/project-design-system.js";

/** Tools resolve relative paths in the chat folder, which holds no design-system/ folder. */
const readHint = (filesDir: string): string =>
  `The chat folder has no design-system/ folder: read a system file by its absolute path (${readPath(filesDir, "<file>")}); the design-system/<file> copy next to a page exists only once that page links it and is written.`;

/** Where the code surface's files stand: in the workspace, a hand-off folder being Mokun's and short-lived. */
function codeFilesIntro(value: ProjectDesignSystem, dir: string): string {
  return `Its files are in ${dir} (inside this workspace). ${
    value.handoff
      ? "This hand-off folder belongs to Mokun and the next hand-off replaces it: copy the fonts, logos and assets you use into the project instead of linking here."
      : "Link a stylesheet, font or logo from a page by a path relative to that page."
  }`;
}

export function filesLines(value: ProjectDesignSystem): string[] {
  const dir = value.filesDir;
  if (!dir) return [];
  if (NO_STYLESHEET_OUTPUT_TYPES.has(value.outputType ?? "")) {
    return [
      `Its files are in ${dir}. ${readHint(dir)} This medium cannot link them from the page: follow the output type's skill for how the tokens, fonts and logos are used.`
    ];
  }
  const code = isCode(value);
  const sheet = value.stylesheets?.[0];
  const files = value.files;
  const link = (file: string): string => linked(value, file);
  const lines = code
    ? [codeFilesIntro(value, dir)]
    : [
        `Its files are in ${dir}. ${readHint(dir)}`,
        `Link each from a page by the path design-system/<file>, relative to the page (never ../ or an absolute path): after every write Mokun copies each linked file — and the fonts and images a linked stylesheet loads — next to the page, so the preview and every export (PDF, PNG, HTML, ZIP, video) show it. Do not copy them yourself.`
      ];
  if (sheet) {
    const declares = `it declares the tokens below${files?.fonts.some((font) => font.family) ? " and loads the fonts" : ""}.`;
    lines.push(
      code
        ? `- Stylesheet: ${link(sheet)} — ${declares}`
        : `- Stylesheet: ${link(sheet)} — put <link rel="stylesheet" href="${link(sheet)}"> in every page's <head>; ${declares}`
    );
  }
  const others = [...(value.stylesheets ?? []).slice(1), ...(files?.styles ?? [])];
  if (others.length > 0) lines.push(`- Other stylesheets: ${list(others.map(link))}`);
  if (files?.fonts.length) {
    lines.push(
      `- Fonts: ${list(files.fonts.map((font) => (font.family ? `${font.family} (${link(font.file)})` : link(font.file))))}${sheet ? ` — ${sheet} already loads them` : ""}`
    );
  }
  if (files?.images.length) {
    lines.push(`- Logos and images: ${list(files.images.map(link))}`);
  }
  if (value.icons) {
    lines.push(
      `- Icons: ${value.icons.count}, listed by name in ${readPath(dir, value.icons.file)} — use them before any other icon; inline the SVG, and a one-color icon takes the page's \`color\`.`
    );
    if (value.icons.sheets?.length) {
      lines.push(
        `- Icon sheets: ${list(value.icons.sheets.map((sheet) => readPath(dir, sheet)))} — pictures of the icons with each name beneath; look at them to pick icons by look (a name often says nothing about the drawing), then inline the chosen icon's file.`
      );
    }
  }
  if (files?.docs.length) {
    lines.push(
      `- Guidelines and references (read before designing, by absolute path): ${list(files.docs.map((doc) => readPath(dir, doc)))}`
    );
  }
  if (files?.more) lines.push(`- (${files.more} more files in that folder)`);
  return lines;
}
