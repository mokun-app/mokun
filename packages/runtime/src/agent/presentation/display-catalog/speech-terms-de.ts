/** Bedingungen für mitgelieferte Sprachmodelle auf Deutsch; maßgeblich ist der englische Text. */

import type { SpeechTermsText } from "./speech-terms-en.js";

export const SPEECH_TERMS_DE: SpeechTermsText = {
  title: "Bedingungen für mitgelieferte Modelle",
  intro:
    "Die Stimme in Mokun ist synthetisch. Sie basiert auf mitgelieferten Sprachmodellen: Supertonic 3 (Lizenz BigScience OpenRAIL-M) und – für Chinesisch – Kokoro (Apache-2.0). Wenn du Vorlesen oder den Sprachmodus nutzt, stimmst du zu, die Modelle und ihre Sprachausgaben nicht zu verwenden:",
  restrictionsHeading: "Nicht erlaubt:",
  restrictions: [
    "auf eine Weise, die gegen ein Gesetz oder eine Vorschrift verstößt;",
    "um Minderjährige auszunutzen oder ihnen zu schaden – auch nicht versuchsweise;",
    "um falsche Informationen zu erzeugen oder zu verbreiten, die anderen schaden sollen;",
    "um personenbezogene Daten zu erzeugen oder zu verbreiten, mit denen einer Person geschadet werden kann;",
    "um Sprache oder Text als menschlichen Ursprungs auszugeben – kennzeichne überall, wo solche Inhalte geteilt oder veröffentlicht werden, dass sie maschinell erzeugt sind;",
    "um andere zu verleumden, herabzusetzen oder zu belästigen;",
    "um andere Personen ohne ihre Einwilligung nachzuahmen, etwa durch Deepfakes;",
    "für vollautomatisierte Entscheidungen, die die Rechte einer Person beeinträchtigen oder eine verbindliche Verpflichtung begründen;",
    "um Menschen oder Gruppen aufgrund ihres Online- oder Offline-Verhaltens oder bekannter beziehungsweise vorhergesagter persönlicher Merkmale zu benachteiligen oder ihnen zu schaden;",
    "um die Schutzbedürftigkeit einer Personengruppe auszunutzen – etwa aufgrund von Alter oder sozialen, körperlichen oder geistigen Merkmalen –, wenn dadurch ein Schaden wahrscheinlich ist;",
    "um Menschen oder Gruppen aufgrund gesetzlich geschützter Merkmale zu diskriminieren;",
    "um medizinischen Rat zu geben oder medizinische Befunde zu deuten;",
    "in der Rechtspflege, Strafverfolgung sowie in Einwanderungs- oder Asylverfahren, etwa um vorherzusagen, ob jemand Betrug oder eine Straftat begehen wird."
  ],
  closing:
    "Maßgeblich ist der englische Originaltext; die Übersetzungen dienen lediglich zur Orientierung. Die vollständigen Lizenztexte findest du in den Lizenzhinweisen der App."
};
