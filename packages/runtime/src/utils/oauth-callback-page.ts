/**
 * Loopback HTML shown after MCP OAuth, in the print look of the website and the installer:
 * flat apricot ground with paper grain, the Riso cup on a paper card with a hard offset print,
 * the lowercase wordmark. Dark mode swaps the ground for the ink and the offset for apricot.
 */

import { MOKUN_CALLBACK_CUP_SVG, MOKUN_CALLBACK_WORDMARK_SVG } from "./oauth-callback-logo.js";

export type OAuthCallbackKind = "success" | "error";

const FAVICON = `data:image/svg+xml;base64,${Buffer.from(MOKUN_CALLBACK_CUP_SVG).toString("base64")}`;

export function oauthCallbackPage(kind: OAuthCallbackKind, message: string): string {
  const safe = escapeHtml(message);
  const heading = kind === "success" ? "Connected" : "Couldn’t finish signing in";
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light dark">
  <link rel="icon" href="${FAVICON}">
  <title>${heading} · Mokun</title>
  <style>
    :root {
      --apricot: #eba06a; --paper: #ffffff; --print: #1f1410;
      --ground: var(--apricot); --ink: var(--print); --ink-2: #4a372b;
      --offset: var(--print); --danger: #9a4132;
    }
    @media (prefers-color-scheme: dark) {
      :root { --ground: var(--print); --ink: #fbf3ea; --ink-2: #dccbbb; --offset: var(--apricot); --danger: #df7a65; }
    }
    * { box-sizing: border-box; margin: 0; }
    html, body { height: 100%; }
    body {
      display: grid; place-items: center; background: var(--ground); color: var(--ink);
      font-family: system-ui, -apple-system, "Segoe UI", sans-serif; -webkit-font-smoothing: antialiased;
    }
    .grain { position: fixed; inset: 0; width: 100%; height: 100%; pointer-events: none; }
    main { position: relative; width: min(26rem, calc(100% - 2.5rem)); text-align: center; }
    .card {
      width: 9.5rem; height: 9.5rem; margin: 0 auto 1.75rem; padding: 0.85rem; background: var(--paper);
      border: 2px solid var(--print); border-radius: 1.4rem; box-shadow: 7px 7px 0 var(--offset);
    }
    .card svg { display: block; width: 100%; height: 100%; }
    .wordmark { display: block; width: 7.5rem; height: auto; margin: 0 auto 1.1rem; }
    .wordmark svg { display: block; width: 100%; height: auto; }
    .wordmark path { fill: var(--ink); }
    h1 {
      margin-bottom: 0.5rem; font-family: Palatino, "Palatino Linotype", "Book Antiqua", Georgia, serif;
      font-size: 1.6rem; font-weight: 700; letter-spacing: -0.01em;
    }
    p { color: var(--ink-2); font-size: 1rem; line-height: 1.45; }
    .kind-error h1 { color: var(--danger); }
  </style>
</head>
<body>
  <svg class="grain" aria-hidden="true"><filter id="paper" x="0" y="0" width="100%" height="100%">
    <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="7" />
    <feColorMatrix type="matrix" values="0 0 0 0 0.12  0 0 0 0 0.08  0 0 0 0 0.06  6 0 0 0 -4.1" />
  </filter><rect width="100%" height="100%" filter="url(#paper)" /></svg>
  <main class="kind-${kind}">
    <div class="card" aria-hidden="true">${MOKUN_CALLBACK_CUP_SVG}</div>
    <div class="wordmark">${MOKUN_CALLBACK_WORDMARK_SVG}</div>
    <h1>${heading}</h1>
    <p>${safe}</p>
  </main>
</body>
</html>`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
