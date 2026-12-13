/**
 * Website screenshot fixtures (`?parity=1&fixture=site&scene=…&lang=en|de`): one invented
 * person who uses Mokun for school, home and a small online shop, so the marketing pages
 * show the app as a workspace for everyday work, not only code. Every name, firm, amount
 * and path is made up; `lang` picks the English or German page's copy of the same story.
 */

import { withGroups } from "./turn-groups.js";
import { emptySessionSnapshot, toolStep, type FixtureSnapshot } from "./agent-state.js";

export type SiteScene = "quotes" | "receipts" | "code";
export type SiteLang = "en" | "de";

export const SITE_CHAT_WORKSPACE = "/Users/dev/Library/Application Support/mokun/Chat Workspace";
export const SITE_CODE_WORKSPACE = "/Users/dev/Developer/linen-shop";

export const SITE_CODE_TREE = [
  ".mokun/",
  "public/",
  "public/favicon.svg",
  "src/",
  "src/cart/",
  "src/cart/checkout.ts",
  "src/cart/price.ts",
  "src/cart/price.test.ts",
  "src/pages/",
  "src/pages/checkout.astro",
  "src/pages/index.astro",
  "AGENTS.md",
  "package.json",
  "README.md"
];

const MODEL = "Qwen3.6-35B-A3B-Q8_0.gguf";

type CatalogRow = readonly [string, string, readonly [number, number, number] | null, number];

interface SiteCopy {
  chats: readonly CatalogRow[];
  code: readonly CatalogRow[];
  projects: readonly (readonly [string, string, string, string])[];
  quotesAsk: string;
  quotesAnswer: string;
  quotesFiles: readonly [string, string];
  receiptsAsk: string;
  receiptsAnswer: string;
  receiptsFile: string;
  codeAsk: string;
  codeAnswer: string;
  steps: {
    read: string;
    listed: string;
    created: string;
    searched: string;
    edited: string;
    opened: string;
    ranTests: string;
    readMany: string;
  };
  summaries: { quotes: string; receipts: string; code: string };
}

