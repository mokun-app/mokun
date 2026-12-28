// English legal texts. The German texts (legal-de.mjs) are the legally binding ones; keep both
// in step. Built into the site root by build-legal.mjs.

const OPERATOR = `Nikias Herzhauser<br />
Mannheimer Straße 12<br />
69115 Heidelberg<br />
Germany`;

const AUTHORITY = `Der Landesbeauftragte für den Datenschutz und die Informationsfreiheit Baden-Württemberg
(the data protection authority of the state of Baden-Württemberg), Postfach 10 29 32, 70025 Stuttgart,
Germany (street address: Heilbronner Straße 35, 70191 Stuttgart),
<a href="https://www.baden-wuerttemberg.datenschutz.de/beschwerde/" rel="noopener noreferrer">complaint form</a>`;

const RIGHTS = `
        <h2>Your rights</h2>
        <p>Where I process personal data about you, the GDPR gives you the right to:</p>
        <ul>
          <li>access (Art.&nbsp;15),</li>
          <li>rectification (Art.&nbsp;16),</li>
          <li>erasure (Art.&nbsp;17),</li>
          <li>restriction of processing (Art.&nbsp;18),</li>
          <li>data portability (Art.&nbsp;20), and</li>
          <li>object to processing that rests on Art.&nbsp;6(1)(f) GDPR (Art.&nbsp;21). If you object, I stop processing the data unless I can show compelling legitimate grounds.</li>
        </ul>
        <p>You can withdraw consent at any time with effect for the future (Art.&nbsp;7(3) GDPR); write to <a href="mailto:hello@mokun.app">hello@mokun.app</a>.</p>
        <p>You also have the right to lodge a complaint with a data protection authority (Art.&nbsp;77 GDPR). The authority responsible for my place of residence is: ${AUTHORITY}. You can also turn to the authority where you live.</p>`;

