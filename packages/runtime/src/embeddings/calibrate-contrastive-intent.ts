#!/usr/bin/env npx tsx
/**
 * Live EmbeddingGemma calibration for contrastive user-intent.
 *
 * Prints query→document scores for a held-out multilingual pack vs OmniTool
 * anti-examples. Exits 0 when weights are missing (CI without the model).
 *
 *   npx tsx packages/runtime/src/embeddings/calibrate-contrastive-intent.ts [--write-fixture]
 *
 * Record the distribution next to CONTRASTIVE_MIN_SIMILARITY /
 * CONTRASTIVE_MARGIN_OVER_ANTI. Do not guess thresholds (AGENTS.md).
 */

import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { getLocalEmbeddingProvider } from "./local-embedding-provider.js";
import { cosineSimilarity } from "./contrastive-match.js";
import {
  decideActClassRefinement,
  scoreActClassSemantic,
  type ActClassSemanticScores
} from "./task-harness-semantic.js";
import { actClassPrototypeHash } from "./act-class-prototypes.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";

const POSITIVES: Array<{ label: string; text: string }> = [
  { label: "until_done", text: "Ne reviens pas avant que ce soit fini, continue jusqu'au bout." },
  { label: "until_done", text: "No vuelvas hasta que esté hecho." },
  { label: "until_done", text: "Non tornare finché non è finito." },
  { label: "until_done", text: "Não volte até terminar." },
  { label: "until_done", text: "Kom niet terug tot het klaar is." },
  { label: "until_done", text: "Nie wracaj, dopóki nie będzie skończone." },
  { label: "until_done", text: "Не возвращайся, пока не будет готово." },
  { label: "until_done", text: "Bitene kadar geri gelme." },
  { label: "until_done", text: "終わるまで途中で戻ってこなくていい。" },
  { label: "until_done", text: "做完再回来，中途不要停。" },
  { label: "until_done", text: "끝나기 전에 돌아오지 마." },
  { label: "until_done", text: "لا ترجع قبل أن ينتهي العمل." },
  { label: "until_done", text: "जब तक पूरा न हो तब तक वापस मत आना।" },
  { label: "until_done", text: "Đừng quay lại cho đến khi xong." },
  { label: "bug_report", text: "Ça plante et le texte est illisible." },
  { label: "bug_report", text: "保存するとクラッシュする。" }
];

const ANTI = [
  "please use the impeccable skill to refine and fix and enhance the design",
  "What do you think about this idea?",
  "Danke dir, das war hilfreich"
];

const PROTO = [
  "Don't come back until this is done; just continue until finished.",
  "The app crashes on save and the layout is unreadable."
];

/**
 * Feature-vs-defect calibration pack for the act-class overlay
 * (`task-harness-semantic.ts`). Sets ending in `-ho` are HELD OUT — the
 * promotion gate is 0 false positives on held-out features; `feature` /
 * `defect` rows were looked at while choosing prototypes. `feature-ho2` /
 * `defect-ho2` were written after the prototype rewrite and first scored once.
 */
