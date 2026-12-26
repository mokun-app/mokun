/**
 * Labeled prototypes and anti rows of the act-class overlay
 * (`task-harness-semantic.ts`), and the sniff views' anti set built from them.
 */

import { createHash } from "node:crypto";

import type { UserActClass } from "../contracts/task-shape.js";

/**
 * Labeled prototypes. Short abstract defect shapes ("It doesn't open
 * anymore.", "Clicking it does nothing.") carry the bug view in any language
 * now that no word table backs it; feature rows that contain failure words
 * ("Show an error message when the request fails.") hold feature precision;
 * research / explain rows make information asks an `ask` in any language.
 * `bug_report` rows describe defect STATE (crashing,
 * unreadable, blank, frozen, no longer working) without domain-feature
 * vocabulary: a prototype that says "login" / "form" / "submit" pulls every
 * login/form feature request toward the defect label ("add a login page",
 * "validate the form before submit" would be promoted).
 * `bounded_act` rows are feature requests — including ones whose *object* is
 * a defect noun (crash reporter, stack trace panel, glitch effect) — so a
 * lexical `bug_report` hit on such text can be contrasted against real
 * defect reports. Changing any row requires a new Gemma run
 * (`calibrate-contrastive-intent.ts --write-fixture`).
 */
export const ACT_CLASS_EXAMPLES: ReadonlyArray<{ label: UserActClass; text: string }> = [
  {
    label: "until_done",
    text: "Don't come back until this is done; just continue until finished."
  },
  { label: "until_done", text: "Mach weiter bis fertig, nicht zwischendrin zurückkommen." },
  { label: "until_done", text: "Ne reviens pas avant que ce soit fini, continue jusqu'au bout." },
  { label: "until_done", text: "終わったら戻ってきて。終わるまで途中で報告しなくていい。" },
  { label: "until_done", text: "做完再回来，中途不要停下来问我。" },
  { label: "until_done", text: "لا ترجع قبل أن تنتهي؛ أكمل حتى ينتهي العمل." },
  { label: "bug_report", text: "The app crashes on save and the layout is unreadable." },
  {
    label: "bug_report",
    text: "Die lilanen Buttons sind unlesbar und links und rechts sind vertauscht."
  },
  { label: "bug_report", text: "Ça plante à l'enregistrement et le texte est illisible." },
  { label: "bug_report", text: "保存するとクラッシュして、レイアウトが崩れている。" },
  { label: "bug_report", text: "保存时会崩溃，布局也错了，字看不清。" },
  {
    label: "bug_report",
    text: "It worked before, but since the last change it is broken: the screen stays blank and nothing happens."
  },
  {
    label: "bug_report",
    text: "Seit dem Update geht es nicht mehr, es kommt nur noch eine Fehlermeldung."
  },
  {
    label: "bug_report",
    text: "Desde la última actualización ya no funciona y la pantalla se queda en blanco."
  },
  { label: "bug_report", text: "Non funziona più: non risponde e dà un errore." },
  {
    label: "bug_report",
    text: "Since the last change everything is frozen, the screen stays blank and the values come back empty."
  },
  { label: "bug_report", text: "It doesn't open anymore." },
  { label: "bug_report", text: "It fails with an error 500." },
  { label: "bug_report", text: "Clicking it does nothing." },
  { label: "bug_report", text: "I get an error message every time." },
  { label: "bug_report", text: "It shows no results even though there is data." },
  { label: "bug_report", text: "It hangs and freezes." },
  { label: "bug_report", text: "There are errors when it builds." },
  { label: "bug_report", text: "It is broken since yesterday." },
  { label: "bug_report", text: "The page stays blank." },
  { label: "bug_report", text: "There is a bug in it." },
  { label: "bug_report", text: "The value is empty when I submit it." },
  { label: "bug_report", text: "Nothing happens when I click it." },
  { label: "bug_report", text: "The build shows type errors." },
  { label: "bug_report", text: "The search returns nothing." },
  { label: "bounded_act", text: "make the animation play" },
  { label: "bounded_act", text: "add error handling and show a blank state when empty" },
  { label: "bounded_act", text: "füge Regressionstests hinzu und zeige einen leeren Zustand" },
  { label: "bounded_act", text: "add a crash reporter that uploads error logs" },
  { label: "bounded_act", text: "show stack traces and parse errors in a debug panel" },
  { label: "bounded_act", text: "implement a glitch visual effect for the title screen" },
  { label: "bounded_act", text: "Add a new feature to this page and write tests for it." },
  { label: "bounded_act", text: "Show an error message when the request fails." },
  { label: "bounded_act", text: "Add a page that appears when the server returns an error." },
  { label: "bounded_act", text: "Handle the case where the upload fails and retry." },
  { label: "bounded_act", text: "Validate the input before it is submitted." },
  { label: "bounded_act", text: "Add a search that shows matching results." },
  { label: "bounded_act", text: "Build a page that shows the latest data from the API." },
  { label: "bounded_act", text: "Write a script that collects the newest entries every hour." },
  { label: "ask", text: "What do you think about this approach? Explain why." },
  { label: "ask", text: "Was denkst du darüber? Erklär mir kurz deine Meinung." },
  {
    label: "ask",
    text: "Look up the latest information about this online and summarize what you find."
  },
  { label: "ask", text: "Research the current options and compare them for me." },
  { label: "ask", text: "Explain how this part of the code works." },
  { label: "ask", text: "Erklär mir, wie das funktioniert, und recherchiere, was es Neues gibt." },
  { label: "ask", text: "Cherche sur internet et résume ce que tu trouves." },
  { label: "ask", text: "最新情報を調べて、わかりやすく説明して。" }
];

/**
 * Anti-examples are NON-target shapes — polish, bare continue, smalltalk,
 * writing help. They must never copy a labeled prototype: `score − antiScore`
 * would then be ≤ 0 for exactly the queries a label exists to catch.
 */
export const ACT_CLASS_ANTI: readonly string[] = [
  "please use the impeccable skill to refine and fix and enhance the design",
  "polish the layout and make it look nicer",
  "refine and enhance the existing page without rebuilding it",
  "bitte weiter, mach einfach weiter",
  "thanks that was helpful",
  "write me a short friendly reply to this message"
];

/**
 * Yes/no sniffers (quality / investigate / acquisition / localize) have no
 * `bounded_act` label to absorb feature-shaped text, so their anti set adds
 * the feature rows on top of the plain-chat anti.
 */
export const SNIFF_ANTI: readonly string[] = [
  ...ACT_CLASS_ANTI,
  ...ACT_CLASS_EXAMPLES.filter((example) => example.label === "bounded_act").map(
    (example) => example.text
  ),
  "mach die Schaltfläche sichtbar und lade die Daten"
];

/**
 * Identity of the prototype + anti texts. The recorded Gemma snapshot carries
 * it, so editing a prototype without a new calibration run fails the test.
 */
export function actClassPrototypeHash(): string {
  return createHash("sha256")
    .update(JSON.stringify({ examples: ACT_CLASS_EXAMPLES, anti: ACT_CLASS_ANTI }))
    .digest("hex")
    .slice(0, 16);
}
