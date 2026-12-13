/**
 * Web-passage pack for `web-passage-rows.ts`.
 *
 * The gate asks: does the passage that answers a reading goal survive
 * `selectGoalPassages` (`tools/web-passage-select.ts`) at a given budget? A page is
 * invented from a language's sentence frames (`packs-web-passages-lexicon.ts`):
 * background sentences that name no goal term, sentences about the entity or about
 * the attribute alone, pointers that name both and state no value, and facts of
 * other entity/attribute pairs. One sentence states the answer — near the head,
 * in the middle or at the end of the page — and the goal asks for it as keywords,
 * as a question, or with only half of the entity name. Four page shapes: a report
 * with headings, an FAQ, a long markdown table and unbroken text from a PDF. The
 * names are fictional; ids starting with `h-` belong to the held-out split, whose
 * entities and goal terms tune never saw. Separately, `PASSAGE_LEAD_CASES` put the answer in the
 * page's first paragraph (report and FAQ pages), past the slice reserved for the page head,
 * and every table page records its header, which a mid-table answer row needs next to it.
 */

import {
  isSearchableWord,
  latinEquivalentLength,
  segmentWords
} from "../../utils/text-segmentation.js";
import { LEXICONS, type PassageLang, type PassageLexicon } from "./packs-web-passages-lexicon.js";
import { makeRng, type Rng } from "./seeded-rng.js";

export type PassageShape = "report" | "faq" | "table" | "pdf";
export type AnswerPosition = "lead" | "head" | "middle" | "end";
export type GoalStyle = "keywords" | "question" | "half-name";

export interface PassageCase {
  id: string;
  ho: boolean;
  lang: PassageLang;
  shape: PassageShape;
  position: AnswerPosition;
  style: GoalStyle;
  /** Index into the paragraph sizes: 0 short, 1 ordinary, 2 long. */
  size: number;
  content: string;
  goal: string;
  /** The text that must reach the model for the goal to be answerable. */
  answer: string;
  /** The whole paragraph around the answer (report and FAQ pages), which a reader needs to trust it. */
  context?: string;
  /** Table pages: the header and separator lines that name the answer row's columns. */
  header?: string;
}

const LANGS = Object.keys(LEXICONS) as PassageLang[];
const SHAPES: PassageShape[] = ["report", "faq", "table", "pdf"];
const POSITIONS: AnswerPosition[] = ["head", "middle", "end"];
const LEAD_SHAPES: PassageShape[] = ["report", "faq"];
const STYLES: GoalStyle[] = ["keywords", "question", "half-name"];
const TABLE_COLUMNS = 4;
const TABLE_ROWS = 150; // @provenance design long enough that the head / middle / end answer rows sit far apart

function fill(template: string, slots: Record<string, string>): string {
  return template.replace(/\{([a-z]+)\}/g, (_, key: string) => slots[key] ?? "");
}

/** Sentences per paragraph: short web paragraphs, ordinary ones, long report paragraphs. */
const PARAGRAPH_SENTENCES = [
  [1, 2],
  [3, 5],
  [8, 11]
] as const;

interface Scene {
  lex: PassageLexicon;
  rng: Rng;
  sentences: readonly [number, number];
  entities: string[];
  attributes: string[];
  entity: string;
  attribute: string;
}

const value = (rng: Rng): string => `${rng.int(11, 98)}.${rng.int(1, 9)}${rng.int(1, 9)}`;

function sentence({ lex, rng, entities, attributes, entity, attribute }: Scene): string {
  const noun = rng.pick(lex.nouns);
  const roll = rng.next();
  if (roll < 0.7) return fill(rng.pick(lex.neutral), { noun });
  if (roll < 0.82) return fill(rng.pick(lex.aboutEntity), { noun, entity: rng.pick(entities) });
  if (roll < 0.94) {
    return fill(rng.pick(lex.aboutAttribute), { noun, attribute: rng.pick(attributes) });
  }
  if (roll < 0.98) {
    // A fact of another pair that shares the entity or the attribute with the answer.
    const sameEntity = rng.next() < 0.5;
    const other = sameEntity
      ? rng.pick(attributes.filter((a) => a !== attribute))
      : rng.pick(entities.filter((e) => e !== entity));
    return fill(lex.fact, {
      entity: sameEntity ? entity : other,
      attribute: sameEntity ? other : attribute,
      value: value(rng)
    });
  }
  return fill(lex.mention, { entity, attribute });
}