const EN: SiteCopy = {
  chats: [
    ["s-quotes", "Which of the three laptop quotes?", null, 2],
    ["s-receipts", "Sort the receipts folder for the tax return", [11, 21, 10], 4],
    ["s-parents", "Parents' evening email", [11, 19, 5], 2],
    ["s-kitchen", "Kitchen renovation — what fits the budget?", [10, 20, 40], 6],
    ["s-slides", "Slides for Thursday's team meeting", [9, 16, 30], 5]
  ],
  code: [
    ["s-safari", "Checkout button does nothing on older iPhones", null, 2],
    ["s-aprons", "Add the linen aprons to the shop", [11, 18, 20], 8],
    ["s-shipping", "Free shipping from €60", [8, 10, 5], 5]
  ],
  projects: [
    ["school", "School", "graduation-cap", "sage"],
    ["home", "Home", "house", "terracotta"],
    ["shop", "Shop", "shopping-cart", "amber"]
  ],
  quotesAsk:
    "The three quotes for the new classroom laptops are in Quotes/. Which one should we take? Then write the order to the winner.",
  quotesAnswer: [
    "I read the three quotes in **Quotes/**. All three offer the same 15 laptops; they differ in what comes with them.",
    "",
    "| | **Brandt IT** | **NordOffice** | **Kessler Systems** |",
    "| --- | --- | --- | --- |",
    "| Price for 15 | €7,185 | €6,690 | €7,440 |",
    "| Setup | Included | €25 per laptop | Included |",
    "| Warranty | 3 years, on site | 2 years, send in | 3 years, on site |",
    "| Delivery | 2 weeks | 5 days | 3 weeks |",
    "| **With setup** | **€7,185** | **€7,065** | **€7,440** |",
    "",
    "**My pick: Brandt IT.** NordOffice is €120 cheaper once setup is added, but its warranty is a year",
    "shorter and broken laptops have to be posted back. With 15 laptops in one classroom, a technician who",
    "comes to the school is worth more than €120.",
    "",
    "I wrote the order confirmation to Brandt IT and a short note for the school office that explains the choice.",
    "Both are in the project, ready to check before you send them."
  ].join("\n"),
  quotesFiles: ["Laptop order.docx", "Note for the school office.docx"],
  receiptsAsk:
    "Here's my receipts folder from this year. Sort it for the tax return and tell me what's missing.",
  receiptsAnswer: [
    "47 of the 52 files are receipts I could read. I sorted them into the categories the tax form asks for:",
    "",
    "| Category | Receipts | Total |",
    "| --- | ---: | ---: |",
    "| Work equipment (laptop bag, headset, desk lamp) | 6 | €318.40 |",
    "| Books and teaching material | 19 | €412.75 |",
    "| Commute (monthly tickets) | 12 | €588.00 |",
    "| Training (two weekend courses) | 2 | €240.00 |",
    "| Household services (chimney sweep, gardener) | 8 | €693.20 |",
    "",
    "Five files need you: three photos are too blurry to read the amount, and two are restaurant bills that",
    "probably don't belong here. They're listed on their own sheet in **Receipts 2026.xlsx**, next to the totals."
  ].join("\n"),
  receiptsFile: "Receipts 2026.xlsx",
  codeAsk:
    "Two customers say the checkout button does nothing on their iPhone. It works for me. Find out why and fix it.",
  codeAnswer: [
    "The button itself is fine — on older iPhones the whole checkout script never runs. `formatPrice` in",
    "`src/cart/price.ts` uses a regex lookbehind, and Safari before 16.4 can't parse one, so the file stops",
    "with a `SyntaxError` before any click handler is attached.",
    "",
    "**What changed**",
    "",
    "- `src/cart/price.ts` — formats with `Intl.NumberFormat` instead of the regex.",
    "- `src/cart/price.test.ts` — new cases for €1,000.00 and €12,345.60.",
    "- `package.json` — `browserslist` now includes `safari >= 15`, so the build warns next time.",
    "",
    "```ts",
    'const euro = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" });',
    "",
    "export function formatPrice(cents: number): string {",
    "  return euro.format(cents / 100);",
    "}",
    "```",
    "",
    "**Checked**",
    "",
    "1. `npm test -- price` — 9 passed",
    "2. Opened the checkout in the built-in browser and clicked through to the payment step"
  ].join("\n"),
  steps: {
    read: "Read",
    listed: "Listed",
    created: "Created",
    searched: "Searched",
    edited: "Edited",
    opened: "Opened",
    ranTests: "Ran the price tests",
    readMany: "52 files (PDFs and photos)"
  },
  summaries: {
    quotes: "Read 3 files, created 2 documents",
    receipts: "Read 52 files, created a spreadsheet",
    code: "Explored 3 files, edited 3 files, ran 2 commands"
  }
};

