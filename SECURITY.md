# Security Policy

Mokun runs an AI agent on your machine: it reads and edits files, runs shell commands and talks to model servers. We take reports about ways to break its safety boundaries seriously and are grateful for them.

## Reporting a vulnerability

**Please do not open a public issue, pull request or discussion for a security problem.**

Report it privately through GitHub instead:
**[Report a vulnerability](https://github.com/mokun-app/mokun/security/advisories/new)** (Security tab → _Report a vulnerability_).

Helpful to include:

- the affected component (Mac app, Tauri client, iPhone Companion, runtime / CLI, build or bundle scripts) and the version or commit
- your settings that matter: approval mode, `shellOsSandboxMode`, network access, Companion on or off
- steps to reproduce or a proof of concept, and what an attacker gains
- for prompt-injection findings: the file, web page or tool output that carries the payload

You can expect:

| Step              | Target                                                                         |
| ----------------- | ------------------------------------------------------------------------------ |
| Acknowledgement   | within 5 working days                                                          |
| First assessment  | within 14 days, including whether we consider it in scope                      |
| Fix or mitigation | as fast as severity allows; critical issues take priority over everything else |
| Public advisory   | after a fix is released, coordinated with you                                  |

Mokun is a small project, so these are goals, not contractual guarantees. If you do not hear back, please send a short reminder in the same advisory thread.

We credit reporters in the advisory unless you prefer to stay anonymous. Please give us a reasonable chance to ship a fix before disclosing details, and do not access, modify or delete data that is not yours while testing.

## Supported versions

Mokun is pre-1.0. Security fixes land on `main` and in the **latest release** only; older builds do not receive backports. Please update before reporting, and check whether the issue still reproduces.

## Scope

How Mokun is meant to protect you is described in [README — Trust model](README.md#trust-model) and [Architecture — Security model](docs/Architecture.md#security-model). What it protects, who it defends against and the known gaps are in the [Threat Model](docs/Threat-Model.md). A finding is in scope when it breaks one of those promises under the default or a documented setting, for example:

- **Sandbox escape:** a sandboxed agent shell (Seatbelt, bubblewrap, Windows sandbox) reads secret paths, writes outside the allowed folders or reaches the network while offline
- **Approval bypass:** a command, file write or network call happens without the ask that the current approval mode and permission rules require
- **Workspace escape:** file tools read or write outside the workspace, chat folder or granted folders (`validateSandbox`)
- **Runtime API:** bypassing the `X-Mokun-Token` check, cross-origin access from a web page, or the lock-out after failed attempts
- **iPhone Companion:** pairing or token weaknesses, or access by a device that was never paired
- **SSRF:** fetch tools reaching private, loopback, link-local or cloud-metadata addresses despite `validateFetchUrl`
- **Secrets:** API keys, OAuth tokens or Companion tokens leaking to disk in plain text, to logs, to the model or to another process
- **Prompt injection with impact:** content from a file, web page, MCP server or tool result that makes the agent cross one of the boundaries above
- **Supply chain:** tampering paths in the shipped bundle (pinned npm packages, Node, Python, Chromium, ffmpeg and their checksums)

Out of scope:

- behavior you explicitly allowed: `full-auto`, `--dangerously-skip-sandbox`, an approved `escalate`, the shell sandbox switched off, or granted folders
- prompt injection that only changes the text of an answer without crossing a boundary, and model mistakes or hallucinations in general
- third-party MCP servers, skills, models and providers you add yourself (please report those to their authors)
- running the Companion with _Allow connections from other devices_ on a public network or the open internet, against the documented advice
- attacks that need administrator rights, physical access, or a compromised user account on the machine
- advisories in a dependency without a path that Mokun reaches; we track those through `npm audit`, `cargo audit` and the nightly [Security Audit workflow](.github/workflows/security-audit.yml), but are still glad to hear about a reachable one
