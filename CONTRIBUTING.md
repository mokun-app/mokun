# Contributing to Mokun

Thanks for taking an interest. Mokun is an AI workspace built for local models: a Node.js runtime with a native macOS app, an iPhone Companion, and a Tauri client for Linux and Windows. Product docs start at [`docs/Home.md`](docs/Home.md).

By taking part you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## Ways to help

| You want to…                          | Go to                                                                                                                              |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Ask a question or share a setup       | [Discussions](https://github.com/mokun-app/mokun/discussions)                                                                      |
| Report a bug or a failed install      | [New issue](https://github.com/mokun-app/mokun/issues/new/choose) — the form asks for what we need                                 |
| Suggest a feature                     | [Ideas](https://github.com/mokun-app/mokun/discussions/categories/ideas) to talk it through, a feature request once it is concrete |
| Report a security problem             | **privately**, see [SECURITY.md](SECURITY.md) — never in a public issue                                                            |
| Fix a bug, improve docs, translate UI | a pull request — read on                                                                                                           |

Reports that say which model, which provider and which hardware were involved are the most useful: Mokun behaves very differently on a 4B local model than on a hosted one.

## Before you start a pull request

- **Small fixes** (typos, docs, an obvious bug with a test): just open the PR.
- **Anything larger** — a new tool, a new setting, a change to the agent loop, a new dependency, a UI redesign: open an issue or an Ideas discussion first. Mokun has strong design rules (below), and agreeing on the approach saves you a rewrite.
- Look for issues labeled [`good first issue`](https://github.com/mokun-app/mokun/labels/good%20first%20issue) or [`help wanted`](https://github.com/mokun-app/mokun/labels/help%20wanted) if you want a starting point.

## Development setup

What you need depends on the part you work on:

| Part                                      | Needs                                                                                    |
| ----------------------------------------- | ---------------------------------------------------------------------------------------- |
| Runtime, CLI, docs (any OS)               | Node.js — exactly the release in [`.nvmrc`](.nvmrc) (`nvm install` picks it up), ripgrep |
| macOS app, iPhone Companion               | macOS Tahoe 26+ on Apple Silicon, Xcode 26+, `ast-grep` for the app bundle               |
| Linux / Windows client (`apps/tauri-gui`) | a Rust toolchain, plus WebKitGTK build dependencies on Linux                             |
| Browser extension                         | Node.js only                                                                             |

```bash
git clone https://github.com/mokun-app/mokun.git
cd mokun
npm install
npm run build
```

Running each client, the package build order and the Swift and Tauri details are in [Development](docs/Development.md). Do **not** interrupt `npm ci` inside `scripts/bundle-runtime.sh`.

## Design rules

Read [AGENTS.md](AGENTS.md) before changing the runtime. It is written for humans and coding agents alike, and it is the rulebook reviewers apply. The short version:

- **Mechanisms, not patches.** If a bug has the same shape as an earlier one, extend the owner of that class of problem instead of adding another special case. [`docs/Code-Map.md`](docs/Code-Map.md) says which module owns what.
- **Business logic lives in `packages/runtime`.** Every client (Swift, iOS, Tauri) is presentation and API client only.
- **One harness for every language.** No word lists of English (or German, or any language) in decisions — see AGENTS.md for what to use instead.
- **Small files and functions** (≤ 400 lines per module, ≤ 80 per function as a target).
- **Visible UI** follows [`docs/GUI-Design-Rules.md`](docs/GUI-Design-Rules.md); the Mac app is the model the Linux / Windows client follows.
- Subfolders carry their own `AGENTS.md` (tools, orchestrator, Swift GUI, …); read the one for the folder you edit.

## Tests and checks

Before you push, run:

```bash
npm run verify:ci
```

It runs what CI fails on — typecheck, lint, format, the repo-wide ratchet tests and the tests related to your change — in a few minutes instead of CI's ~45. Format your changed files with `npx prettier --write <files>`.

Add or change tests along with the code: pure functions and policy modules always get them. A test calls the real code with realistic inputs and asserts on its output.

For client changes also build the client you touched: Xcode for `packages/swift-gui` and `packages/ios-gui`; `npm run tauri:typecheck && npm run tauri:test` for the Tauri client (`tauri:native:check`, `tauri:native:lint`, `tauri:native:test` for `src-tauri/`); `npm run ext:typecheck && npm run ext:test` for the browser extension.

### No personal data in the repository

Test fixtures, screenshots, docs examples and replay traces use **invented** content: made-up names, paths, e-mail addresses on `example.com`, documents and conversations. Never paste excerpts of real chats, logs, memories or your own files — not even "anonymized" ones. Whatever lands in git history stays there. A ratchet catches e-mail addresses and home folders; names and prose are on you.

Never commit secrets, `.env` files or API keys. Keys belong in the OS keychain, set through the app.

## Commits and pull requests

- **One concern per pull request.** A Settings tweak and a harness change are two PRs.
- **Commit messages** are in English: a subject of at most 72 characters that names the area and says what changed in the imperative (`kv: write steer notes append-only into history`), then a short body with the why and what you checked. Use the same style for the PR title.
- A change to a public contract, setting or schema updates the matching docs, or says `docs: n/a` with a one-line reason in the PR description.
- Visible UI changes come with screenshots (light and dark mode), made with invented data.
- Keep the PR description honest about what you did **not** test, for example "built on Linux only, Mac app untested".

### Sign your commits (DCO)

Mokun uses the [Developer Certificate of Origin](https://developercertificate.org/) instead of a CLA. By signing off you state that you wrote the change or have the right to submit it under the project's license. Add the sign-off with `-s`:

```bash
git commit -s -m "docs: fix the Ollama base URL in the quick start"
```

This appends `Signed-off-by: Your Name <you@example.com>` with your Git name and e-mail; the e-mail must match the commit author. A check on every pull request looks for it. Forgot it? `git commit --amend -s` for the last commit, or `git rebase --signoff main` for all of them, then force-push your branch.

### AI-assisted contributions

You are welcome to use coding agents — Mokun is one, and AGENTS.md exists so they follow the rules. You stay the author: read and understand every line, run the checks yourself, and say in the PR description which tool you used and for what. Pull requests that look generated and unreviewed (failing checks, invented APIs, unrelated churn) get closed.

### Review

Mokun is maintained by a very small team, so a review can take a few days. CI has to be green before a review starts. Expect questions about which owner you extended and why; that is the design rule above at work, not a judgment of your code.

## Translations

UI strings live in String Catalogs (Mac, iPhone), the Tauri sections and the runtime display catalog. Each language has a glossary in `contracts/l10n-glossary/` that fixes the key terms. [Localization](docs/Localization.md) explains how to fix a translation or add a language.

## License and trademarks

Mokun is licensed under [Apache-2.0](LICENSE). Contributions are accepted under the same license (Apache-2.0, section 5); with the sign-off above you confirm you may grant it.

The license does not cover the Mokun name and logo. If you distribute a modified build, read [TRADEMARKS.md](TRADEMARKS.md).