const DE: SiteCopy = {
  chats: [
    ["s-quotes", "Welches der drei Laptop-Angebote?", null, 2],
    ["s-receipts", "Belege für die Steuererklärung sortieren", [11, 21, 10], 4],
    ["s-parents", "Mail an die Eltern", [11, 19, 5], 2],
    ["s-kitchen", "Küchenumbau — was passt ins Budget?", [10, 20, 40], 6],
    ["s-slides", "Folien für die Teamsitzung am Donnerstag", [9, 16, 30], 5]
  ],
  code: [
    ["s-safari", "Bestellknopf geht auf älteren iPhones nicht", null, 2],
    ["s-aprons", "Leinenschürzen in den Shop", [11, 18, 20], 8],
    ["s-shipping", "Versandkostenfrei ab 60 €", [8, 10, 5], 5]
  ],
  projects: [
    ["school", "Schule", "graduation-cap", "sage"],
    ["home", "Zuhause", "house", "terracotta"],
    ["shop", "Shop", "shopping-cart", "amber"]
  ],
  quotesAsk:
    "Die drei Angebote für die neuen Klassen-Laptops liegen in Angebote/. Welches nehmen wir? Schreib dann die Bestellung an den Gewinner.",
  quotesAnswer: [
    "Ich habe die drei Angebote in **Angebote/** gelesen. Alle drei bieten dieselben 15 Laptops an; sie unterscheiden sich darin, was dazugehört.",
    "",
    "| | **Brandt IT** | **NordOffice** | **Kessler Systems** |",
    "| --- | --- | --- | --- |",
    "| Preis für 15 | 7.185 € | 6.690 € | 7.440 € |",
    "| Einrichtung | Inklusive | 25 € pro Laptop | Inklusive |",
    "| Garantie | 3 Jahre, vor Ort | 2 Jahre, Einsendung | 3 Jahre, vor Ort |",
    "| Lieferung | 2 Wochen | 5 Tage | 3 Wochen |",
    "| **Mit Einrichtung** | **7.185 €** | **7.065 €** | **7.440 €** |",
    "",
    "**Meine Wahl: Brandt IT.** NordOffice ist mit Einrichtung 120 € günstiger, aber die Garantie ist ein",
    "Jahr kürzer, und defekte Geräte müssen eingeschickt werden. Bei 15 Laptops in einem Klassenzimmer ist",
    "ein Techniker, der in die Schule kommt, mehr wert als 120 €.",
    "",
    "Die Bestellung an Brandt IT und eine kurze Notiz fürs Sekretariat, die die Wahl begründet, liegen im",
    "Projekt — zum Prüfen, bevor du sie abschickst."
  ].join("\n"),
  quotesFiles: ["Laptop-Bestellung.docx", "Notiz fürs Sekretariat.docx"],
  receiptsAsk:
    "Hier ist mein Belege-Ordner von diesem Jahr. Sortier ihn für die Steuererklärung und sag mir, was fehlt.",
  receiptsAnswer: [
    "47 der 52 Dateien sind Belege, die ich lesen konnte. Ich habe sie nach den Kategorien der Steuererklärung sortiert:",
    "",
    "| Kategorie | Belege | Summe |",
    "| --- | ---: | ---: |",
    "| Arbeitsmittel (Laptoptasche, Headset, Schreibtischlampe) | 6 | 318,40 € |",
    "| Fachbücher und Unterrichtsmaterial | 19 | 412,75 € |",
    "| Fahrtkosten (Monatskarten) | 12 | 588,00 € |",
    "| Fortbildung (zwei Wochenendkurse) | 2 | 240,00 € |",
    "| Haushaltsnahe Dienste (Schornsteinfeger, Gärtner) | 8 | 693,20 € |",
    "",
    "Fünf Dateien brauchen dich: Auf drei Fotos ist der Betrag zu unscharf, und zwei sind Restaurantrechnungen,",
    "die wohl nicht hierher gehören. Sie stehen auf einem eigenen Blatt in **Belege 2026.xlsx**, neben den Summen."
  ].join("\n"),
  receiptsFile: "Belege 2026.xlsx",
  codeAsk:
    "Zwei Kundinnen schreiben, dass der Bestellknopf auf ihrem iPhone nichts tut. Bei mir geht er. Finde heraus, warum, und behebe es.",
  codeAnswer: [
    "Der Knopf selbst ist in Ordnung — auf älteren iPhones läuft das ganze Checkout-Skript gar nicht erst.",
    "`formatPrice` in `src/cart/price.ts` nutzt einen Regex-Lookbehind, und Safari vor 16.4 kann den nicht",
    "lesen. Die Datei bricht mit einem `SyntaxError` ab, bevor ein Klick-Handler gesetzt ist.",
    "",
    "**Was sich geändert hat**",
    "",
    "- `src/cart/price.ts` — formatiert mit `Intl.NumberFormat` statt mit dem Regex.",
    "- `src/cart/price.test.ts` — neue Fälle für 1.000,00 € und 12.345,60 €.",
    "- `package.json` — `browserslist` enthält jetzt `safari >= 15`, der Build warnt beim nächsten Mal.",
    "",
    "```ts",
    'const euro = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" });',
    "",
    "export function formatPrice(cents: number): string {",
    "  return euro.format(cents / 100);",
    "}",
    "```",
    "",
    "**Geprüft**",
    "",
    "1. `npm test -- price` — 9 bestanden",
    "2. Den Checkout im eingebauten Browser geöffnet und bis zur Zahlung durchgeklickt"
  ].join("\n"),
  steps: {
    read: "Gelesen",
    listed: "Aufgelistet",
    created: "Erstellt",
    searched: "Gesucht",
    edited: "Bearbeitet",
    opened: "Geöffnet",
    ranTests: "Preis-Tests ausgeführt",
    readMany: "52 Dateien (PDFs und Fotos)"
  },
  summaries: {
    quotes: "3 Dateien gelesen, 2 Dokumente erstellt",
    receipts: "52 Dateien gelesen, eine Tabelle erstellt",
    code: "3 Dateien angesehen, 3 bearbeitet, 2 Befehle ausgeführt"
  }
};

