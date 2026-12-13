import { rels } from "../../tools/office-edit/pptx-template-master.js";
import { cssColor, type Rgba } from "./colors.js";
import type { PartScope, RenderEnv } from "./env.js";
import { levelBase, type TextLayer } from "./text-chain.js";
import {
  DEFAULT_SIZE,
  bulletStyleType,
  numberStyleType,
  paragraphDeclarations,
  runDeclarations,
  type TextStyleEnv
} from "./text-css.js";
import { renderList, type ListItem } from "./text-lists.js";
import {
  mergeParaProps,
  mergeRunProps,
  readParaProps,
  readRunProps,
  type ParaProps,
  type RunProps
} from "./text-model.js";
import {
  attr,
  childElements,
  firstChild,
  localName,
  numAttr,
  textOf,
  type XmlElement
} from "./xml.js";
import { escapeAttr, escapeHtml, slotAttribute } from "./html.js";

/**
 * A text body (`p:txBody`, a table cell's `a:txBody`) as HTML paragraphs: every
 * paragraph starts from the inheritance chain (`text-chain.ts`), takes its own
 * properties on top, and writes each run as what it changes against that.
 */

export const styleEnv = (env: RenderEnv): TextStyleEnv => ({
  k: env.k,
  tokens: env.tokens,
  themeFonts: env.theme,
  ...(env.context.fonts ? { fonts: env.context.fonts } : {})
});

interface Link {
  href: string;
}

/** The address a run's `hlinkClick` opens, when the export can keep it. */
function linkOf(rPr: XmlElement | undefined, env: RenderEnv, part: PartScope): Link | undefined {
  const click = rPr ? firstChild(rPr, "hlinkClick") : undefined;
  const id = click ? attr(click, "id") : undefined;
  if (!click || !id) return undefined;
  const rel = rels(env.pkg, part.part).find((entry) => entry.id === id);
  if (rel?.external && /^(https?:|mailto:|tel:)/i.test(rel.target)) return { href: rel.target };
  env.note("hyperlink-dropped: target is not a web, mail or phone address");
  return undefined;
}

function runHtml(
  run: XmlElement,
  para: ParaProps,
  base: RunProps,
  env: RenderEnv,
  part: PartScope
): string {
  const rPr = firstChild(run, "rPr");
  const text = childElements(run, "t").map(textOf).join("");
  if (text === "") return "";
  const link = linkOf(rPr, env, part);
  let props = mergeRunProps(para.run, readRunProps(rPr, part.colors));
  if (link) props = { ...props, color: env.hyperlink, gradient: null, underline: true };
  const declarations = runDeclarations(props, styleEnv(env), base);
  const content = escapeHtml(text);
  const span =
    declarations.length > 0 ? `<span style="${declarations.join(";")}">${content}</span>` : content;
  return link ? `<a href="${escapeAttr(link.href)}">${span}</a>` : span;
}

function runsHtml(
  p: XmlElement,
  para: ParaProps,
  base: RunProps,
  env: RenderEnv,
  part: PartScope
): string {
  return childElements(p)
    .map((child) => {
      const name = localName(child.name);
      if (name === "br") return "<br>";
      return name === "r" || name === "fld" ? runHtml(child, para, base, env, part) : "";
    })
    .join("");
}

interface Planned {
  item: ListItem | null;
  html: string;
  hasText: boolean;
}

function planParagraph(
  p: XmlElement,
  chain: readonly TextLayer[],
  env: RenderEnv,
  part: PartScope,
  first: boolean
): Planned {
  const pPr = firstChild(p, "pPr");
  const level = numAttr(pPr, "lvl") ?? 0;
  const own = readParaProps(pPr, part.colors);
  const para = mergeParaProps(levelBase(chain, level, part.colors), own);
  const style = styleEnv(env);
  const end = readRunProps(firstChild(p, "endParaRPr"), part.colors);
  const paragraphRun: RunProps = { ...para.run, size: para.run?.size ?? DEFAULT_SIZE };
  const bullet =
    para.bullet?.kind === "char" || para.bullet?.kind === "auto" ? para.bullet : undefined;
  const bulletColor: Rgba | undefined = bullet?.color;
  const textRun = bulletColor ? { ...paragraphRun, color: bulletColor } : paragraphRun;
  const runs = runsHtml(p, para, textRun, env, part);
  const hasText = runs !== "";
  const inner = hasText ? runs : "<br>";
  const emptyRun = hasText ? paragraphRun : mergeRunProps(paragraphRun, end);
  const declarations = [
    ...paragraphDeclarations(para, style, { first, bulleted: bullet !== undefined }),
    ...runDeclarations(emptyRun, style)
  ];
  const slot = hasText ? slotAttribute(env, part, "t") : "";
  if (!bullet)
    return {
      item: null,
      html: `<p style="${declarations.join(";")}"${slot}>${inner}</p>`,
      hasText
    };
  const numbered = bullet.kind === "auto";
  const numbering = numberStyleType(bullet.scheme);
  if (numbered && !numbering.exact)
    env.note(`autonumber-approximated: ${bullet.scheme} written as ${numbering.type}`);
  const marker = bulletColor ? `;color:${cssColor(bulletColor, env.tokens)}` : "";
  return {
    hasText,
    html: "",
    item: {
      level,
      tag: numbered ? "ol" : "ul",
      type: numbered ? numbering.type : bulletStyleType(bullet),
      ...(bullet.startAt ? { startAt: bullet.startAt } : {}),
      margin: (para.marginLeft ?? 0) * env.k,
      style: `${declarations.join(";")}${marker}`,
      slot,
      inner
    }
  };
}

/** The HTML of a text body's paragraphs and whether any of them holds text. */
export function renderParagraphs(
  txBody: XmlElement,
  chain: readonly TextLayer[],
  env: RenderEnv,
  part: PartScope
): { html: string; hasText: boolean } {
  let html = "";
  let hasText = false;
  let pending: ListItem[] = [];
  const flush = () => {
    html += renderList(pending);
    pending = [];
  };
  childElements(txBody, "p").forEach((p, index) => {
    const planned = planParagraph(p, chain, env, part, index === 0);
    hasText ||= planned.hasText;
    if (planned.item) pending.push(planned.item);
    else {
      flush();
      html += planned.html;
    }
  });
  flush();
  return { html, hasText };
}
