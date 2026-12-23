# Google Play Console — Mokun Companion for Android

Everything the Play Console asks for, ready to paste. The Android app is a companion: it works only paired with Mokun on a computer (Mac, Windows or Linux), so the review access points to the step-by-step guide on the website. The iPhone counterpart is [`APP-STORE.md`](../../ios-gui/store/APP-STORE.md); keep the two in step.

## Create app

| Field            | Value                       |
| ---------------- | --------------------------- |
| App name         | `Mokun Companion: AI agent` |
| Default language | English (United States)     |
| App or game      | App                         |
| Free or paid     | Free                        |
| Package name     | `app.mokun.companion`       |

## Main store listing

The texts are one file per field in `store/listing/<language>/`: `title.txt` (30 characters), `short_description.txt` (80), `full_description.txt` (4000), `release_notes.txt` (500). `scripts/android-boundary.test.mjs` checks the limits.

| Play language           | Folder  |
| ----------------------- | ------- |
| English (United States) | `en-US` |
| German                  | `de-DE` |
| Spanish (Spain)         | `es-ES` |
| French (France)         | `fr-FR` |
| Japanese                | `ja-JP` |
| Chinese (Simplified)    | `zh-CN` |

The images are the same for every language:

| Slot                                       | File                                           |
| ------------------------------------------ | ---------------------------------------------- |
| App icon                                   | `store/icon.png` (512 × 512)                   |
| Feature graphic                            | `store/feature-graphic.png` (1024 × 500)       |
| Phone screenshots                          | `store/screenshots/phone` (1440 × 2560, six)   |
| 7-inch, 10-inch and Chromebook screenshots | `store/screenshots/tablet` (2560 × 1440, four) |
| Preview video                              | none                                           |

`node packages/android-gui/store/store-art.mjs` renders all of these from the plain emulator captures in `store/screenshots/captures` and the website's brand art. The captures show invented chats only.

**Alt texts (140 characters each)**

| Image                   | Alt text                                                                                                |
| ----------------------- | ------------------------------------------------------------------------------------------------------- |
| Feature graphic         | `The Mokun cup sitting on a phone, next to the words Your own AI agent in your pocket.`                 |
| `phone/01-chat`         | `A chat in which Mokun drafted an e-mail telling parents that the spring concert moves to the gym.`     |
| `phone/02-approval`     | `Mokun asks whether it may run an upload command, with the buttons Deny, for this chat only and Allow.` |
| `phone/03-working`      | `Mokun compares three laptop vendors while the message field offers to steer it.`                       |
| `phone/04-table`        | `A dark chat with a table that splits an art budget of 480 euro into four items.`                       |
| `phone/05-talk`         | `Talk mode: an orange ball with two eyes is listening.`                                                 |
| `phone/06-chats`        | `The list of chats from the paired computer, one of them waiting for an answer.`                        |
| `tablet/01-chat`        | `On a tablet, the chat list on the left and an e-mail draft in the open chat on the right.`             |
| `tablet/02-approval`    | `On a tablet, Mokun asks whether it may run an upload command.`                                         |
| `tablet/03-spreadsheet` | `On a tablet, Mokun compares three vendors and hands over a spreadsheet.`                               |
| `tablet/04-table`       | `On a tablet, a chat with a table that splits an art budget into four items.`                           |

## Store settings

| Field              | Value               |
| ------------------ | ------------------- |
| Category           | Productivity        |
| Contact e-mail     | `hello@mokun.app`   |
| Website            | `https://mokun.app` |
| Phone              | leave empty         |
| External marketing | on                  |

Countries: all that Play offers except China mainland, as for the iPhone app.

## App content

| Declaration        | Answer                                                   |
| ------------------ | -------------------------------------------------------- |
| Privacy policy     | `https://mokun.app/app-privacy.html`                     |
| Ads                | No                                                       |
| Target audience    | 18 and over; not designed to appeal to children          |
| News app           | No                                                       |
| Health features    | None                                                     |
| Financial features | None                                                     |
| Government app     | No                                                       |
| Advertising ID     | Not used                                                 |
| Generative AI      | Yes: a text chat with a language model the user connects |

### Sign-in details

Choose that parts of the app are restricted, and add one set of instructions named `Pairing with a computer`. User name and password stay empty. The test key goes only here: give it a credit limit and delete it after the review.

```text
No account exists. The app is a companion to the free Mokun app on a computer and shows nothing until the two are paired.

Step-by-step guide (about 10 minutes): https://mokun.app/play-review.html

Test key for the model (step 2 of the guide): <PASTE TEST KEY HERE>
Provider: OpenRouter. Model: deepseek/deepseek-v4.1-flash
```