const COPY: Record<SiteLang, SiteCopy> = { en: EN, de: DE };

/** `[id, title, [day, hour, minute] | null, messages]`, newest first; the null row is "now". */
function catalogRows(rows: readonly CatalogRow[]): unknown[] {
  return rows.map(([id, title, at, messageCount]) => ({
    id,
    title,
    updatedAt: at ? new Date(2026, 4, at[0], at[1], at[2]).getTime() : Date.now(),
    messageCount
  }));
}

const projectRoot = (id: string) =>
  `/Users/dev/Library/Application Support/mokun/Chat Projects/Projects/${id}`;

export function siteChatCatalog(lang: SiteLang): unknown[] {
  return catalogRows(COPY[lang].chats);
}

export function siteCodeCatalog(lang: SiteLang): unknown[] {
  return catalogRows(COPY[lang].code);
}

export function siteChatProjects(lang: SiteLang): unknown[] {
  return COPY[lang].projects.map(([id, name, icon, color]) => ({
    id,
    name,
    workspaceRoot: projectRoot(id),
    icon,
    color,
    summary: "",
    documentCount: 0,
    readOnlyPathCount: 0
  }));
}

const day = (date: number, hour: number, minute: number): number =>
  new Date(2026, 4, date, hour, minute).getTime();

function chatBase(sessionId: string): FixtureSnapshot {
  return {
    ...emptySessionSnapshot(sessionId),
    workspaceRoot: SITE_CHAT_WORKSPACE,
    workspaceSummary: "",
    activeModel: MODEL,
    availableModels: [MODEL]
  };
}

/** A tool row that wrote a file the Overview lists as created. */
function wrote(id: string, order: number, path: string, at: number): Record<string, unknown> {
  return {
    id,
    order,
    role: "tool",
    text: `wrote ${path}`,
    createdAt: at,
    toolName: "create_artifact",
    presentation: {
      kind: "tool",
      phase: "completed",
      title: `Create ${path}`,
      summary: `Create ${path}`,
      icon: "write",
      targetPath: path
    }
  };
}

function quotesSnapshot(copy: SiteCopy): FixtureSnapshot {
  const at = day(12, 7, 48);
  const [order, note] = copy.quotesFiles;
  return {
    ...chatBase("s-quotes"),
    messages: [
      { id: "u1", order: 1, role: "user", text: copy.quotesAsk, createdAt: at },
      wrote("t1", 2, `artifacts/${order}`, at + 70_000),
      wrote("t2", 3, `artifacts/${note}`, at + 80_000),
      {
        id: "a1",
        order: 4,
        role: "assistant",
        text: copy.quotesAnswer,
        createdAt: at + 84_000,
        turnPresentation: withGroups({
          turnId: "turn-1",
          startedAt: at + 1_000,
          collapseSummary: copy.summaries.quotes,
          steps: [
            toolStep("s1", { title: copy.steps.read, summary: "brandt-it.pdf" }),
            toolStep("s2", { title: copy.steps.read, summary: "nordoffice.pdf" }),
            toolStep("s3", { title: copy.steps.read, summary: "kessler.pdf" }),
            toolStep("s4", { icon: "write", title: copy.steps.created, summary: order }),
            toolStep("s5", { icon: "write", title: copy.steps.created, summary: note })
          ]
        })
      }
    ]
  };
}