function paragraph(scene: Scene): string {
  const count = scene.rng.int(...scene.sentences);
  const joiner = scene.lex.spaced ? " " : "";
  return Array.from({ length: count }, () => sentence(scene)).join(joiner);
}

/** Paragraphs until the page holds `target` Latin-character equivalents. */
function paragraphs(scene: Scene, target: number): string[] {
  const out: string[] = [];
  let size = 0;
  while (size < target) {
    const next = paragraph(scene);
    out.push(next);
    size += latinEquivalentLength(next) + 2;
  }
  return out;
}

function insertAt(items: string[], position: AnswerPosition, rng: Rng): number {
  if (position === "lead") return 0;
  if (position === "head") return 1;
  if (position === "middle") return Math.floor(items.length / 2) + rng.int(-2, 2);
  return items.length - 2;
}

/** The fact sentence appended to the paragraph at `index`, mid-paragraph so it never opens or closes a block. */
function withFact(
  scene: Scene,
  items: string[],
  position: AnswerPosition,
  fact: string
): { items: string[]; index: number } {
  const index = insertAt(items, position, scene.rng);
  const joiner = scene.lex.spaced ? " " : "";
  return {
    index,
    items: items.map((text, at) => (at === index ? `${text}${joiner}${fact}` : text))
  };
}

function buildScene(lang: PassageLang, ho: boolean, seed: number, size: number): Scene {
  const lex = LEXICONS[lang];
  const rng = makeRng(seed);
  const entities = rng.shuffle(lex.entities.slice(ho ? 12 : 0, ho ? 24 : 12)).slice(0, 8);
  const attributes = rng.shuffle(lex.attributes.slice(ho ? 8 : 0, ho ? 16 : 8)).slice(0, 5);
  return {
    lex,
    rng,
    sentences: PARAGRAPH_SENTENCES[size]!,
    entities,
    attributes,
    entity: entities[0]!,
    attribute: attributes[0]!
  };
}

function goalFor(scene: Scene, style: GoalStyle, entityLabel: string): string {
  const { lex, attribute } = scene;
  if (style === "question") return fill(lex.goalQuestion, { attribute, entity: entityLabel });
  // Half a name: its first word, and the row number of a table row.
  const words = segmentWords(entityLabel).filter(isSearchableWord);
  const numeric = /^\d+$/.test(words.at(-1) ?? "") ? words.slice(-1) : [];
  const named =
    style === "half-name" && words.length > 0 ? [words[0]!, ...numeric].join(" ") : entityLabel;
  return fill(lex.goalKeywords, { attribute, entity: named });
}

function tablePage(
  scene: Scene,
  position: AnswerPosition
): { content: string; entity: string; answer: string; header: string } {
  const { lex, rng, attributes, entities } = scene;
  const columns = attributes.slice(0, TABLE_COLUMNS);
  const target = position === "head" ? 3 : position === "middle" ? TABLE_ROWS / 2 : TABLE_ROWS - 3;
  const label = (index: number): string => `${entities[index % entities.length]!} ${index + 1}`;
  const rows = Array.from({ length: TABLE_ROWS }, (_, index) => {
    const cells = columns.map(() => value(rng));
    return `| ${label(index)} | ${cells.join(" | ")} |`;
  });
  const header = `| ${lex.heading.replace("{noun}", lex.nouns[0]!)} | ${columns.join(" | ")} |`;
  const separator = `|${" --- |".repeat(columns.length + 1)}`;
  const intro = paragraphs(scene, 1_600);
  const outro = paragraphs(scene, 9_000);
  const content = [...intro, [header, separator, ...rows].join("\n"), ...outro].join("\n\n");
  // The table holds the answer as a row; the goal names the row and the column.
  scene.entity = label(target);
  scene.attribute = columns[0]!;
  return {
    content,
    entity: scene.entity,
    answer: rows[target]!,
    header: `${header}\n${separator}`
  };
}

