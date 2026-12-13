/** Bedingungen für mitgelieferte Sprachmodelle auf Deutsch; maßgeblich ist der englische Text. */

import type { SpeechTermsText } from "./speech-terms-en.js";

export const SPEECH_TERMS_DE: SpeechTermsText = {
  title: "Bedingungen für mitgelieferte Modelle",
  intro:
    "Die Stimme in Mokun ist synthetisch. Sie läuft auf Sprachmodellen, die mit der App geliefert werden: Supertonic 3 (Lizenz BigScience OpenRAIL-M) und für Chinesisch Kokoro (Apache-2.0). Mit Vorlesen und Sprachmodus stimmst du zu, die Modelle und das, was sie sprechen, nicht zu verwenden:",
  restrictionsHeading: "Nicht erlaubt:",
  restrictions: [
    "auf eine Weise, die gegen ein Gesetz oder eine Vorschrift verstößt;",
    "um Minderjährige auszunutzen oder ihnen zu schaden, oder es zu versuchen;",
    "um falsche Informationen zu erzeugen oder zu verbreiten, die anderen schaden sollen;",
    "um personenbezogene Daten zu erzeugen oder zu verbreiten, mit denen man einer Person schaden kann;",
    "um Sprache oder Text als von Menschen gemacht auszugeben: Weise überall, wo er geteilt oder veröffentlicht wird, darauf hin, dass er maschinell erzeugt ist;",
    "um andere zu verleumden, herabzusetzen oder zu belästigen;",
    "um andere ohne ihre Einwilligung nachzuahmen, zum Beispiel durch Deepfakes;",
    "für vollautomatische Entscheidungen, die die Rechte einer Person nachteilig berühren oder eine verbindliche Verpflichtung begründen;",
    "um Menschen oder Gruppen wegen ihres Verhaltens online oder offline oder wegen bekannter oder vorhergesagter persönlicher Merkmale zu benachteiligen oder ihnen zu schaden;",
    "um die Schwächen einer Personengruppe auszunutzen, etwa wegen Alter oder sozialer, körperlicher oder geistiger Merkmale, wenn dadurch Schaden wahrscheinlich ist;",
    "um Menschen oder Gruppen wegen gesetzlich geschützter Merkmale zu benachteiligen;",
    "um medizinischen Rat zu geben oder medizinische Befunde zu deuten;",
    "in der Rechtspflege, bei Strafverfolgung, Einwanderungs- oder Asylverfahren, zum Beispiel um vorherzusagen, dass jemand Betrug oder eine Straftat begeht."
  ],
  closing:
    "Maßgeblich ist der englische Text; die Übersetzungen sind eine Hilfe. Die vollständigen Lizenzen stehen in den Lizenzhinweisen der App."
};
