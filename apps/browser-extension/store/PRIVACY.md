# Privacy policy: Mokun browser extension

This is the Markdown copy of the policy published at <https://mokun.app/extension-privacy.html> (German, legally binding: <https://mokun.app/de/erweiterung-datenschutz.html>). The page is built from `marketing/mokun_website/tools/copy/legal-en.mjs`; when this policy changes, change it there too. The Chrome Web Store dashboard takes the web address as its privacy policy URL.

This policy covers the Mokun browser extension for Chrome, Edge and Brave. It does not cover the Mokun desktop app, which has its own privacy policy: <https://mokun.app/app-privacy.html>.

## Controller

Nikias Herzhauser, Mannheimer Straße 12, 69115 Heidelberg, Germany. Contact: hello@mokun.app

## What the extension does

When the Mokun app asks to connect, the extension shows the user a connect page where the user chooses which tabs the app may use. After the user allows it, the extension lets the app work in those tabs: it passes the app's commands to them and passes the page data that the app asks for back to the app. To do so it attaches the Chrome debugger (the `debugger` permission) to the chosen tabs. Its single purpose: to let the Mokun desktop app work in browser tabs that the user chooses, in the user's own browser profile.

## What data it handles

- The address, title and icon of open tabs, to list the tabs the user can share and to show what Mokun has.
- The content of the tabs the user shared (page text, screenshots, cookies of the profile that the app reads through the debugger), when the app asks for it. Reading cookies is part of working in signed-in pages. The extension refuses commands that write cookies or site data, change permissions or downloads, close or crash the browser, or create, close or switch tabs outside the shared ones.
- A random pairing token that the extension creates in its own storage. It is only used when the user ticks "Let Mokun connect without asking from now on", and works like a password for the connection. It goes to the Mokun app over the loopback connection, never into a web address, and "Revoke pairing" makes it useless.
- The icon of each tab, which Chrome gives from its own local favicon cache, so no request goes to the sites.
- The ids of Mokun's tab groups, kept in `chrome.storage.session` until the browser closes.

## Where the data goes

Only to the Mokun app on the same computer, over a WebSocket on the loopback address (127.0.0.1 or [::1]) that the app opens for each connection. The extension refuses any other host. It has no server, makes no other network request, has no analytics or tracking and loads no remote code.

The Mokun app decides what happens next, for example whether it sends page content to the model provider that the user configured. That is described in the app privacy policy. With a local model, nothing leaves the computer.

## Chrome Web Store User Data Policy (Limited Use)

The use of data that the extension receives from Google APIs and the browser adheres to the Chrome Web Store User Data Policy, including the Limited Use requirements. The data is used only to provide the single purpose above. It is not sold and not transferred to third parties, except as necessary for that purpose (to the local Mokun app), to comply with law, or to protect against abuse. It is not used for personalized advertising, not for unrelated purposes and not to determine creditworthiness or for lending. No human reads the data; the publisher does not receive it at all.

## Retention and control

The extension stores no browsing data. The user can disconnect at any time on the connections page, revoke the pairing there, or remove the extension, which deletes its storage.

## Children

The extension is not directed at children.

## Changes and contact

A change to this policy is published at the address above with a new date. Questions: hello@mokun.app. Complaints can go to the data protection authority: Der Landesbeauftragte für den Datenschutz und die Informationsfreiheit Baden-Württemberg, Postfach 10 29 32, 70025 Stuttgart.

Last updated: 2026-12-13