export default {
  lang: "en",
  skip: "Skip to content",
  home: "Mokun home",
  theme: "Switch theme",
  updated: "Last updated",
  date: "December 13, 2026",
  license: "Open source · Apache 2.0",
  footerLabel: "Legal",
  contact: "Contact",
  pages: {
    impressum: {
      title: "Legal notice (Impressum)",
      heading: "Legal notice (Impressum)",
      description:
        "Provider identification for mokun.app under § 5 DDG and § 18 MStV. The German version is legally binding.",
      body: `
        <p>
          Information under § 5 DDG (Digital Services Act, Germany) and § 18(1) MStV. This is a translation;
          the <a href="de/impressum.html" hreflang="de" lang="de">German version</a> is the legally binding one.
        </p>

        <h2>Provider</h2>
        <p>${OPERATOR}</p>
        <p>Mokun is a private, free, open-source project. I act as an individual, not as a company: there is no legal entity, no register entry, and no VAT identification number.</p>

        <h2>Contact</h2>
        <p>
          Email: <a href="mailto:hello@mokun.app">hello@mokun.app</a><br />
          Mail: address above<br />
          Public, without email: the project’s <a href="https://github.com/mokun-app/mokun/issues" rel="noopener noreferrer">GitHub Issues</a>
        </p>
        <p>I do not offer a telephone number. For quick, direct contact, use email or GitHub Issues; I answer on the same channel. Posts in GitHub Issues are public, so do not put personal data there — use email for that.</p>

        <h2>Responsible for journalistic and editorial content</h2>
        <p>Under § 18(2) MStV:<br />${OPERATOR}</p>

        <h2>Liability for content</h2>
        <p>
          As a service provider I am responsible for my own content on these pages under § 7(1) DDG and the
          general laws. Under §§ 8 to 10 DDG I am not obliged to monitor transmitted or stored third-party
          information or to investigate circumstances that point to illegal activity. Obligations to remove
          or block the use of information under the general laws remain unaffected. Liability is possible
          only from the time I learn of a specific infringement; when I do, I remove the content promptly.
        </p>

        <h2>Liability for links</h2>
        <p>
          These pages link to external websites of third parties (for example GitHub) whose content I do
          not control. I cannot accept responsibility for it. The respective provider is always responsible
          for the linked pages. No infringements were apparent when the links were set.
        </p>

        <h2>Copyright, license and trademarks</h2>
        <p>
          The content I created on these pages is subject to German copyright law. The Mokun software is
          licensed under the <a href="https://github.com/mokun-app/mokun/blob/main/LICENSE" rel="noopener noreferrer">Apache License 2.0</a>.
          Names and logos of model providers and services are trademarks of their owners and are used only
          to name the services that Mokun supports. The design templates shown in the examples come from the
          OpenDesign project (Apache-2.0).
        </p>`
    },

    privacy: {
      title: "Privacy policy (website)",
      date: "December 22, 2026",
      heading: "Privacy policy for the website",
      description:
        "Privacy policy for mokun.app under Art. 13 GDPR: hosting on GitHub Pages, contact by email, no cookies, no tracking.",
      body: `
        <p>
          This policy covers the website <strong>mokun.app</strong>. The apps themselves are covered by the
          <a href="app-privacy.html">app privacy policy</a>, and the browser extension by the
          <a href="extension-privacy.html">extension privacy policy</a>. The
          <a href="de/datenschutz.html" hreflang="de" lang="de">German version</a> is the legally binding one.
        </p>

        <h2>1. Controller</h2>
        <p>${OPERATOR}<br />Email: <a href="mailto:hello@mokun.app">hello@mokun.app</a></p>
        <p>I have not appointed a data protection officer; I am not required to.</p>

        <h2>2. In short</h2>
        <ul>
          <li>The website sets no cookies, has no accounts and embeds no analytics, advertising or social-media services.</li>
          <li>Fonts, images and scripts come from the same domain. The only request to another server is the lookup of the latest version at GitHub in the download section (section 4).</li>
          <li>I get in touch with you only if you write to me.</li>
        </ul>

        <h2>3. Hosting on GitHub Pages</h2>
        <p>
          The website is served by <strong>GitHub Pages</strong>, a service of GitHub Inc., 88 Colin P. Kelly
          Jr. Street, San Francisco, CA 94107, USA. When you open a page, GitHub processes the connection
          data that is technically necessary, in particular your IP address, date and time, the requested
          address, the amount of data transferred and browser and operating-system details (user agent);
          GitHub uses providers of its own for this, such as a content delivery network. I do not receive
          these server logs and cannot identify visitors from them.
        </p>
        <p>
          The legal basis is Art.&nbsp;6(1)(f) GDPR: my legitimate interest is to provide the website
          securely and reliably without a server of my own. GitHub decides how long it keeps the data; see
          <a href="https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement" rel="noopener noreferrer">GitHub’s privacy statement</a>.
        </p>
        <p>
          <strong>Transfer to the USA.</strong> GitHub also processes data in the USA. In its privacy
          statement GitHub says it takes part in the EU-US Data Privacy Framework, for which the European
          Commission has adopted an adequacy decision (Implementing Decision (EU) 2023/1795), and that it
          additionally relies on the EU standard contractual clauses. I have not checked the participation
          myself in the US Department of Commerce’s register.
        </p>

        <h2>4. Download section: lookup at GitHub</h2>
        <p>
          When the home page loads, your browser asks GitHub’s public interface
          (<code>api.github.com</code>) for the latest program version and then shows the download that
          fits your operating system. As with the page request, GitHub receives your IP address and the
          usual connection data. Only your browser knows which operating system you use; that is not
          transmitted. Legal basis: Art.&nbsp;6(1)(f) GDPR (interest in a download that fits your system).
          The answer is kept in your browser’s session storage until you close the tab (see section 5).
        </p>
        <p>
          When you click a download or a link to GitHub you leave this website; GitHub’s privacy statement
          applies from then on. The same holds for the link to the Chrome Web Store, where Google’s privacy
          policy applies, and for a link to Apple’s App Store once it is offered.
        </p>

        <h2>5. Storage in your browser (§ 25 TDDDG)</h2>
        <p>The website sets no cookies. It uses two entries in your browser, each only for a function that you trigger yourself:</p>
        <ul>
          <li><code>mokun-theme</code> in local storage: your choice of light or dark design when you use the switch. It stays on your device.</li>
          <li><code>mokun-release:…</code> in session storage: GitHub’s answer from section 4, until you close the tab.</li>
        </ul>
        <p>
          Both are strictly necessary to provide a service you expressly asked for (§ 25(2) no. 2 TDDDG), so
          no consent is needed. You can delete them in your browser’s settings.
        </p>

        <h2>6. Domain and DNS at Cloudflare</h2>
        <p>
          The domain mokun.app is managed at <strong>Cloudflare, Inc.</strong> (101 Townsend St, San
          Francisco, CA 94107, USA). Cloudflare answers the DNS queries for the domain (name resolution);
          the website’s traffic does not pass through Cloudflare but goes straight to GitHub Pages. During
          name resolution Cloudflare may log queries that your DNS resolver makes. Legal basis:
          Art.&nbsp;6(1)(f) GDPR (the domain must be reachable). Cloudflare says it takes part in the EU-US
          Data Privacy Framework.
        </p>

        <h2>7. Contact by email</h2>
        <p>
          The mailbox hello@mokun.app is hosted by <strong>Proton AG</strong> (Route de la Galaise 32, 1228
          Plan-les-Ouates, Switzerland), which processes your message and its metadata (sender, recipient,
          subject, time, content) for me. For Switzerland, the EU Commission has issued an adequacy decision. I use what you share with me
          (email address, name, content) only to answer your request.
        </p>
        <p>
          The legal basis is Art.&nbsp;6(1)(b) GDPR if the request concerns a contract or steps before one,
          otherwise (f) (my interest in answering requests). I delete the message once your request has been
          resolved and no statutory retention duty applies. Standard email is not end-to-end encrypted;
          do not send confidential data if you are not comfortable with that.
        </p>

        <h2>8. GitHub Issues</h2>
        <p>
          What you write in the project’s GitHub Issues is public and held by GitHub; GitHub’s privacy
          statement applies and GitHub is responsible for that processing. I see your GitHub name and posts
          like any other visitor. If you want a post removed, write to me.
        </p>

        <h2>9. Obligation to provide data, automated decisions</h2>
        <p>
          You do not have to give me any data to use the website; the technically necessary connection data
          from section 3 does arise when a page is requested. There is no automated decision-making and no
          profiling.
        </p>
${RIGHTS}

        <h2>Changes</h2>
        <p>I update this policy when the website, the hosting, or the law changes. The version published here applies; the date is at the top.</p>`
    },

    app: {
      title: "Privacy policy (app)",
      date: "December 24, 2026",
      heading: "Privacy policy for the Mokun apps",
      description:
        "Privacy policy for Mokun on macOS, Windows, and Linux and the iPhone app Mokun Companion: what stays on your device and where connections go.",
      body: `
        <p>
          This policy covers <strong>Mokun</strong> on macOS, Windows, and Linux and the iPhone app
          <strong>Mokun Companion</strong>. The browser extension has its own
          <a href="extension-privacy.html">policy</a>, and so does the website
          (<a href="privacy.html">website privacy</a>). Mokun is free software (Apache 2.0); the source code,
          from which every statement below can be checked, is on
          <a href="https://github.com/mokun-app/mokun" rel="noopener noreferrer">GitHub</a>. The
          <a href="de/app-datenschutz.html" hreflang="de" lang="de">German version</a> is the legally binding one.
        </p>

        <h2>1. Controller and short version</h2>
        <p>${OPERATOR}<br />Email: <a href="mailto:hello@mokun.app">hello@mokun.app</a></p>
        <ul>
          <li><strong>I run no server on which Mokun collects your data.</strong> There is no account, no sign-in with me, no usage statistics, no crash reports, no advertising and no tracking. I receive data from the app only if you report an answer to me (section 5.1).</li>
          <li>Your chats, files, memories and settings are stored on your device.</li>
          <li>
            Mokun connects to other servers only when you use a feature that needs it: a language
            model from a provider you set up, web search, a connector you switch on, or a download.
            On the Mac and on Windows it also looks for updates by itself (section 4.8). Section 4
            lists every such connection. Those third parties receive data that I do not control;
            each is responsible for its own processing.
          </li>
          <li>With a local model (LM Studio, Ollama, llama.cpp) on your own computer, the content of your chats does not leave the device.</li>
        </ul>

        <h2>2. What stays on your device</h2>
        <p>Mokun stores, in its data folder and in the project folders you open:</p>
        <ul>
          <li>chats and history, memories (a SQLite database), the search index and vector data of the knowledge base, artifacts, settings, logs and checkpoints that let you rewind changes;</li>
          <li>API keys and sign-in credentials in your system’s credential store (the macOS Keychain, or the credential or secret store of Windows and Linux), not in plain text in the settings;</li>
          <li>backups, which are files you create yourself (Settings, Backup), optionally password-protected. There is no cloud sync.</li>
        </ul>
        <p>
          The data folder is <code>~/Library/Application Support/mokun</code> on macOS,
          <code>%APPDATA%\mokun</code> on Windows and <code>~/.config/mokun</code> on Linux; Mokun also
          keeps technical files (such as runtime identifiers) under <code>~/.mokun</code>. On the desktop,
          speech recognition and speech output run on the device with bundled models. The models for
          search, text recognition and speech are part of the program and are not downloaded later.
        </p>

        <h2>3. Permissions</h2>
        <p>
          Mokun works in the folders you open or allow and, if you set it so, asks before changes and
          commands. Commands run in the operating system’s sandbox, by default without network access. The
          operating system asks you separately for access to the microphone, files or folders.
        </p>

        <h2>4. Connections Mokun makes</h2>
        <p>Mokun makes no connection that is not in this list.</p>

        <h3>4.1 Language-model providers you set up</h3>
        <p>
          You choose which model answers. With a cloud provider (for example OpenRouter, Anthropic, OpenAI,
          Azure OpenAI, Google Gemini, DeepSeek, Mistral, xAI, Groq, Together, Fireworks, Cerebras,
          SambaNova, DeepInfra, Novita, Nebius, Moonshot, Z.AI, Alibaba DashScope, MiniMax, OpenCode Go or a
          custom endpoint), Mokun sends that provider’s servers what it needs to generate an answer: your messages,
          instructions, excerpts of files the assistant reads, images, and tool results, plus your API key.
          How the provider uses and stores the data is set out in its own privacy policy. Signing in with a
          ChatGPT subscription goes through <code>auth.openai.com</code>; the credentials stay on your
          device. A local server (LM Studio, Ollama, llama.cpp) is called at the address you enter; Mokun
          also looks for running local servers on your computer by itself. If you enter the address of a
          remote machine, the data goes there.
        </p>
        <p>
          The provider “Mokun” runs a model on your computer with the llama.cpp program that comes
          with the app. Your messages and files do not leave the computer for that.
        </p>

        <h3>4.2 Model catalogs</h3>
        <p>
          To know a model’s context window and abilities, Mokun downloads the public catalog
          <code>models.dev</code> (for cloud providers) and, for a model name it does not know, asks the
          <code>huggingface.co</code> interface for that name. The operators see your IP address and, in the
          second case, the model name, not the content of your chats.
        </p>
        <p>
          For models that run on your computer, Mokun asks <code>huggingface.co</code> when it
          suggests a model during setup, when you open the search for models, and for the name and
          logo of the makers of the models you see. Hugging Face sees your IP address, what you type
          into that search and which models are asked for. Memory size and graphics chip of your
          computer are compared on your computer and not transmitted.
        </p>
        <p>
          If the publisher of a model asks for your agreement, you can sign in to <strong>Hugging Face</strong>
          in your browser from the desktop app; for all other models you need no account there. Mokun then
          receives your username and an access token that lets it read models you have access to. Both are
          stored encrypted on your device and go only to Hugging Face; “Sign out” deletes them. You give the
          agreement itself on the model’s page; Hugging Face then shares your name and email address with the
          publisher.
        </p>

        <h3>4.3 Web search and web pages</h3>
        <p>
          When the assistant searches the web, the search query it writes (which can contain parts of your
          conversation) goes by default to <strong>DuckDuckGo</strong>; if that fails, to
          <strong>Exa</strong> (<code>mcp.exa.ai</code>). If you entered a Brave key or a SearXNG server, it
          goes there. Image search uses DuckDuckGo or Brave. When the assistant opens a web page, Mokun
          loads it from the server that owns it; only public addresses, never your local network. The
          built-in browser loads the pages you open there and, on first use and then every few days, fetches
          ad-blocking filter lists (uBlock Origin) from <code>raw.githubusercontent.com</code>,
          <code>ublockorigin.github.io</code>, <code>ublockorigin.pages.dev</code> and
          <code>cdn.jsdelivr.net</code>.
        </p>

        <h3>4.4 Connectors (MCP)</h3>
        <p>
          Connectors to services such as Google Drive or Notion are off until you switch them on and sign in
          to the service. Then the assistant’s requests go to that service and fall under its terms.
        </p>

        <h3>4.5 Places and maps</h3>
        <p>
          When the assistant shows places on a map, Mokun on the Mac uses Apple’s map service (MapKit). On
          Windows and Linux it asks <code>nominatim.openstreetmap.org</code> (OpenStreetMap) for the
          coordinates and loads map tiles from <code>tiles.openfreemap.org</code>; the coordinate lookup can
          be switched off in the settings.
        </p>

        <h3>4.6 Pages the assistant creates</h3>
        <p>
          HTML pages and previews that the assistant writes may load scripts, styles and fonts only from
          <code>cdn.jsdelivr.net</code>, <code>cdnjs.cloudflare.com</code>, <code>unpkg.com</code>,
          <code>esm.sh</code> and Google Fonts (<code>fonts.googleapis.com</code>,
          <code>fonts.gstatic.com</code>); images and other outbound requests are blocked. When you open
          such a page, that provider sees your IP address.
        </p>

        <h3>4.7 Component downloads</h3>
        <ul>
          <li>
            Models that run on your computer: only when you start the download, from
            <code>huggingface.co</code> and the servers it refers to, checked against the checksum
            published there.
          </li>
          <li>Office pack (LibreOffice), to display and convert Office files: only if you agree after the app has shown its size, from <code>download.documentfoundation.org</code>, checked against a pinned checksum.</li>
          <li>A component for reading web pages: on first web access, in the background, from <code>github.com</code> (a release file, also checked against a checksum).</li>
          <li>Packages, when the assistant runs commands such as <code>npm</code> or <code>pip</code> in the sandbox: from the usual package sources (for example <code>registry.npmjs.org</code>, <code>pypi.org</code>, <code>github.com</code>), through a local filter that admits only those sources.</li>
          <li>Language servers for programming languages (LSP): only when you trigger the install in the settings, with <code>npm</code> from <code>registry.npmjs.org</code>.</li>
        </ul>

        <h3>4.8 Updates</h3>
        <p>
          On the Mac and on Windows, Mokun looks for new versions by itself. The files are on GitHub
          (<code>github.com</code>), which sees your IP address and the time. Every update is
          checked against a key built into Mokun before it is installed.
        </p>
        <ul>
          <li>
            <strong>Mac:</strong> once a day (<code>appcast.xml</code>). The request names the
            version of Mokun. Mokun asks you before it installs an update. You can turn the search
            off under Settings → General with “Check for updates automatically”; to look yourself,
            choose “Check for Updates…” in the app menu.
          </li>
          <li>
            <strong>Windows</strong>, when Mokun was installed with “Mokun Setup”: 45 seconds after
            start and every six hours after that. The requested file names your processor architecture,
            not your version. Mokun downloads only the parts that changed.
          </li>
          <li>
            <strong>Linux:</strong> Mokun does not look for updates. You download new versions from
            the website or from GitHub.
          </li>
        </ul>

        <h3>4.9 Diagnostics</h3>
        <p>
          Mokun sends no telemetry. Only if you yourself set an OTLP endpoint in the program’s environment
          (a developer feature) does it export trace data to that address.
        </p>

        <h2>5. The iPhone app Mokun Companion</h2>
        <p>
          The iPhone app is a remote control for Mokun on your Mac. It connects only to the Macs you paired
          with a QR code, over your Wi-Fi or, if you set it up, over Tailscale; the connection is secured by
          TLS with a pinned certificate. There is no Mokun server in between. Chats run on the Mac; the
          text, photos, camera images and files you attach on the iPhone go to your Mac and from there, as in
          section 4, to the model you chose there.
        </p>
        <ul>
          <li><strong>Stored on the iPhone:</strong> pairing tokens in the iOS Keychain; the addresses and certificate fingerprints of your Macs in the app’s settings; a read-only cache of projects and opened chats so you can see them when the Mac cannot be reached.</li>
          <li><strong>Camera:</strong> only to scan the pairing QR code and, if you choose, for attachments.</li>
          <li><strong>Local network:</strong> to reach your Mac.</li>
          <li><strong>Microphone and speech recognition:</strong> for dictation and talking with Mokun. Apple’s speech recognition does the recognizing. If your iPhone supports on-device recognition, the recording does not leave the device; otherwise Apple processes it under its own terms. The recognized text goes to your Mac.</li>
          <li><strong>Share extension:</strong> hands text and links you share to a chat.</li>
        </ul>
        <p>
          The app does not track you and shares no data for advertising. Tailscale is optional and not part
          of Mokun; its own terms apply.
        </p>

        <h3>5.1 Reporting an answer (Android app)</h3>
        <p>
          In the Android app you can report an answer that is dangerous, offensive, or misleading. Only when
          you press Send does the app transmit: the reason you chose, your note if you write one, the name of
          the model, the app version, and your language. The text of the answer goes along only if you switch
          that on. Your name, email address, the rest of the chat, and your files are not sent.
        </p>
        <p>
          The report goes to a small service of mine at report.mokun.app, which runs on
          <strong>Cloudflare, Inc.</strong> (101 Townsend St, San Francisco, CA 94107, USA). It turns the
          report into an email to me and keeps no copy. Cloudflare processes your IP address to deliver the
          request and to limit how many reports one connection can send; the address is not part of the
          email. Cloudflare says it takes part in the EU-US Data Privacy Framework. The email is stored in my
          mailbox at Proton AG in Switzerland, for which the EU Commission has issued an adequacy decision.
        </p>
        <p>
          I use reports only to find and fix harmful behavior in Mokun and to choose which models it
          suggests. The legal basis is Art.&nbsp;6(1)(f) GDPR (my interest in an app that does no harm). I
          delete a report after 90 days at the latest. Because it names no sender, I cannot reply to it, nor
          find it again by your name; please do not write personal data into the note.
        </p>

        <h2>6. Sharing, sale, children</h2>
        <p>
          I do not sell data and do not pass data on for advertising or analytics, and I receive none beyond the reports in section 5.1.
          Mokun is not directed at children.
        </p>

        <h2>7. Retention, deletion and withdrawing</h2>
        <p>
          The data stays on your device until you delete it. To delete it, remove chats and projects in the
          app, delete the data folder from section 2, or uninstall the app and remove the folder. Remove
          keys in the settings (and in the Keychain or credential store). Disconnect paired iPhones on the Mac
          in the companion settings (one at a time or all); on the iPhone, remove a Mac in the app or
          delete the app. Switch connectors and web search off in the settings. How long the providers in
          section 4 keep data, and how to have it deleted there, is set out in their policies.
        </p>

        <h2>8. Questions and complaints</h2>
        <p>I answer questions about this policy at <a href="mailto:hello@mokun.app">hello@mokun.app</a>. Apart from the reports in section 5.1, which name no sender, I receive no data from the app, so there is nothing else that I hold for access or deletion; for data at the providers in section 4, turn to them. Responsible authority: ${AUTHORITY}.</p>

        <h2>Changes</h2>
        <p>If the places Mokun connects to change, I update this policy; the date is at the top.</p>`
    },

    extension: {
      title: "Privacy policy (browser extension)",
      heading: "Privacy policy for the Mokun browser extension",
      description:
        "Privacy policy of the Mokun extension for Chrome, Edge and Brave: what data it handles and why it talks only to the Mokun app on the same computer.",
      body: `
        <p>
          This policy covers the <strong>Mokun browser extension</strong> for Chrome, Edge and Brave. The
          Mokun desktop app is covered by the <a href="app-privacy.html">app privacy policy</a>. The
          <a href="de/erweiterung-datenschutz.html" hreflang="de" lang="de">German version</a> is the legally binding one.
        </p>

        <h2>1. Controller</h2>
        <p>${OPERATOR}<br />Email: <a href="mailto:hello@mokun.app">hello@mokun.app</a></p>

        <h2>2. What the extension does</h2>
        <p>
          When the Mokun app asks to connect, the extension shows you a page where you choose which tabs the
          app can use. After you allow it, the extension lets the app work in those tabs: it passes the
          app’s commands to the tabs and passes the page data the app asks for back to the app. To do so it
          attaches the Chrome debugger (the <code>debugger</code> permission) to the tabs you chose. That is
          its single purpose: <em>to let the Mokun desktop app work in browser tabs that you choose, in your
          own browser profile.</em>
        </p>

        <h2>3. What data it handles</h2>
        <ul>
          <li>The address, title, and icon of open tabs, to list the tabs you can share and to show what Mokun has access to.</li>
          <li>The content of the tabs you shared (page text, screenshots, cookies of the profile that the app reads through the debugger), when the app asks for it. Reading cookies is part of working in signed-in pages. The extension refuses commands that write cookies or site data, change permissions or downloads, close or crash the browser, or create, close, or switch tabs outside the shared ones.</li>
          <li>A random pairing token that the extension creates in its own storage. It is used only if you check “Let Mokun connect without asking from now on”, and works like a password for the connection. It goes to the Mokun app over the local connection, never into a web address, and “Revoke pairing” makes it useless.</li>
          <li>The icon of each tab, which Chrome supplies from its own local icon cache, so no request goes to the sites.</li>
          <li>The ids of Mokun’s tab groups, kept in <code>chrome.storage.session</code> until the browser closes.</li>
        </ul>

        <h2>4. Where the data goes</h2>
        <p>
          Only to the Mokun app on the same computer, over a WebSocket on the loopback address (127.0.0.1 or
          [::1]) that the app opens for each connection. The extension refuses any other host. It has no
          server, makes no other network request, has no analytics or advertising and loads no remote code.
        </p>
        <p>
          What the app does next, for example sending page content to the language model you chose, is
          covered by the <a href="app-privacy.html">app privacy policy</a>. With a local model nothing
          leaves the computer.
        </p>

        <h2>5. Chrome Web Store User Data Policy (Limited Use)</h2>
        <p>
          The use of data that the extension receives from Google APIs and the browser adheres to the
          <a href="https://developer.chrome.com/docs/webstore/program-policies/user-data-faq" rel="noopener noreferrer">Chrome Web Store User Data Policy</a>,
          including the Limited Use requirements. That means: the data is used only to provide the single
          purpose described above. It is not sold and not transferred to third parties, except as necessary
          for that purpose (to the local Mokun app), to comply with law, or to protect against abuse. It is
          not used for personalized advertising, not for unrelated purposes and not to determine
          creditworthiness. No human reads the data; I do not receive it at all.
        </p>

        <h2>6. Retention and control</h2>
        <p>
          The extension stores no browsing data. You can disconnect at any time on the connections page and
          revoke the pairing there. Removing the extension deletes its storage.
        </p>

        <h2>7. Sale and sharing, children</h2>
        <p>The data is not sold, not shared with third parties by the extension, not used for advertising and not used to determine creditworthiness. The extension is not directed at children.</p>

        <h2>8. Contact, complaints, changes</h2>
        <p>
          Questions: <a href="mailto:hello@mokun.app">hello@mokun.app</a>. You can complain to the
          supervisory authority: ${AUTHORITY}. I publish changes to this policy at this address with a new
          date.
        </p>`
    }
  }
};
