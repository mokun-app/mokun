/**
 * Deliverable-family view of a chat submit: does the request ask for a
 * whiteboard or for a page of a kind (a dashboard, planner or tracker; a
 * sourced report; a deck, website, app mockup, résumé or HTML email)? A
 * routing hint — the model may still pick another output. The whiteboard
 * family names its renderer; every page family names `get_artifact_craft`,
 * the entry that serves a family's guide before the page is written.
 *
 * Why it exists: without any hint the small local model built "an extensive
 * company dashboard" on the whiteboard in some trials. This view reads
 * meaning through the contrastive overlay (EmbeddingGemma), the same for
 * every language. Only the chat surface offers these tools, so callers ask
 * only there.
 */

import {
  matchContrastiveIntents,
  type ContrastiveEmbedFn,
  type ContrastiveMatchesResult
} from "../../embeddings/contrastive-match.js";
import { failOpenBounds, withLearnedDeadline } from "../../utils/deadline.js";
import { opClass } from "../../utils/learned-deadline.js";
import { EMBED_OVERLAY_DEADLINE_MS } from "../../embeddings/embedding-policy.js";
import { composerCommandById } from "../commands.js";

/**
 * Families that route to the craft entry instead of a spec renderer:
 * `report` is a sourced report page (the `/report` command), `page` a designed
 * deck, website, app mockup, résumé or HTML email; `dashboard`, `planner` and
 * `tracker` are hand-written pages with a doctrine of their own. For `page`
 * the view decides "a designed page of this kind", not which medium: five
 * media did not separate (a deck from a PowerPoint ask, a website from an HTML
 * email), so the model picks the medium from the brief.
 */
export const MEDIUM_FAMILIES = ["report", "page", "dashboard", "planner", "tracker"] as const;

export type MediumFamily = (typeof MEDIUM_FAMILIES)[number];

export type DeliverableFamily = "whiteboard" | MediumFamily;

/** The designed-page families scored over {@link DELIVERABLE_MEDIUM_MARGIN}. */
const DESIGNED_PAGE_FAMILIES: ReadonlySet<DeliverableFamily> = new Set(["report", "page"]);

export function isMediumFamily(family: DeliverableFamily): family is MediumFamily {
  return (MEDIUM_FAMILIES as readonly string[]).includes(family);
}

/** The entry tool of every page family. */
const MEDIUM_ENTRY_TOOL = "get_artifact_craft";

/** What a routing note says about a family: composer command shape, so one code path writes every note. */
interface FamilyRoute {
  label?: string;
  preferredTool?: string;
  instruction?: string;
}

const PAGE_ROUTE: FamilyRoute = {
  label: "designed page",
  preferredTool: MEDIUM_ENTRY_TOOL,
  instruction: `Call ${MEDIUM_ENTRY_TOOL} with the medium that fits the brief (deck, website, app_mockup, resume or html_email) before writing the page, and follow the guide it returns. Use an Office file only when the user asks for one.`
};

function familyRoute(family: DeliverableFamily): FamilyRoute | undefined {
  return family === "page" ? PAGE_ROUTE : composerCommandById(family, "chat");
}

