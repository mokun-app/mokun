# App Store Connect — Mokun for iPhone

Everything App Store Connect asks for, ready to paste. The iPhone app is a companion: it works only
paired with Mokun on a computer (Mac, Windows or Linux), so the review notes point to the step-by-step guide on the website.

## New app

| Field            | Value                                            |
| ---------------- | ------------------------------------------------ |
| Platform         | iOS                                              |
| Name             | `Mokun` (if taken: `Mokun – AI agent companion`) |
| Primary language | English (U.S.)                                   |
| Bundle ID        | `app.mokun.companion`                            |
| SKU              | `mokun-companion`                                |
| User access      | Full access                                      |

## App Information

| Field             | Value                                                      |
| ----------------- | ---------------------------------------------------------- |
| Subtitle (30)     | `Your AI agent, anywhere`                                  |
| Category          | Primary: Productivity · Secondary: Developer Tools         |
| Content rights    | Does not contain, show or access third-party content       |
| License Agreement | Custom, text under [License Agreement](#license-agreement) |

## Pricing and Availability

Free, all countries and regions except China mainland, which asks AI apps for a security assessment
and an AIGC filing. Not offered for Apple silicon Macs: the Mac has its own app.

## App Privacy

| Field              | Value                                         |
| ------------------ | --------------------------------------------- |
| Privacy Policy URL | `https://mokun.app/app-privacy.html`          |
| Data collection    | **No, we do not collect data from this app.** |

Why that is true: the app talks only to the user's own Mac, over HTTPS pinned to that Mac's
certificate. Nothing reaches a server of ours; there are no accounts, analytics, ads or tracking
(`PrivacyInfo.xcprivacy` declares no collected data and no tracking). What the Mac then sends to a
model provider the user picked is the Mac app's behavior, under the same privacy policy.

## Export compliance

The app uses only the encryption built into iOS (HTTPS/TLS through `URLSession`, certificate
pinning). `Info.plist` sets `ITSAppUsesNonExemptEncryption` to `NO`, so App Store Connect does not
ask per build.

## Age rating

Answered 2026-12: 16+. Unrestricted Web Access is **Yes**, because the browser view has an address
bar that opens any page on the Mac's browser. An AI chat can touch any topic when asked, so
profanity, horror, alcohol and drug references, medical information, mature themes, cartoon violence
and weapons are Infrequent; sexual content, realistic violence, gambling, contests and loot boxes are
None or No. No parental controls, age assurance, user-to-user chat, location sharing or ads.

## Version — store page

The version has to equal the build's (`MARKETING_VERSION`).

**Promotional text (170)**

```text
Take Mokun with you. Continue your chats, follow a coding job and answer its questions from your iPhone, while your computer and your own model do the work.
```

**Description**

```text
Mokun is an open-source AI agent that runs on your own computer, built for local models in LM Studio, Ollama or llama.cpp and just as happy with Claude, GPT or Gemini. This app is its iPhone companion: it connects to Mokun on your Mac, Windows or Linux computer and lets you work with it from anywhere in your home, or on the road over Tailscale.

The work stays on your computer. The phone shows your chats, sends your messages and streams the answers as they come in.

• Continue any chat from your computer, or start a new one from the phone.
• Follow a coding job: see the steps, the files it changed and the checks it ran.
• Answer the agent's questions and approve or deny its actions when it asks.
• Dictate, or talk with Mokun out loud, hands-free.
• Share text, links, photos and files from other apps straight into a chat.
• Open what Mokun made — documents, pages, slides — and share them on.
• Watch the agent work in its browser on your computer.

Private by design
The app connects only to your own computer, over an encrypted connection pinned to it when you pair. There are no accounts, no analytics and no tracking, and nothing passes through our servers.

What you need
• Mokun on a Mac with Apple silicon and macOS 26, a Windows 10 or 11 PC, or a Linux PC (free, from mokun.app).
• A model: a local one in LM Studio, Ollama or llama.cpp, or a key for a cloud provider.
• Pair once: Mokun on your computer shows a QR code, the app scans it.

Mokun is free and open source under the Apache 2.0 license.
```

**Keywords (100)** — no other products' names (App Review guideline 2.3.7)

```text
ai agent,local ai,llm,chatbot,assistant,offline,mac,coding,voice,dictation,automation,open source
```

| Field          | Value                                                                                                                                |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Support URL    | `https://mokun.app`                                                                                                                  |
| Marketing URL  | `https://mokun.app`                                                                                                                  |
| Copyright      | `2026 Nikias Herzhauser`                                                                                                             |
| Header         | `store/header.png` (5244 × 2950)                                                                                                     |
| Search results | `store/search-results.png` (3840 × 2560)                                                                                             |
| Screenshots    | required: `store/screenshots/6.3-inch` (1206 × 2622); optional: `6.9-inch` (1320 × 2868), both under View All Sizes in Media Manager |

`node packages/ios-gui/store/store-art.mjs` renders all of these from the plain simulator captures in
`store/screenshots/captures` and the website's brand art.

## App Review Information

| Field            | Value                                                    |
| ---------------- | -------------------------------------------------------- |
| Sign-in required | No                                                       |
| Contact          | name, phone, `hello@mokun.app`                           |
| Attachment       | optional: a short screen recording of pairing and a chat |

**Notes** (the OpenRouter test key goes only here; give it a credit limit and delete it after the
review):

```text
Mokun for iPhone is a companion to the free Mokun app on a computer (macOS, Windows or Linux; these steps use a Mac). The computer does the work; the phone shows and continues its chats. No account is needed anywhere.

Step-by-step test guide (about 10 minutes): https://mokun.app/app-review.html

In short:
1. Install Mokun on a Mac with Apple silicon (macOS 26) from https://github.com/mokun-app/mokun/releases/latest
2. In the Mac's first-start setup, on "Choose who does the thinking", click "Add key" next to OpenRouter, paste the test key below, click "Fetch models", tick deepseek/deepseek-v4.1-flash and save.
   Test key: <PASTE TEST KEY HERE>
3. On the Mac: Settings > Companion app ("iOS Companion" up to version 1.6) > turn on "Allow companion app" ("Allow iOS companion") and "Allow connections from other devices". A pairing QR code appears.
4. On the iPhone (same Wi-Fi): tap + (Add computer) > Scan pairing QR, allow camera and local network, tap Pair.
5. Open a chat, send a message, try dictation.

Permissions: camera (scan the pairing QR), local network (reach the Mac), microphone and speech recognition (dictation and talk mode).

The read-aloud voice runs on bundled speech models; their licence terms are in the License Agreement and in the app under Settings > Voice > Terms for bundled models.

Questions: hello@mokun.app
```

## License Agreement

App Store Connect → App Information → License Agreement → Edit → custom text:

```text
MOKUN FOR IPHONE — LICENSE AGREEMENT

1. Apple's Standard License Agreement applies. Your use of this app is governed by Apple's Licensed Application End User License Agreement (https://www.apple.com/legal/internet-services/itunes/dev/stdeula/), which is incorporated into this agreement, together with the additional terms below. Where they differ, the additional terms apply to the bundled speech models.

2. Open-source software. Mokun is open-source software under the Apache License 2.0. It is provided "as is", without warranties or conditions of any kind; see the license and the third-party notices in the app.

3. Bundled speech models. The app's synthetic voice runs on speech models that ship with or are downloaded into the app: Supertonic 3 (BigScience OpenRAIL-M license) and Kokoro (Apache-2.0). By using read-aloud or talk mode you agree not to use the models, or what they speak:
(a) in any way that violates a law or regulation;
(b) to exploit or harm minors, or to try to;
(c) to create or spread false information meant to harm others;
(d) to create or spread personal data that can be used to harm a person;
(e) to present speech or text as human-made: say it is machine-generated wherever it is shared or published;
(f) to defame, disparage or harass others;
(g) to impersonate others, for example with deepfakes, without their consent;
(h) for fully automated decisions that adversely affect a person's legal rights or create a binding obligation;
(i) to discriminate against or harm people or groups because of their online or offline social behavior or their known or predicted personal characteristics;
(j) to exploit the vulnerabilities of a group of people, based on age or social, physical or mental characteristics, in a way that is likely to cause harm;
(k) to discriminate against people or groups because of legally protected characteristics;
(l) to give medical advice or interpret medical results;
(m) in the administration of justice, law enforcement, immigration or asylum processes, for example to predict that someone will commit fraud or a crime.

4. The full texts of these licenses are in the app's open-source license notices.
```

The restrictions are those of `packages/runtime/src/agent/presentation/display-catalog/speech-terms-en.ts`
(Attachment A of the OpenRAIL-M licence); keep both in step. Have someone with legal background read
section 1–3 once.

## Upload a build

`packages/ios-gui/scripts/app-store-upload.sh` archives, checks and uploads; it does not submit.
