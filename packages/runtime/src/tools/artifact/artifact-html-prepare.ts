import { PHOSPHOR_ICONS_STYLESHEET } from "../phosphor-icon-names.generated.js";
import { resolvePhosphorIcon } from "../phosphor-icon-resolve.js";

/** An emoji that opens an element's text stands in for an icon; one inside a sentence is content. */
/**
 * An emoji used as an element's icon: the first glyph of an element's text is
 * one that renders as an emoji (Emoji_Presentation, or a pictograph with VS16).
 * Typographic symbols that render as text (★ ✓ → ©) are not icons here.
 */
export const EMOJI_ICON_RE = />\s*(?:\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F)/gu;

export function hasEmojiIconUsage(content: string): boolean {
  EMOJI_ICON_RE.lastIndex = 0;
  return EMOJI_ICON_RE.test(content);
}

function ensureHtmlHead(content: string): string {
  if (/<head[\s>]/i.test(content)) return content;
  if (/<html[\s>]/i.test(content)) {
    return content.replace(/<html([^<>]*)>/i, "<html$1><head></head>");
  }
  return `<!doctype html><html><head></head><body>${content}</body></html>`;
}

export function hasViewportMeta(content: string): boolean {
  return /<meta[^<>]+name=["']viewport["']/i.test(content);
}

function ensureViewportMeta(content: string): { content: string; changed: boolean } {
  if (hasViewportMeta(content)) return { content, changed: false };
  const next = ensureHtmlHead(content).replace(
    /<head([^<>]*)>/i,
    '<head$1><meta name="viewport" content="width=device-width, initial-scale=1">'
  );
  return { content: next, changed: next !== content };
}

/** Pages that use `ph` icon classes get the stylesheet those classes need. */
function ensurePhosphorIconsLink(content: string): { content: string; changed: boolean } {
  if (/@phosphor-icons\/web|phosphor-icons/i.test(content)) return { content, changed: false };
  const link = `<link rel="stylesheet" href="${PHOSPHOR_ICONS_STYLESHEET}">`;
  const next = ensureHtmlHead(content).replace(/<head([^<>]*)>/i, `<head$1>${link}`);
  return { content: next, changed: next !== content };
}

/**
 * Snap every `ph-<name>` class the model wrote to a real Phosphor icon. Models
 * invent icon names that do not exist in the loaded stylesheet, so the glyph
 * silently fails to render. Validating against the authoritative
 * name set here means a shipped artifact never carries a dead icon class,
 * whatever the model guessed. Only tokens inside a class attribute are touched,
 * and weight classes / already-valid names pass through untouched.
 */
function repairPhosphorIconClasses(content: string): { content: string; count: number } {
  let count = 0;
  const next = content.replace(
    /\bclass=(["'])([^"']*\bph\b[^"']*)\1/gi,
    (full, quote: string, classes: string) => {
      const repaired = classes
        .split(/\s+/)
        .filter(Boolean)
        .map((className) => {
          if (!className.toLowerCase().startsWith("ph-")) return className;
          const resolution = resolvePhosphorIcon(className);
          if (resolution.ok || !resolution.repaired) return className;
          count++;
          return resolution.repaired;
        })
        .join(" ");
      return `class=${quote}${repaired}${quote}`;
    }
  );
  return { content: next, count };
}

export function prepareHtmlArtifactContent(content: string): {
  content: string;
  autoFixes: string[];
} {
  const autoFixes: string[] = [];
  let next = content;

  const viewport = ensureViewportMeta(next);
  if (viewport.changed) {
    next = viewport.content;
    autoFixes.push("added viewport meta tag");
  }

  const repaired = repairPhosphorIconClasses(next);
  if (repaired.count > 0) {
    next = repaired.content;
    autoFixes.push(
      `corrected ${repaired.count} invalid Phosphor icon name${repaired.count === 1 ? "" : "s"}`
    );
  }

  if (/class=["'][^"']*\bph\b/i.test(next)) {
    const icons = ensurePhosphorIconsLink(next);
    if (icons.changed) {
      next = icons.content;
      autoFixes.push("added Phosphor Icons stylesheet");
    }
  }

  return { content: next, autoFixes };
}