function plainPage(scene: Scene, shape: PassageShape, position: AnswerPosition, target: number) {
  const { lex, rng, entity, attribute } = scene;
  const fact = fill(lex.fact, { entity, attribute, value: value(rng) });
  const { items, index: factIndex } = withFact(scene, paragraphs(scene, target), position, fact);
  const heading = (index: number): string =>
    fill(lex.heading, { noun: lex.nouns[index % lex.nouns.length]! });
  let content: string;
  if (shape === "pdf") content = items.join(lex.spaced ? " " : "");
  else if (shape === "faq") {
    content = items
      .map((text) => `### ${fill(lex.question, { noun: rng.pick(lex.nouns) })}\n\n${text}`)
      .join("\n\n");
  } else {
    content = items
      .map((text, index) => (index % 3 === 0 ? `## ${heading(index)}\n\n${text}` : text))
      .join("\n\n");
  }
  return { content, answer: fact, ...(shape === "pdf" ? {} : { context: items[factIndex]! }) };
}

function buildCase(lang: PassageLang, ho: boolean, index: number): PassageCase {
  const shape = SHAPES[index % SHAPES.length]!;
  const position = POSITIONS[Math.floor(index / SHAPES.length) % POSITIONS.length]!;
  const style = STYLES[(index + (ho ? 1 : 0)) % STYLES.length]!;
  const size =
    (index + Math.floor(index / (SHAPES.length * POSITIONS.length))) % PARAGRAPH_SENTENCES.length;
  const scene = buildScene(lang, ho, (ho ? 40_000 : 20_000) + index * 17, size);
  const target = scene.rng.int(22_000, 40_000);
  let page: { content: string; answer: string; context?: string; header?: string };
  let entityLabel = scene.entity;
  if (shape === "table") {
    const table = tablePage(scene, position);
    page = table;
    entityLabel = table.entity;
  } else page = plainPage(scene, shape, position, target);
  return {
    id: `${ho ? "h-" : ""}${lang}-${shape}-${position}-${index}`,
    ho,
    lang,
    shape,
    position,
    style,
    size,
    content: page.content,
    goal: goalFor(scene, style, entityLabel),
    answer: page.answer,
    ...(page.context ? { context: page.context } : {}),
    ...(page.header ? { header: page.header } : {})
  };
}

/** Pages whose answer sits in the first paragraph: 2 shapes x 3 paragraph sizes per language. */
function buildLeadCase(lang: PassageLang, ho: boolean, index: number): PassageCase {
  const shape = LEAD_SHAPES[index % LEAD_SHAPES.length]!;
  const size = Math.floor(index / LEAD_SHAPES.length) % PARAGRAPH_SENTENCES.length;
  const style = STYLES[(index + (ho ? 1 : 0)) % STYLES.length]!;
  const scene = buildScene(lang, ho, (ho ? 60_000 : 50_000) + index * 17, size);
  const page = plainPage(scene, shape, "lead", scene.rng.int(22_000, 40_000));
  return {
    id: `${ho ? "h-" : ""}${lang}-${shape}-lead-${index}`,
    ho,
    lang,
    shape,
    position: "lead",
    style,
    size,
    content: page.content,
    goal: goalFor(scene, style, scene.entity),
    answer: page.answer,
    ...(page.context ? { context: page.context } : {})
  };
}

function casesFor(ho: boolean): PassageCase[] {
  const perLanguage = SHAPES.length * POSITIONS.length;
  return LANGS.flatMap((lang, langIndex) =>
    Array.from({ length: perLanguage }, (_, offset) =>
      buildCase(lang, ho, langIndex * perLanguage + offset)
    )
  );
}

export const PASSAGE_CASES: PassageCase[] = [...casesFor(false), ...casesFor(true)];

const LEAD_PER_LANGUAGE = LEAD_SHAPES.length * PARAGRAPH_SENTENCES.length;
export const PASSAGE_LEAD_CASES: PassageCase[] = [false, true].flatMap((ho) =>
  LANGS.flatMap((lang) =>
    Array.from({ length: LEAD_PER_LANGUAGE }, (_, index) => buildLeadCase(lang, ho, index))
  )
);

/** Budgets the pack measures, in Latin-character equivalents. */
export const PASSAGE_BUDGETS = [800, 1_500, 6_000, 14_000] as const;
