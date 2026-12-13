# Tauri GUI — Reuse and Mandatory Sandbox Decisions

Status: decisions accepted; several integrations and all packaged security
evidence remain open

Read with [`CONTRACTS.md`](CONTRACTS.md),
[`TAURI_GUI_BUILD_PLAN.md`](TAURI_GUI_BUILD_PLAN.md) and the active
`apps/tauri-gui/TAURI_COMPLETION_TRACKER.md`.
Root [`AGENTS.md`](../../AGENTS.md) controls ownership and extension rules.

Selecting a library is not completion. A capability is supported only after its
integration and positive/negative tests pass in the packaged Windows and Linux app.

## 1. Reuse ledger

| Concern                        | Existing or selected mechanism                                                                                                                                             | Current state                                                                                   |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Native authenticated transport | Rust `reqwest`/WebSocket adapter plus Tauri channel                                                                                                                        | Identity, snapshot barrier and reconnect lifecycle implemented; packaged evidence remains open  |
| Wire and state fidelity        | Existing runtime IPC protocol, state broadcaster, delta and presentation owners                                                                                            | Consumed through the browser-safe `ipc/browser.ts` exports; fixture compatibility is incomplete |
| Sidecar distribution           | Existing Mokun bundle dependency registry and shared staging logic                                                                                                         | Implemented for manual builds; full target matrix absent                                        |
| Windows shell                  | Target-native PowerShell 7 through the existing platform/shell owner                                                                                                       | Packaging and complete behavior/security tests remain                                           |
| Workspace operations           | Existing IPC workspace, scan, write, checkpoint and project owners                                                                                                         | Broad UI exists; grants/watch/end-to-end parity remain                                          |
| Preview isolation              | Chat HTML pages and the Design tab share one frame: `mokun-design:` scheme (runtime route + viewer CSP, opaque sandbox, no command ACL); chat snippets stay inert `srcDoc` | One transport; packaged hostile denial suite remains open                                       |
| Credentials                    | OS keyring adapter plus existing settings/provider owners                                                                                                                  | Implemented in part; custom slots keyed by `customSlotCredentialKey`                            |
| Updater                        | `mokun-setup` install layout + signed `mokun-pack` feed (`app_update.rs`)                                                                                                  | Implemented; `unsupported` without an install root, feed or release key                         |
| Untrusted execution            | `shell-sandbox` owner: macOS Seatbelt, Linux `bwrap`, Windows `srt-win` when present                                                                                       | Adapters in `resolveShellSpawnPlan`; Windows session ACL init + packaged negatives remain open  |
| Rich rendering                 | `react-markdown`, `remark-gfm`, DOMPurify, Mermaid, KaTeX, CodeMirror                                                                                                      | Implemented; bundle splitting, hostile content and parity work remain                           |
| Desktop integration            | Narrow custom commands plus official Tauri APIs/plugins where justified                                                                                                    | Implemented in part; permissions must be minimized and denial-tested                            |

No concern in this table may acquire a second Tauri-only policy owner.

## 2. Sandbox decision

The Tauri product must enforce required OS containment for untrusted local
execution by extending `packages/runtime/src/tools/shell-sandbox/`. Platform
adapters:

- **macOS** — Seatbelt via `/usr/bin/sandbox-exec` (existing).
- **Linux** — bubblewrap (`bwrap` / `MOKUN_BWRAP_PATH`); workspace+cache binds,
  `--unshare-net` when not full-network.
- **Windows** — `srt-win.exe` (`MOKUN_SRT_WIN`) two-hop exec when the helper is
  present after Anthropic Sandbox Runtime `windows-install`; session ACL/WFP
  policy still comes from that helper's initialize path.

Rust `process_linux.rs`, Windows Job Objects, Tauri capabilities and descendant
cleanup are lifecycle/security-support mechanisms, not the execution sandbox.

Existing `off | prefer | require` behavior may remain for other products, but
Tauri local execution requires an immutable effective `require` policy. Legacy
settings or environment variables must not downgrade it. If required protection
cannot initialize or express the requested roots/network policy, the runtime must
hide or deny local execution rather than launch unsandboxed.

## 3. Threat model and supported promise

Untrusted input includes:

- user/project repositories and configuration;
- generated shell, JavaScript and Python code;
- package managers, build systems, test runners and hooks;
- local MCP servers and project-executing language servers;
- artifacts rendered in previews;
- symlinks, junctions, hard links and paths that change after authorization.

Protected assets include:

- files outside the approved workspace and explicit output grants;
- Mokun/runtime configuration, credentials and update material;
- provider, OAuth, MCP and IPC secrets;
- runtime loopback services and unrelated local/network services;
- processes outside the sandboxed command tree.

The product promise must match measured enforcement. “Sandbox requested” is not
a capability. Report backend/version, readiness, effective filesystem policy,
effective network policy and structured reason for unavailability.

## 4. One execution owner

The same runtime sandbox plane must cover every path that can execute untrusted
project or model-controlled code:

| Execution family                            | Integration requirement                                                                                                                                                                               |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Agent shell/terminal tasks                  | Resolve one policy lease, filter environment, contain full process tree and preserve cancellation/output semantics                                                                                    |
| Build, test, install and bootstrap commands | Use the same owner; Mokun launching a verifier does not make project code trusted                                                                                                                     |
| JavaScript/Python analysis                  | Keep interpreter restrictions and add OS containment, scoped input/output and environment filtering                                                                                                   |
| Local MCP stdio                             | Excluded from the OS shell sandbox by design (it breaks Chromium-based servers); boundary is consent, the `mcp/mcp-child-env.ts` allowlist and `tools/mcp-tool-policy.ts` (`docs/MCP-Integration.md`) |
| LSP, hooks and Git/project helpers          | Inventory spawn sites; route project-executing cases through the same policy or document a narrow trusted-infrastructure exception                                                                    |

Do not add a generic bypass flag, second sandbox manager or Rust-only policy
registry. Policy changes wait for all descendants and grants to close.

## 5. Environment and path rules

Extend the existing user-tool environment owner. Start from a minimal
platform/toolchain allowlist and then add only operation-specific values.

Exclude by default:

- provider and model-service API keys;
- Mokun IPC/runtime tokens;
- OAuth and sync credentials;
- unrelated MCP credentials;
- loader-injection variables and inherited file descriptors;
- developer-machine PATH entries not part of the packaged toolchain.

Approved roots are canonical workspace paths, dedicated temporary/output paths
and narrowly required tool/cache paths. Tests must cover:

- symlink, junction, hard-link and case-insensitive escapes;
- future-file creation under protected paths;
- Unicode, spaces and long Windows paths;
- workspace switch and multi-session grant isolation;
- conflicting or unavailable policy setup;
- cleanup after cancellation, timeout, crash and update.

## 6. Network guarantees

Network profiles must distinguish at least:

- unrestricted by explicit user/product choice;
- allowlisted remote domains through the supported proxy/filter path;
- loopback runtime access where specifically required;
- strict offline only when direct IPv4/IPv6, UDP, DNS and local-socket escape are
  actually prevented.

Windows proxy filtering is not strict offline if system DNS or another direct
path remains available. Unsupported guarantees must be refused or labelled
accurately.

Tests use controlled endpoints and synthetic secrets. They must not probe real
user credentials or silently change global machine security configuration.

## 7. Platform setup

### Linux

The supported distribution/kernel/WebKitGTK baseline must be selected and
documented. Provisioning or namespace/seccomp restrictions must fail closed.
Packaged tests cover X11 and Wayland where supported, sandbox setup, descendant
cleanup and all declared network/filesystem boundaries.

### Windows

The app bundles or validates the approved PowerShell 7 runtime and uses explicit
noninteractive/no-profile invocation through the existing shell adapter. Job
Objects remain responsible for descendant lifecycle only. Sandbox setup,
PowerShell quoting, `.cmd` execution, Unicode/long paths, junctions, non-admin
accounts, Defender and update cleanup require packaged tests.

Provisioning may expose only fixed reviewed native actions; never arbitrary
installer/helper arguments from the renderer.

## 8. Preview and native capability reuse

Use existing artifact authorization and DOMPurify for safe static HTML. Rich
interactive preview requires a separate unprivileged webview/origin, scoped
subresources and denial tests. An external browser action is user-initiated and
does not substitute for in-app isolation.

Use official Tauri dialog/opener/window-state/single-instance/updater facilities
only behind narrow adapters and permissions. A plugin default capability is not
automatically least privilege. The trusted main webview receives only required
commands; preview content receives none.

## 9. Runtime and bundle reuse

- Keep the existing runtime and CLI as the backend; no Tauri fork.
- Extend the existing bundle dependency registry, pin/checksum manifests and
  fetchers for target-native assets.
- Never copy macOS native dependencies or `node_modules` into Linux/Windows.
- Reuse existing Python runtime/wheel, embedding and other native asset owners.
- Run real representative analysis and tool actions; import-only tests are not
  release evidence.
- Preserve the Swift wrapper while moving shared staging mechanics into one
  cross-platform implementation.

## 10. Required acceptance evidence

Before local execution or interactive previews can ship:

- approved workspace commands succeed;
- protected/outside reads and writes fail, including descendants and indirections;
- every claimed network profile passes positive and negative tests;
- product/provider/IPC secrets do not appear in child environments or diagnostics;
- missing helper, denied provisioning and unsupported policy create zero
  unsandboxed launches;
- cancellation, crash, reconnect and update leave no process, grant or listener;
- shell, verifier, analysis, local MCP, LSP and hook spawn inventories are complete;
- hostile preview content cannot invoke Tauri, reach the runtime token, navigate
  the main app or access unauthorized resources;
- packaged Windows and Linux binaries, rather than mocks, pass the suite.

Until this evidence exists, capability reporting must remain degraded and the
affected operation disabled. See the active tracker for implementation order.