export const DELIVERABLE_FAMILY_EXAMPLES: ReadonlyArray<{
  label: DeliverableFamily;
  text: string;
}> = [
  { label: "dashboard", text: "Build a dashboard with KPIs, a chart and a table of the figures." },
  { label: "dashboard", text: "Erstelle ein Dashboard mit Kennzahlen, Diagramm und Tabelle." },
  {
    label: "dashboard",
    text: "Crée un tableau de bord avec des indicateurs clés et un graphique."
  },
  { label: "dashboard", text: "売上のダッシュボードを作って。KPIとグラフと表で。" },
  {
    label: "planner",
    text: "Plan my two-week trip as an itinerary with days, places and bookings."
  },
  { label: "planner", text: "Erstelle einen Reiseplan für zwei Wochen mit Tagen und Orten." },
  { label: "planner", text: "Planifie mon voyage de dix jours avec un itinéraire jour par jour." },
  { label: "planner", text: "東京旅行の日程表を作って。" },
  { label: "tracker", text: "Make a habit tracker I can tick off every day." },
  {
    label: "tracker",
    text: "Bau mir einen Tracker für meine Trainingseinheiten, den ich täglich abhake."
  },
  { label: "tracker", text: "Crée un suivi de mes dépenses que je mets à jour chaque jour." },
  { label: "tracker", text: "毎日記録できる習慣トラッカーを作って。" },
  { label: "whiteboard", text: "Make a whiteboard with sticky notes for our workshop brainstorm." },
  { label: "whiteboard", text: "Erstelle ein Whiteboard mit Haftnotizen für unseren Workshop." },
  { label: "whiteboard", text: "Fais un tableau blanc avec des post-it pour l'atelier." },
  { label: "whiteboard", text: "ワークショップ用にふせんを貼ったホワイトボードを作って。" },
  {
    label: "page",
    text: "Make a ten-slide pitch deck for my bakery startup with a cover, problem, solution and ask."
  },
  {
    label: "page",
    text: "Bau ein Pitch-Deck für meine Bäckerei-Idee mit Titel, Problem, Lösung und Finanzbedarf."
  },
  {
    label: "page",
    text: "Crée un diaporama de dix diapositives pour présenter notre association de quartier."
  },
  { label: "page", text: "新しいカフェの事業計画を説明するスライド資料を10枚で作って。" },
  {
    label: "page",
    text: "Put together slides for my talk on urban beekeeping, about twelve slides with one idea each."
  },
  {
    label: "page",
    text: "Mach mir Folien für meinen Vortrag über Stadtimkerei, zwölf Stück mit je einer Kernaussage."
  },
  {
    label: "page",
    text: "Prépare les slides de ma conférence sur l'apiculture urbaine, douze diapositives."
  },
  { label: "page", text: "都市養蜂についての発表用スライドを12枚作って。" },
  {
    label: "report",
    text: "Research the state of home battery storage in Europe and write a sourced report with citations."
  },
  {
    label: "report",
    text: "Recherchiere den Markt für E-Lastenräder in Deutschland und schreib einen Bericht mit Quellen."
  },
  {
    label: "report",
    text: "Fais une étude approfondie sur le marché de la seconde main et rédige un rapport avec les sources."
  },
  { label: "report", text: "国内のEV充電インフラについて調べて、出典付きのレポートにまとめて。" },
  {
    label: "page",
    text: "Build a landing page for my pottery studio with a hero, pricing and a contact form."
  },
  {
    label: "page",
    text: "Baue eine Webseite für meine Physiotherapie-Praxis mit Leistungen, Team und Kontakt."
  },
  {
    label: "page",
    text: "Crée un site vitrine pour mon atelier de reliure avec une page d'accueil et une galerie."
  },
  {
    label: "page",
    text: "ヨガ教室のランディングページを作って。料金表と申し込みフォーム付きで。"
  },
  {
    label: "page",
    text: "Design a mobile app mockup for a plant-watering reminder with onboarding, home and settings screens."
  },
  {
    label: "page",
    text: "Entwirf einen klickbaren App-Prototyp für eine Lauf-App mit Startseite, Training und Profil."
  },
  {
    label: "page",
    text: "Conçois une maquette d'application mobile pour réserver des courts de padel."
  },
  {
    label: "page",
    text: "家計簿アプリのモックアップを作って。ホーム画面と入力画面とグラフ画面で。"
  },
  {
    label: "page",
    text: "Create a one-page résumé for a junior data analyst with a skills section and two projects."
  },
  {
    label: "page",
    text: "Erstelle einen Lebenslauf für eine Mediengestalterin mit Berufserfahrung und Kenntnissen."
  },
  {
    label: "page",
    text: "Fais mon CV d'une page de développeur avec expériences, compétences et formation."
  },
  { label: "page", text: "事務職への転職用に、職務経歴書を1ページで作って。" },
  {
    label: "page",
    text: "Design an HTML newsletter email for our bookshop's autumn sale with a hero image and three product cards."
  },
  {
    label: "page",
    text: "Gestalte einen HTML-Newsletter für unser Café mit Header, Angeboten und Abmelde-Link."
  },
  {
    label: "page",
    text: "Crée une newsletter HTML pour notre salle de sport avec bannière et trois offres."
  },
  { label: "page", text: "新商品のお知らせ用に、HTMLメールのニュースレターをデザインして。" }
];

/**
 * Other outputs and plain asks — never one of the families. The page media
 * need their own near neighbours (a question about slides, a proofread of a
 * résumé, a translated newsletter): topic alone does not tell a request for
 * the page from a question about it.
 */