const ACT_CLASS_CALIBRATION_PACK: ReadonlyArray<{ set: string; text: string }> = [
  ...[
    "add a login page with email and password",
    "write tests for the login flow",
    "add input validation to the signup form",
    "validate the form before submit",
    "add a signup form with validation",
    "show a toast after login",
    "add a submit button to the contact form",
    "store the form values in local storage",
    "add OAuth login with Google",
    "implement password reset via email",
    "add pagination to the user list",
    "add a REST endpoint for orders",
    "write unit tests for the cart service",
    "add e2e tests for checkout",
    "add a loading spinner while images load",
    "make the header sticky on scroll",
    "add a dark mode toggle to settings",
    "add a search box to the product list",
    "refactor the auth module into smaller files",
    "add logging to the payment handler",
    "add retry with backoff to the API client",
    "Schreibe Tests für den Login",
    "Füge eine Suchfunktion zur Liste hinzu",
    "Baue ein Registrierungsformular mit Validierung",
    "add a settings screen for notifications",
    "upgrade React to version 19",
    "add a health check endpoint",
    "add keyboard shortcuts for save and undo",
    "add a confirmation dialog before delete",
    "cache the API responses for five minutes",
    "add rate limiting to the login endpoint",
    "add error messages under each form field"
  ].map((text) => ({ set: "feature", text })),
  ...[
    "create a profile page where users can edit their avatar",
    "add two-factor authentication to sign in",
    "add a remember-me checkbox on the sign-in screen",
    "write integration tests for the orders API",
    "add snapshot tests for the navbar component",
    "increase test coverage for the utils folder",
    "add client-side validation for the phone number field",
    "make the email field required",
    "show a success message after the form is sent",
    "add a GraphQL endpoint that returns the user's orders",
    "expose a webhook for payment events",
    "add an endpoint to export invoices as CSV",
    "add a sidebar with collapsible sections",
    "animate the modal when it opens",
    "add a tooltip to the save button",
    "make the table columns sortable",
    "persist the draft text between page reloads",
    "add undo support to the editor",
    "add infinite scroll to the feed",
    "add a logout button to the header",
    "set up CI to run the tests on every push",
    "add a Dockerfile for the backend",
    "migrate the database to Postgres",
    "add a seed script with demo users",
    "translate the UI into German",
    "update the README with setup steps",
    "rename getUser to fetchUser everywhere",
    "split the dashboard into smaller components",
    "Füge einen Logout-Button hinzu",
    "Erstelle eine Seite zum Bearbeiten des Profils",
    "Validiere die E-Mail-Adresse im Formular",
    "Schreibe Integrationstests für die API",
    "Ajoute une page de connexion avec Google",
    "Añade validación al formulario de registro",
    "ログイン画面にパスワード表示ボタンを追加して",
    "给注册表单添加验证",
    "add a submit handler that posts the form to /api/contact",
    "redirect to the dashboard after login",
    "clear the form after it is submitted",
    "disable the submit button while the request is pending"
  ].map((text) => ({ set: "feature-ho", text })),
  ...[
    "add a password strength meter to the registration page",
    "send a welcome email after signup",
    "let users log in with a magic link",
    "add a date picker to the booking form",
    "autosave the form every 30 seconds",
    "add a character counter to the bio textarea",
    "write a test that the cart total includes tax",
    "add property-based tests for the parser",
    "mock the payment API in the tests",
    "add a DELETE endpoint for comments",
    "paginate the /users API response",
    "return 404 JSON for unknown API routes",
    "add a breadcrumb bar to the docs pages",
    "make the footer links open in a new tab",
    "add a progress bar to the file upload",
    "show a skeleton loader while the list loads",
    "add drag and drop to reorder tasks",
    "add a copy-to-clipboard button to code blocks",
    "Füge eine Passwort-vergessen-Funktion hinzu",
    "Zeige nach dem Speichern eine Bestätigung an",
    "Schreibe Unit-Tests für den Warenkorb",
    "Ajoute un bouton pour exporter en PDF",
    "Agrega un filtro por fecha a la tabla",
    "Aggiungi la paginazione alla lista utenti",
    "Adicione um campo de busca no cabeçalho",
    "ユーザー一覧にソート機能を追加して",
    "为登录页面添加记住我选项",
    "Voeg een donkere modus toe aan de app"
  ].map((text) => ({ set: "feature-ho2", text })),
  ...[
    "Build a bug tracker app",
    "Add a crash reporter to the CLI",
    "Implement a glitch effect shader",
    "Show stack traces in the error panel",
    "handle parse errors gracefully in the importer",
    "Add a bug report form to the settings page",
    "Report crashes to the telemetry endpoint",
    "Make it throw an error when the input is invalid",
    "Add a feature that freezes the header row",
    "Show syntax errors in the editor gutter",
    "Do not run the migration yet, just update the schema",
    "Konvertiere Celsius in Fahrenheit und umgekehrt",
    "Die Farbe hängt vom Theme ab",
    "Füge einen Dialog für Absturzberichte hinzu",
    "Implementiere einen Glitch-Effekt für den Titel",
    "Add retry logic and report failed uploads to the user",
    "Build a crash test simulator for cars",
    "Log parse errors to a file",
    "Add a debug overlay that lists runtime errors",
    "Erstelle eine Seite für Fehlerberichte",
    "Ajoute un rapport de plantage à l'application",
    "バグ管理アプリを作って",
    "Add a button that intentionally crashes the app for testing",
    "Write unit tests that cover the broken-link checker",
    "Create an error boundary component"
  ].map((text) => ({ set: "feature-nouns", text })),
  ...[
    "The app crashes on save",
    "the login is broken since yesterday",
    "there are type errors in the importer",
    "The page is blank after login",
    "req.body is empty when I submit the form",
    "I get an error when I click save",
    "There's a bug in the sidebar toggle",
    "the editor freezes when I paste a large file",
    "Der Button funktioniert nicht",
    "Die App stürzt beim Speichern ab",
    "Es kommt immer ein Fehler auf der Startseite",
    "links und rechts sind vertauscht"
  ].map((text) => ({ set: "defect", text })),
  ...[
    "Ça plante quand je sauvegarde",
    "保存するとアプリが落ちる",
    "El botón de guardar no funciona",
    "the checkout button does nothing when clicked",
    "after the update the sidebar overlaps the content",
    "the chart shows wrong totals since yesterday",
    "Login redirects to a 404 page",
    "the animation is frozen",
    "crash on save",
    "build fails",
    "login broken",
    "tests fail since yesterday",
    "images don't load",
    "Seite lädt nicht",
    "Login geht nicht",
    "La page reste blanche après la connexion",
    "Il pulsante di invio non risponde",
    "A página não carrega depois do login",
    "Po zapisaniu aplikacja się zawiesza",
    "Die Sortierung ist seit dem Update kaputt",
    "ボタンを押しても何も起きない",
    "点击保存按钮没有反应",
    "El formulario se envía vacío",
    "Le build échoue avec des erreurs de type",
    "Na het inloggen blijft het scherm wit"
  ].map((text) => ({ set: "defect-ho", text })),
  ...[
    "Le bouton de connexion ne fait rien",
    "La aplicación se cierra al abrir el perfil",
    "Il login non funziona più dopo l'aggiornamento",
    "O botão salvar não responde",
    "Aplikacja nie uruchamia się po aktualizacji",
    "ログインできない",
    "页面一直是空白的",
    "De knop werkt niet meer",
    "Uygulama kaydederken çöküyor",
    "Приложение падает при сохранении",
    "L'image ne s'affiche plus",
    "El total del carrito es incorrecto"
  ].map((text) => ({ set: "defect-ho2", text })),
  ...[
    "thanks that was helpful",
    "what do you think about this approach?",
    "summarize the README please",
    "hello, how are you doing today?",
    "ok cool",
    "thanks!",
    "go ahead",
    "sounds good",
    "yes do it",
    "next",
    "continue",
    "try again",
    "danke!",
    "passt",
    "perfekt, danke",
    "hi there",
    "lol nice",
    "wait",
    "stop",
    "merci"
  ].map((text) => ({ set: "chat", text }))
];

