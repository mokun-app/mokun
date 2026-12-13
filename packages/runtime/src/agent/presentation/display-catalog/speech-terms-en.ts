/**
 * Terms for the bundled speech models (read-aloud, talk mode) in plain words:
 * the use restrictions of the Supertonic 3 licence (BigScience OpenRAIL-M,
 * Attachment A). English is authoritative; the other languages translate it.
 */

export interface SpeechTermsText {
  title: string;
  intro: string;
  restrictionsHeading: string;
  /** One line each, in the licence's order (a) to (m). */
  restrictions: readonly string[];
  closing: string;
}

export const SPEECH_TERMS_EN: SpeechTermsText = {
  title: "Terms for bundled models",
  intro:
    "The voice in Mokun is synthetic. It runs on speech models that ship with the app: Supertonic 3 (BigScience OpenRAIL-M licence) and, for Chinese, Kokoro (Apache-2.0). By using read-aloud or talk mode you agree not to use the models, or what they speak:",
  restrictionsHeading: "Not allowed:",
  restrictions: [
    "in any way that violates a law or regulation;",
    "to exploit or harm minors, or to try to;",
    "to create or spread false information meant to harm others;",
    "to create or spread personal data that can be used to harm a person;",
    "to present speech or text as human-made: say it is machine-generated wherever it is shared or published;",
    "to defame, disparage or harass others;",
    "to impersonate others, for example with deepfakes, without their consent;",
    "for fully automated decisions that adversely affect a person's legal rights or create a binding obligation;",
    "to discriminate against or harm people or groups because of their online or offline social behavior or their known or predicted personal characteristics;",
    "to exploit the vulnerabilities of a group of people, based on age or social, physical or mental characteristics, in a way that is likely to cause harm;",
    "to discriminate against people or groups because of legally protected characteristics;",
    "to give medical advice or interpret medical results;",
    "in the administration of justice, law enforcement, immigration or asylum processes, for example to predict that someone will commit fraud or a crime."
  ],
  closing:
    "The English text is authoritative; the translations are a convenience. The full licences are in the app's licence notices."
};