export const DELIVERABLE_FAMILY_ANTI: readonly string[] = [
  "Write a short Word report on our costs.",
  "Schreib ein Word-Dokument zur Einarbeitung neuer Kollegen mit mehreren Abschnitten.",
  "Rédige un document Word avec une introduction et trois sections.",
  "Ändere in der Datei das Datum und lass den Rest unverändert.",
  "Erstelle eine Excel-Tabelle mit den Monatswerten.",
  "Erstelle eine PowerPoint-Präsentation mit fünf Folien.",
  "Make an Excel sheet with these numbers.",
  "Résume ce PDF en cinq points.",
  "Open the Jira dashboard and tell me which tickets are open.",
  "Wie hoch waren die Lizenzkosten 2025?",
  "What is the difference between a KPI and a metric?",
  "このメールに丁寧に返信して。",
  "Fix the failing test in the cart service.",
  "Écris un e-mail à mon propriétaire au sujet du chauffage.",
  "How many words should go on one slide?",
  "Was macht eine Landingpage erfolgreich?",
  "Que doit contenir un bon CV pour un premier emploi ?",
  "Why does my flexbox layout overflow on small screens?",
  "Wie teste ich, ob ein Newsletter in allen Mailprogrammen richtig angezeigt wird?",
  "Proofread my cover letter and tell me what sounds awkward.",
  "Translate the following newsletter text into French.",
  "Kannst du meinen Lebenslauf auf Rechtschreibfehler prüfen?",
  "Make a PowerPoint with eight slides about road safety.",
  "Schreib mir einen Bericht als Word-Datei über die Quartalszahlen.",
  "What is the capital of France?",
  "What time is it in New York when it is noon in London?",
  "Give me ten ideas for a birthday party.",
  "Quelle est la différence entre une application native et une application web ?",
  "このコードのバグを直して。",
  "What happened in the news today?",
  "Wie funktioniert eine Wärmepumpe?",
  "Explain how photosynthesis works in simple terms.",
  "Suggest a color scheme and fonts for a modern law firm brand.",
  "What does the term wireframe mean in web design?",
  "Give me a short summary of this blog post about solar panels.",
  "Welche Schriftarten passen zu einem Handwerksbetrieb?",
  "Was bedeutet der Begriff Prototyp in der Softwareentwicklung?",
  "Résume en trois points cet article sur les voitures électriques.",
  "Schreib meinem Chef kurz, dass ich heute krank bin.",
  "ロゴに合う色の選び方を教えて。",
  "How do I remove mould from the bathroom ceiling?",
  "Wie bekomme ich Rotweinflecken aus dem Teppich?",
  "Comment détacher un pull en laine ?",
  "Wie streiche ich eine Wand ohne Streifen?",
  "Wie bereite ich mich am besten auf ein Vorstellungsgespräch vor?",
  "Wie kann ich meinen Alltag besser strukturieren?",
  "How can I keep track of my spending without an app?",
  "部屋をきれいに保つコツを教えて。"
];

/**
 * Calibrated 2026-10-07 against the bundled EmbeddingGemma 2 on the live-eval
 * dev prompts: the best family prototype minus the best anti-example was
 * -0.240…-0.042 for 23 non-artifact chat requests (Word, Excel, PowerPoint,
 * edits, folder questions) and +0.007…+0.155 for 33 of 35 dashboard /
 * whiteboard requests (outliers: a tariff comparison at -0.073, a "move into
 * frame" edit at -0.011). Zero sits in the gap: 12/13 dashboards, 21/22
 * whiteboards, 0/23 false routes. Held-out (read once): 3/3 dashboards, 3/3
 * whiteboards, 0/10 false routes.
 * Practical how-to questions rode household words into a family (a shower
 * wall → whiteboard at +0.023, "plan a move" → planner +0.022). With eight
 * how-to anti-examples: eight how-to rows in `packs-intent.ts`
 * -0.253…-0.069, 92 plain asks at most +0.005, routed positives unchanged
 * (96/125, whiteboard +0.049…+0.162, planner lowest +0.022), 0 false routes.
 * @provenance calibrated
 */
export const DELIVERABLE_FAMILY_MARGIN = 0;

/**
 * Anti margin a designed-page family (`report`, `page`) needs on top of the
 * other families' zero. EmbeddingGemma 2 (q4), `calibration/packs-deliverable-media.ts`
 * (invented requests in eleven languages): the best medium prototype minus the
 * best anti-example was a median +0.078 for 107 requests for a deck, report,
 * website, app mockup, résumé or HTML email, and at most +0.026 for 92 plain
 * asks, Office and edit asks, code and questions about those media. At +0.04
 * 80/107 are routed (website 15/18, app mockup 17/18, HTML email 16/17,
 * report 14/18, deck 10/18, résumé 8/18), 0/92 false routes, 0 wrong family;
 * a required lead over the runner-up family never bound (80/107 with and
 * without 0.02), so none is asked. Held-out (read once, after the constants
 * were fixed): 10/13 routed, 0 wrong family, 0/16 false routes (peak +0.003).
 * Earlier held-out batches picked the family set and are tune data. A first
 * pass at +0.03 routed 3 of 16 plain asks (design advice, a term's meaning,
 * an article summary: +0.043…+0.062) until anti-examples for those asks.
 *
 * Why only two families: as five page media a deck did not separate from a
 * PowerPoint ask (median +0.064, lowest -0.059: those rows stay silent),
 * a website was taken for an HTML email on 2/3 held-out requests (+0.078,
 * +0.143), and a résumé sat at +0.009 beside questions about CVs. A designed
 * document (`document`, 8 tune requests) took 3/8 as itself at first and 6/8
 * after a second prototype set; held-out 2/3 with one at -0.000, and an
 * explicit Word request routed to it at +0.042 — it is left out.
 * @provenance calibrated
 */
