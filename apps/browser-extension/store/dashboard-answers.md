# Chrome Web Store dashboard answers

Paste these into the Privacy practices tab. Every answer is true for the code in `src/` and for the built manifest.

## Single purpose

Let the Mokun desktop app work in browser tabs that the user chooses, in the user's own browser profile.

## Permission justifications

**debugger**
Mokun works in a tab by attaching the Chrome debugger to it and sending Chrome DevTools Protocol commands: read the page, click, type, scroll, navigate, take a screenshot. This is the core function. The extension attaches only to tabs that the user selected on its connect page or that Mokun opened in its own tab group, and it refuses commands that write cookies or site data, change permissions or downloads, close or crash the browser, or create, close or switch browser targets. It can still read cookies of the profile, because reading is part of working in signed-in pages.

**tabs**
The extension reads the title, address and icon of open tabs to list the tabs and tab groups the user may share on the connect page and to show what Mokun has on the connections page. It also opens, activates and closes the tabs Mokun works in. This information goes only to the user's local Mokun app, and only for tabs the user shared.

**tabGroups**
Mokun's tabs sit in a tab group named Mokun. The extension creates and colors that group, lets the user hand an existing group to Mokun, and greys the group out when the connection ends, so the user always sees which tabs the agent can use.

**storage**
`chrome.storage.session` keeps the ids of Mokun's tab groups while the browser runs. If Chrome restarts the extension's service worker, the new worker greys these groups out and detaches debuggers that the old worker left behind. Nothing is written to disk with this API.

**favicon**
The connect page and the connections page show the icon of each tab next to its title. The extension asks Chrome's local favicon cache (`chrome-extension://<id>/_favicon/`) for it, so the page makes no request to the sites themselves.

**Host permissions**
None. The extension requests no host permissions, injects no content scripts and reads no page directly. All page access goes through the debugger on tabs the user shared.

## Remote code

No. All code is in the package. The extension loads no script from the network and uses no `eval`.

## Data usage

Data types handled: **Web history** (address and title of the tabs the user shares), **Website content** (what the Mokun app reads from those tabs) and **Authentication information** (the app can read the cookies of the profile through the debugger, and the extension keeps a random pairing token that works like a password for connecting without asking). All of it goes only to the Mokun app on the same computer, over a loopback connection (127.0.0.1) that the app opens. The extension has no server, sends nothing over the internet and has no analytics.

Not handled: personally identifiable information, health, financial or payment information, personal communications, location, user activity monitoring (the extension does not record clicks or keystrokes of the user).

Certifications, all three true:

- The data is not sold or transferred to third parties outside the approved use cases.
- The data is not used or transferred for purposes unrelated to the single purpose.
- The data is not used or transferred to determine creditworthiness or for lending.

What the Mokun app does with page content (for example sending it to the model provider that the user chose in Mokun) is the app's own behavior and is described in the app's privacy information, not in this extension.