function receiptsSnapshot(copy: SiteCopy): FixtureSnapshot {
  const at = day(11, 21, 2);
  return {
    ...chatBase("s-receipts"),
    messages: [
      { id: "u1", order: 1, role: "user", text: copy.receiptsAsk, createdAt: at },
      wrote("t1", 2, `artifacts/${copy.receiptsFile}`, at + 150_000),
      {
        id: "a1",
        order: 3,
        role: "assistant",
        text: copy.receiptsAnswer,
        createdAt: at + 158_000,
        turnPresentation: withGroups({
          turnId: "turn-1",
          startedAt: at + 1_000,
          collapseSummary: copy.summaries.receipts,
          steps: [
            toolStep("s1", { icon: "search", title: copy.steps.listed, summary: "2026/" }),
            toolStep("s2", { title: copy.steps.read, summary: copy.steps.readMany }),
            toolStep("s3", {
              icon: "write",
              title: copy.steps.created,
              summary: copy.receiptsFile
            })
          ]
        })
      }
    ]
  };
}

function codeSnapshot(copy: SiteCopy): FixtureSnapshot {
  const at = day(12, 9, 12);
  const { steps } = copy;
  return {
    ...emptySessionSnapshot("s-safari"),
    workspaceRoot: SITE_CODE_WORKSPACE,
    workspaceSummary: `${SITE_CODE_TREE.filter((p) => !p.endsWith("/")).length} on disk`,
    activeModel: MODEL,
    availableModels: [MODEL],
    messages: [
      { id: "u1", order: 1, role: "user", text: copy.codeAsk, createdAt: at },
      {
        id: "a1",
        order: 2,
        role: "assistant",
        text: copy.codeAnswer,
        createdAt: at + 131_000,
        turnPresentation: withGroups({
          turnId: "turn-1",
          startedAt: at + 1_000,
          collapseSummary: copy.summaries.code,
          steps: [
            toolStep("s1", { title: steps.read, summary: "src/cart/checkout.ts" }),
            toolStep("s2", { icon: "search", title: steps.searched, summary: "(?<= in src/" }),
            toolStep("s3", { title: steps.read, summary: "src/cart/price.ts" }),
            toolStep("s4", { icon: "write", title: steps.edited, summary: "src/cart/price.ts" }),
            toolStep("s5", {
              icon: "write",
              title: steps.edited,
              summary: "src/cart/price.test.ts"
            }),
            toolStep("s6", { icon: "write", title: steps.edited, summary: "package.json" }),
            toolStep("s7", { icon: "terminal", title: steps.ranTests, program: "npm" }),
            toolStep("s8", {
              icon: "globe",
              title: steps.opened,
              summary: "localhost:4321/checkout"
            })
          ]
        })
      }
    ]
  };
}

export function siteScene(params: URLSearchParams): SiteScene {
  const scene = params.get("scene");
  return scene === "receipts" || scene === "code" ? scene : "quotes";
}

export function siteLang(params: URLSearchParams): SiteLang {
  return params.get("lang") === "de" ? "de" : "en";
}

export function siteSnapshot(scene: SiteScene, lang: SiteLang): FixtureSnapshot {
  const copy = COPY[lang];
  if (scene === "code") return codeSnapshot(copy);
  if (scene === "receipts") return receiptsSnapshot(copy);
  return quotesSnapshot(copy);
}
