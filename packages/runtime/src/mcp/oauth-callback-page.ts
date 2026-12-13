/**
 * Loopback HTML shown after MCP OAuth. Matches Mokun chrome (app palette, Palatino
 * display + system sans) and the Mokun app icon — not the MCP protocol mark.
 */

import { appPaletteCss } from "../utils/app-palette-css.js";
import { MOKUN_CALLBACK_LOGO_DATA_URI } from "./oauth-callback-logo.js";

export type OAuthCallbackKind = "success" | "error";

export function oauthCallbackPage(kind: OAuthCallbackKind, message: string): string {
  const safe = escapeHtml(message);
  const heading = kind === "success" ? "Connected" : "Couldn’t finish signing in";
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light dark">
  <link rel="icon" href="${MOKUN_CALLBACK_LOGO_DATA_URI}">
  <title>${heading} · Mokun</title>
  <style>
    ${appPaletteCss()}
    * { box-sizing: border-box; }
    html, body { height: 100%; margin: 0; }
    body {
      display: grid;
      place-items: center;
      background: var(--bg);
      color: var(--ink);
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", sans-serif;
      -webkit-font-smoothing: antialiased;
    }
    .card {
      width: min(28rem, calc(100% - 2.5rem));
      padding: 2.25rem 2rem 2rem;
      text-align: center;
      background: var(--panel);
      border: 1px solid var(--border);
      border-radius: 18px;
    }
    .mark {
      width: 72px;
      height: 72px;
      display: block;
      margin: 0 auto 1.1rem;
      border-radius: 16px;
    }
    .brand {
      margin: 0 0 0.35rem;
      font-family: Palatino, "Palatino Linotype", "Book Antiqua", Georgia, serif;
      font-size: 1.65rem;
      font-weight: 600;
      letter-spacing: -0.02em;
    }
    h1 {
      margin: 0.85rem 0 0.45rem;
      font-size: 1.05rem;
      font-weight: 600;
    }
    p {
      margin: 0;
      color: var(--ink-muted);
      font-size: 0.92rem;
      line-height: 1.45;
    }
    .kind-error h1 { color: var(--accent); }
  </style>
</head>
<body>
  <main class="card kind-${kind}">
    <img class="mark" src="${MOKUN_CALLBACK_LOGO_DATA_URI}" width="72" height="72" alt="Mokun">
    <p class="brand">Mokun</p>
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
