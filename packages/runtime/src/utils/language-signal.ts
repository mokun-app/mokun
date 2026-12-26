/** What identifies one Latin-script language: high-frequency words and distinctive letters. */
export interface LanguageSignal {
  words: string[];
  letters?: RegExp;
}
