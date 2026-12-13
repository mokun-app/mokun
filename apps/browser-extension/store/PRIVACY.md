# Privacy policy: Mokun browser extension

This policy covers the Mokun browser extension for Chrome, Edge and Brave. It does not cover the Mokun desktop app, which has its own privacy information.

## What the extension does

When the Mokun app asks to connect, the extension shows the user a connect page. After the user allows it, the extension lets the app work in the tabs the user chose: it passes the app's commands to those tabs and passes the page data that the app asks for back to the app.

## What data it handles

- The address, title and icon of open tabs, to list the tabs the user can share and to show what Mokun has.
- The content of the tabs the user shared (page text, screenshots, cookies of the profile that the app reads), when the app asks for it.
- A random pairing token that the extension creates in its own storage. It is only used when the user ticks "Let Mokun connect without asking from now on". The token goes to the Mokun app over the loopback connection, never into a web address, and "Revoke pairing" makes it useless.
- The icon of each tab, which Chrome gives from its own local favicon cache, so no request goes to the sites.
- The ids of Mokun's tab groups, kept in `chrome.storage.session` until the browser closes.

## Where the data goes

Only to the Mokun app on the same computer, over a WebSocket on the loopback address (127.0.0.1 or [::1]) that the app opens for each connection. The extension refuses any other host. It has no server, makes no other network request, has no analytics or tracking and loads no remote code.

The Mokun app decides what happens next, for example whether it sends page content to the model provider that the user configured. That belongs to the app and is described in its privacy information. With a local model, nothing leaves the computer.

## Retention and control

The extension stores no browsing data. The user can disconnect at any time on the connections page, revoke the pairing there, or remove the extension, which deletes its storage.

## Sale and sharing

The data is not sold, not shared with third parties by the extension, not used for advertising and not used to judge creditworthiness.

## Children

The extension is not directed at children.

## Changes and contact

A change to this policy is published at the address of this policy with a new date.

Last updated: 2026-12-01

Contact: <contact address of the publisher>
