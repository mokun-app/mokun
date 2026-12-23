/**
 * jsdom project setup: unmount rendered trees and clear web storage and composer drafts after each
 * test so component tests never observe each other's DOM or persisted UI
 * state. One mechanism for all *.test.tsx — do not add per-file cleanup.
 */
import { afterEach } from "vitest";
import { cleanup } from "@testing-library/react";
import "./range-layout-stub.js";
import "./react-effects-settled.js";
import { clearComposerDrafts } from "../application/composer-drafts.js";

// Node 25+ defines its own file-less Web Storage globals, which shadow jsdom's;
// the app under test must read the browser's.
const dom = (globalThis as { jsdom?: { window: Window } }).jsdom;
if (dom) {
  for (const key of ["localStorage", "sessionStorage"] as const) {
    Object.defineProperty(globalThis, key, { value: dom.window[key], configurable: true });
  }
}

// Synthetic pointer events carry no active pointer, so jsdom's capture calls throw NotFoundError.
for (const method of ["setPointerCapture", "releasePointerCapture"] as const) {
  Element.prototype[method] = () => {};
}

afterEach(() => {
  cleanup();
  clearComposerDrafts();
  localStorage.clear();
  sessionStorage.clear();
});