export const DELIVERABLE_MEDIUM_MARGIN = 0.04;

const DELIVERABLE_FAMILIES: readonly DeliverableFamily[] = [
  ...new Set(DELIVERABLE_FAMILY_EXAMPLES.map((example) => example.label))
];

/**
 * The family of a scored request, or undefined. A family wins at
 * {@link DELIVERABLE_FAMILY_MARGIN}; a designed-page family also needs the
 * stricter {@link DELIVERABLE_MEDIUM_MARGIN} over the best anti-example.
 */
export function deliverableFamilyFromMatch(
  scored: ContrastiveMatchesResult<DeliverableFamily>
): DeliverableFamily | undefined {
  const winner = scored.matches[0];
  if (!winner) return undefined;
  if (!DESIGNED_PAGE_FAMILIES.has(winner.label)) return winner.label;
  return winner.score - scored.antiScore >= DELIVERABLE_MEDIUM_MARGIN ? winner.label : undefined;
}

/**
 * The family a chat submit asks for, or undefined (fails open without an
 * embedder). Only a family whose tool is on this request counts: the routing
 * note and the deliverable Done gate name that tool, so a surface without it
 * (the companion) has no family to route to. The match still runs over every
 * family — the margins were calibrated on the full set — and an unoffered
 * winner is dropped, never replaced.
 */
export async function resolveDeliverableFamily(
  userMessage: string,
  embedTexts?: ContrastiveEmbedFn,
  offeredToolNames?: ReadonlySet<string>
): Promise<DeliverableFamily | undefined> {
  const query = userMessage.trim();
  if (!query || !embedTexts) return undefined;
  const offered = (family: DeliverableFamily): boolean => {
    const tool = deliverableFamilyTool(family);
    return offeredToolNames === undefined || (tool !== undefined && offeredToolNames.has(tool));
  };
  if (!DELIVERABLE_FAMILIES.some(offered)) return undefined;
  const scored = await withLearnedDeadline(
    opClass("embed", "deliverable-view"),
    failOpenBounds(EMBED_OVERLAY_DEADLINE_MS),
    () =>
      matchContrastiveIntents(
        {
          query,
          labeled: DELIVERABLE_FAMILY_EXAMPLES,
          antiExamples: DELIVERABLE_FAMILY_ANTI,
          embed: embedTexts,
          minQueryChars: 8,
          marginOverAnti: DELIVERABLE_FAMILY_MARGIN
        },
        1
      ),
    null
  );
  const family = scored ? deliverableFamilyFromMatch(scored) : undefined;
  return family && offered(family) ? family : undefined;
}

/** History block key: the routing note is written append-only, once per submit. */
export const DELIVERABLE_ROUTING_BLOCK_ID = "deliverable-routing";

/** The tool a family routes to: the whiteboard renderer, or the craft entry. */
export function deliverableFamilyTool(family: DeliverableFamily): string | undefined {
  return familyRoute(family)?.preferredTool;
}

/**
 * The family the final-turn "deliverable but no tool" gate holds a text-only
 * answer to. Renderer families only (the whiteboard): a medium family is made
 * by `create_artifact`, an Office file or a research run as well as by the
 * craft entry, and a text answer to a brief is often the legitimate first move
 * (a question, an outline), so its hint steers and never blocks.
 */
export function deliverableGateFamily(
  family: DeliverableFamily | undefined
): DeliverableFamily | undefined {
  return family && !isMediumFamily(family) ? family : undefined;
}

/**
 * The routing note for a family, from the composer command catalog (one text
 * owner — the same preferred tool and instruction a typed `/dashboard` or
 * `/report` gets). A hint the user's actual task overrides, never a command.
 */
export function formatDeliverableRoutingNote(family: DeliverableFamily): string | undefined {
  const route = familyRoute(family);
  if (!route?.preferredTool) return undefined;
  return [
    "[MOKUN ARTIFACT ROUTING]",
    `The request reads as a ${route.label ?? family} request. Preferred tool: ${route.preferredTool}.`,
    route.instruction ? `Instruction: ${route.instruction}` : undefined,
    "This is a routing hint inferred from the request, not the user's command: let the user's actual task override it.",
    "[/MOKUN ARTIFACT ROUTING]"
  ]
    .filter((line): line is string => Boolean(line))
    .join("\n");
}