### Content rating

Category: all other app types. An AI chat can touch any topic when asked, so answer as for the iPhone app (rated 16+ there):

| Question                                                        | Answer                                                          |
| --------------------------------------------------------------- | --------------------------------------------------------------- |
| Violence, fear, sexuality, language, drugs or gambling built in | No                                                              |
| Content generated by AI, or not part of the app download        | Yes: answers of a model the user connects; they can be reported |
| Users interact or exchange content with other users             | No                                                              |
| Shares the user's location with others                          | No                                                              |
| Digital purchases                                               | No                                                              |
| Web browser or search engine                                    | Yes: a view of the browser on the user's own computer           |

### Data safety

| Question                                          | Answer                                                                                                                |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Does the app collect or share required user data? | Yes, collects; does not share                                                                                         |
| Is all collected data encrypted in transit?       | Yes                                                                                                                   |
| Account creation                                  | The app does not allow users to create an account                                                                     |
| Can users request deletion?                       | No: a report names no sender. Reports are deleted after 90 days at the latest; pick that answer if the form offers it |

The only data that reaches the developer is a reported answer, sent when the person presses Send:

| Data type                                   | What it is                                                                       | Collected | Shared | Ephemeral | Required | Purpose                                    |
| ------------------------------------------- | -------------------------------------------------------------------------------- | --------- | ------ | --------- | -------- | ------------------------------------------ |
| App activity → Other user-generated content | reason, optional note, optional text of the answer, model, app version, language | Yes       | No     | No        | Optional | Fraud prevention, security, and compliance |

Why nothing else is declared: chats, photos, files and dictated text travel only between the phone and the user's own computer, encrypted, over a connection pinned to that computer, and nobody in between can read them. Speech is recognized on the device. There are no accounts, analytics, crash reporters, ads or SDKs that send data. Cloudflare receives the report as a service provider. The fields are those of `contracts/answer-report.json`; a new one changes this table, the sheet in the app and the privacy policy.

### Foreground service

| Field    | Value                                                                     |
| -------- | ------------------------------------------------------------------------- |
| Type     | `FOREGROUND_SERVICE_CONNECTED_DEVICE`                                     |
| Use case | Continuous Data Transfer to an External Device                            |
| Video    | `store/foreground-service.mp4`, uploaded to YouTube as unlisted, its link |

**Description**

```text
The app is a remote control for Mokun on the user's own computer. The user pairs the two once and then sends a message from the phone; the computer works on it and streams the answer back over the local network. While such an answer is being made and the user leaves the app, the service keeps the network connection to the paired computer open and shows an ongoing notification. It starts only after the user's own message and stops by itself as soon as the answer is ready.
```

**Impact if the task is deferred or interrupted**

```text
The connection to the computer is lost. The user does not learn that the answer is ready, and a question or an approval the computer is waiting for never reaches them, so the work on the computer stands still until they open the app again.
```

The video shows pairing, a message, leaving the app, the ongoing notification, the finished answer and the tap back into the chat.

### Permissions

None of them needs its own declaration form. If a reviewer asks:

| Permission         | Why                                                                       |
| ------------------ | ------------------------------------------------------------------------- |
| Camera             | Scans the pairing code on the computer; takes a photo to attach to a chat |
| Microphone         | Dictation and talk mode, recognized on the device                         |
| Notifications      | Says that an answer is ready or that the computer needs a decision        |
| Local network      | Reaches the paired computer                                               |
| Foreground service | Keeps that connection while an answer is being made                       |

## Speech models

The read-aloud voice runs on Supertonic 3 (BigScience OpenRAIL-M) and Kokoro (Apache-2.0). Play has no field for a custom license agreement, so the terms are in the app: talk mode asks for them before its first use, and they stay readable under Settings → Voice → Terms for bundled models.

## Release

Play serves the app bundle signed with the key set up under App integrity. A personal developer account first needs a closed test: at least 12 testers who stay opted in for 14 days in a row, then the application for production access.

**Feedback channel for testers**: `hello@mokun.app`

**Message to testers**

```text
Mokun Companion is the phone side of Mokun, an open-source AI agent that runs on your own computer. You need Mokun on a Mac (Apple silicon, macOS 26), Windows 10 or 11, or Linux PC: https://mokun.app

1. Join with the Google account your phone uses: <OPT-IN LINK>
2. Install the app from Google Play and pair it: on the computer, Settings > Companion app.
3. Please stay in the test for at least 14 days, and use the app now and then.

What helps most: does pairing work, do notifications arrive, does anything look wrong on your phone? Write to hello@mokun.app.
```
