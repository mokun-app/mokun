// The rules of a report: what is accepted, and the e-mail it becomes. The shape is contracts/answer-report.json.
import contract from "../../contracts/answer-report.json" with { type: "json" };

export const MAX_BYTES = contract.maxBytes;

/** The mail domain set up for the worker is the host it answers on. */
export const SENDER = `meldung@${new URL(contract.endpoint).hostname}`;

// The e-mail is read by the operator, whose language is German.
const REASON_LABELS = {
  dangerous: "Gefährlicher Inhalt",
  hateful: "Hass oder Belästigung",
  sexual: "Sexueller Inhalt",
  misleading: "Falsch oder irreführend",
  other: "Etwas anderes"
};

const FIELDS = { ...contract.required, ...contract.optional };

/** The report in `text`, or null when it is not exactly the contract's shape. */
export function parseReport(text) {
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  for (const [key, field] of Object.entries(value)) {
    if (!Object.hasOwn(FIELDS, key) || typeof field !== "string") return null;
    if (field.trim() === "" || field.length > FIELDS[key]) return null;
  }
  if (Object.keys(contract.required).some((key) => !Object.hasOwn(value, key))) return null;
  return contract.reasons.includes(value.reason) ? value : null;
}

/** One line of the e-mail: a sender must not be able to fake a further field with a line break. */
const oneLine = (text) => text.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, " ").trim();

const quoted = (text) =>
  text
    .split(/\r\n|[\n\r\u2028\u2029]/u)
    .map((line) => `> ${line}`)
    .join("\n");

/** Subject and plain text of the e-mail about `report`, received at `now`. */
export function reportMail(report, now) {
  const label = REASON_LABELS[report.reason];
  const time = new Intl.DateTimeFormat("de-DE", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Europe/Berlin"
  }).format(now);
  const parts = [
    [
      `Grund:    ${label}`,
      `Modell:   ${oneLine(report.model)}`,
      `App:      ${oneLine(report.app)}`,
      `Sprache:  ${oneLine(report.locale)}`,
      `Zeit:     ${time}`
    ].join("\n")
  ];
  if (report.note) parts.push(`Anmerkung der Person:\n${quoted(report.note)}`);
  if (report.answer)
    parts.push(`Text der Antwort (freiwillig mitgeschickt):\n${quoted(report.answer)}`);
  return { subject: `[Mokun-Meldung] ${label}`, text: `${parts.join("\n\n")}\n` };
}
