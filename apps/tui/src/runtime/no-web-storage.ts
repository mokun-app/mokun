/**
 * What the shared client code asks a browser for. Node's own `localStorage` getter prints a warning
 * into the terminal when touched, and a terminal client has none. Its own words are English, so the
 * borrowed ones and the runtime's are too: a screen never mixes two languages.
 */

export const UI_LANGUAGE = "en";

Object.defineProperty(globalThis, "localStorage", { value: undefined, configurable: true });
Object.defineProperty(globalThis, "navigator", {
  value: { language: UI_LANGUAGE, languages: [UI_LANGUAGE], userAgent: process.platform },
  configurable: true
});