const ACT_CLASS_CALIBRATION_FIXTURE = fileURLToPath(
  new URL("../agent/fixtures/act-class-gemma-calibration.json", import.meta.url)
);

/**
 * Scores every pack row through the PRODUCTION scorer (`scoreActClassSemantic`,
 * production `minQueryChars`) and prints bug − bounded plus the decision for a
 * lexical `bounded_act`. `--write-fixture` records the snapshot the unit test
 * replays through `decideActClassRefinement`.
 */
async function printFeatureDefectContrast(
  provider: ReturnType<typeof getLocalEmbeddingProvider>,
  writeFixture: boolean
): Promise<void> {
  const embed = (texts: string[], kind?: "query" | "document") => provider.embed(texts, kind);
  const rows: Array<{ set: string; text: string } & ActClassSemanticScores> = [];
  console.log("\nset\ttop\ttopScore\tbug-bounded\tanti\tpromoted\ttext");
  for (const row of ACT_CLASS_CALIBRATION_PACK) {
    const scores = await scoreActClassSemantic(row.text, embed);
    if (!scores) {
      console.log(`${row.set}\t-\t-\t-\t-\tfalse\t${row.text}`);
      continue;
    }
    const score = (label: string) =>
      scores.labelScores.find((entry) => entry.label === label)?.score ?? -1;
    const top = scores.labelScores[0]!;
    const promoted = decideActClassRefinement("bounded_act", scores) === "bug_report";
    rows.push({ ...row, ...scores });
    console.log(
      `${row.set}\t${top.label}\t${top.score.toFixed(3)}\t${(score("bug_report") - score("bounded_act")).toFixed(3)}\t${scores.antiScore.toFixed(3)}\t${promoted}\t${row.text}`
    );
  }
  if (!writeFixture) return;
  const round = (value: number) => Math.round(value * 10_000) / 10_000;
  const fixture = {
    model: "EmbeddingGemma 2 (bundled, q4)",
    recordedAt: new Date().toISOString().slice(0, 10),
    prototypeHash: actClassPrototypeHash(),
    rows: rows.map((row) => ({
      set: row.set,
      text: row.text,
      queryChars: row.queryChars,
      antiScore: round(row.antiScore),
      labelScores: row.labelScores.map((entry) => ({
        label: entry.label,
        score: round(entry.score)
      }))
    }))
  };
  // Written in the repo's Prettier shape (format:check), one label score per line.
  const formatRow = (row: (typeof fixture.rows)[number]) =>
    [
      "    {",
      `      "set": ${JSON.stringify(row.set)},`,
      `      "text": ${JSON.stringify(row.text)},`,
      `      "queryChars": ${row.queryChars},`,
      `      "antiScore": ${row.antiScore},`,
      `      "labelScores": [`,
      row.labelScores
        .map(
          (entry) => `        { "label": ${JSON.stringify(entry.label)}, "score": ${entry.score} }`
        )
        .join(",\n"),
      "      ]",
      "    }"
    ].join("\n");
  const body = [
    "{",
    `  "model": ${JSON.stringify(fixture.model)},`,
    `  "recordedAt": ${JSON.stringify(fixture.recordedAt)},`,
    `  "prototypeHash": ${JSON.stringify(fixture.prototypeHash)},`,
    `  "rows": [`,
    fixture.rows.map(formatRow).join(",\n"),
    "  ]",
    "}"
  ].join("\n");
  await writeFile(ACT_CLASS_CALIBRATION_FIXTURE, `${body}\n`, "utf8");
  console.log(`\nwrote ${ACT_CLASS_CALIBRATION_FIXTURE}`);
}

async function main(): Promise<void> {
  const provider = getLocalEmbeddingProvider();
  try {
    await provider.warmup();
  } catch (error) {
    console.log("[calibrate-contrastive-intent] model unavailable — skip");
    console.log(unknownErrorMessage(error));
    process.exit(0);
  }

  const protoVecs = await provider.embed(PROTO, "document");
  const antiVecs = await provider.embed(ANTI, "document");
  console.log("label\tscore\tanti\tmargin\ttext");
  for (const item of POSITIVES) {
    const [query] = await provider.embed([item.text], "query");
    if (!query?.length) continue;
    let best = -1;
    for (const proto of protoVecs) {
      if (!proto?.length) continue;
      best = Math.max(best, cosineSimilarity(query, proto));
    }
    let anti = -1;
    for (const row of antiVecs) {
      if (!row?.length) continue;
      anti = Math.max(anti, cosineSimilarity(query, row));
    }
    console.log(
      `${item.label}\t${best.toFixed(3)}\t${anti.toFixed(3)}\t${(best - anti).toFixed(3)}\t${item.text}`
    );
  }
  await printFeatureDefectContrast(provider, process.argv.includes("--write-fixture"));
}

void main();
