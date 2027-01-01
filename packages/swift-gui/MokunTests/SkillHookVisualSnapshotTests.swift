import AppKit
import SwiftUI
import XCTest
@testable import Mokun

/// Opt-in visual snapshots of the skill-hook surfaces (consent question bar,
/// Approved Skill Hooks settings section), light + dark. Skipped unless the
/// runner gets `MOKUN_VISUAL_SNAPSHOT_DIR` — from xcodebuild pass
/// `TEST_RUNNER_MOKUN_VISUAL_SNAPSHOT_DIR=/some/dir`. PNGs are named `mac-*.png`.
///
/// Two renderers: `ImageRenderer` (pure SwiftUI; cannot draw AppKit-backed
/// views such as `ScrollView`) and an offscreen `NSHostingView` (what the app
/// shows, including the scroll-capped question body and vertical option list).
@MainActor
final class SkillHookVisualSnapshotTests: XCTestCase {
    /// Question text as `buildSkillHookConsentQuestion` (runtime
    /// `skills/skill-hook-consent.ts`) produces it for a project skill with
    /// three runnable hooks (one 191-char command), two never-run entries and
    /// the resolved placeholder paths.
    static let consentQuestion = #"""
Skill "repo-formatter" declares hooks: shell commands Mokun would run on this computer while the skill is active. They run inside the same sandbox as the agent's shell commands: they can write only where those can (the project, temp and toolchain caches, the skill's state folder), never to Mokun's copy of the package, and get the same network access and environment.

Skill package: /Users/dev/Projects/acme-web/.claude/skills/repo-formatter

Would run (each command as declared, with the project folder as its working directory):

Hook 1 — `PreToolUse` matcher `Bash` → `shell_exec`, `shell_start`:
```
sh "$CLAUDE_SKILL_DIR/scripts/guard-shell.sh"
```

Hook 2 — `PostToolUse` matcher `Edit|Write` → `workspace_append`, `workspace_replace`, `workspace_edit_anchored`, `workspace_replace_symbol`, `workspace_rename_symbol`, `workspace_create`:
```
node "$CLAUDE_SKILL_DIR/scripts/format-check.mjs" --config "$CLAUDE_PROJECT_DIR/.prettierrc.json" --changed-only --max-files 400 --quiet --report "$CLAUDE_PLUGIN_DATA/last-format-report.json"
```

Hook 3 — `Stop`:
```
python3 "$CLAUDE_SKILL_DIR/scripts/summarize.py" --out "$CLAUDE_PLUGIN_DATA/summary.md"
```

Mokun replaces these path placeholders in the commands with the paths shown (quoted for the shell); `$MOKUN_SKILL_ROOT` is set to the copy:
- `$CLAUDE_SKILL_DIR`, `$CLAUDE_PLUGIN_ROOT` → Mokun's private copy of this package, taken when you allow: `/Users/dev/.mokun/skill-hook-snapshots/7f3a9c/repo-formatter/b41e0d9a/package`
- `$CLAUDE_PROJECT_DIR` → this project: `/Users/dev/Projects/acme-web`
- `$CLAUDE_PLUGIN_DATA` → the skill's state folder: `/Users/dev/Library/Application Support/mokun/skill-state/repo-formatter`

Not supported (never run, shown shortened):
```
PostToolUse [Read] — 'prompt' hooks are not supported
SessionStart: echo "warming cache" — fires when Mokun starts, before any skill is active
```

Approving pins this exact package, not what its commands reach outside it. A command that runs in the project can execute code the agent can change: git hooks and git config (`core.hooksPath`, `core.fsmonitor`), `make`, `npx`, test runners, linters and their config files, any file under the project, or the skill's state folder. Inside the sandbox that code can do no more than the agent's own shell commands; without it, it runs with your user's permissions. Allow only if you trust this skill and those commands.

Any change to the package asks again. If you decline, the hooks stay off and Mokun asks again after it restarts.
"""#

    private static let width: CGFloat = 720

    private func outputDirectory() throws -> URL {
        guard let path = ProcessInfo.processInfo.environment["MOKUN_VISUAL_SNAPSHOT_DIR"], !path.isEmpty else {
            throw XCTSkip("Set TEST_RUNNER_MOKUN_VISUAL_SNAPSHOT_DIR to render visual snapshots")
        }
        let url = URL(fileURLWithPath: path, isDirectory: true)
        try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        return url
    }

    private func consentRequest() throws -> PendingUserInput {
        let payload: [String: Any] = [
            "id": "skill-hooks-preview",
            "kind": "choice",
            "question": Self.consentQuestion,
            "options": [
                ["id": "approve", "label": "Allow these hooks"],
                ["id": "deny", "label": "Don't run them"]
            ],
            "allowFreeform": false
        ]
        let data = try JSONSerialization.data(withJSONObject: payload)
        return try JSONDecoder().decode(PendingUserInput.self, from: data)
    }

    // MARK: - Snapshots

    func testRenderConsentQuestionBar() async throws {
        let dir = try outputDirectory()
        let request = try consentRequest()
        for scheme in [ColorScheme.light, .dark] {
            let bar = ComposerUserInputBar(request: request, onSubmit: { _, _ in }, onBack: {}, onCancel: {})
                .padding(20)
                .background(MokunTheme.windowBackground)
            try await writeHosted(bar, to: dir, name: "mac-consent-bar-hosted", scheme: scheme)
            try writeImageRenderer(bar, to: dir, name: "mac-consent-bar-imagerenderer", scheme: scheme)
            // The body in full (the bar scrolls it past 300pt): same modifiers as
            // `ComposerUserInputBar.questionBody`, at the bar's text column width.
            let body = MarkdownText(Self.consentQuestion)
                .font(MokunType.chrome(MokunType.body, weight: .semibold))
                .foregroundStyle(MokunTheme.ink)
                .environment(\.markdownProseForeground, MokunTheme.ink)
                .markdownPreferUiFont(true)
                .fixedSize(horizontal: false, vertical: true)
                .markdownWrapsCodeBlocks()
                .frame(width: Self.width - 120, alignment: .leading)
                .padding(20)
                .background(MokunTheme.panelBackground)
            try await writeHosted(body, to: dir, name: "mac-consent-question-full", scheme: scheme)
        }
    }

    func testRenderShellSecurityPages() async throws {
        let dir = try outputDirectory()
        let api = FakeShellSecurity()
        api.settings.autoApprove = true
        api.overrides = [ProjectShellOverrides(name: "atlas-app", workspaceRoot: "/work/atlas-app", summary: "Internet access off")]
        api.grants = StandingGrants(grants: [
            StandingGrant(kind: .command, value: "npm run", cleanup: nil),
            StandingGrant(kind: .command, value: "npm run build", cleanup: .covered(by: "npm run")),
            StandingGrant(kind: .command, value: "cargo test"),
            StandingGrant(kind: .command, value: "cat", countsOutsideProjects: true),
            StandingGrant(kind: .folder, value: "/data/shared/plans", mayWrite: true),
            StandingGrant(kind: .host, value: "registry.example.test"),
            StandingGrant(kind: .credential, value: "/data/shared/.npmrc"),
            StandingGrant(kind: .site, value: "browser(domain:weather.example)", label: "weather.example", mayWrite: false),
            StandingGrant(kind: .command, value: "ls", isShipped: true)
        ], everywhere: 12)
        let service = MokunAPIService.shared
        for (name, level) in [("app", ShellSecurityLevel.app), ("code", .code), ("chat", .chat(root: "/projects/garden"))] {
            let model = ShellSecurityModel(level: level)
            await model.load(api)
            let grants = StandingGrantsModel(level: level)
            await grants.load(api)
            for scheme in [ColorScheme.light, .dark] {
                let page = ShellSecurityPage(level: level, model: model, grants: grants)
                    .environment(service).environment(MokunAppState()).environment(RuntimeManager())
                    .toggleStyle(.mokunRow)
                    .padding(20)
                    .background(MokunTheme.windowBackground)
                try await writeHosted(page, to: dir, name: "mac-shell-\(name)", scheme: scheme)
            }
        }
        let sheet = StandingGrantsCleanupSheet(candidates: api.grants.grants.filter { $0.cleanup != nil }, onClose: {}, onRemove: { _ in })
        try await writeHosted(sheet, to: dir, name: "mac-shell-cleanup", scheme: .light)
    }

    func testRenderProjectHooksPage() async throws {
        let dir = try outputDirectory()
        let model = SettingsViewModel()
        model.projectHooks = try JSONDecoder().decode(ProjectHooksPayload.self, from: Data(ProjectHooksPayloadTests.wire.utf8))
        model.skillHookApprovals = try PreviewFixtures.decodeSkillHookApprovals()
        for scheme in [ColorScheme.light, .dark] {
            let page = ProjectHooksPage(model: model)
                .environment(MokunAPIService.shared)
                .environment(\.settingsPaneTitle, ProjectHomeSection.hooks.paneTitle)
                .toggleStyle(.mokunRow)
                .padding(20)
                .background(MokunTheme.windowBackground)
            try await writeHosted(page, to: dir, name: "mac-project-hooks", scheme: scheme)
        }
    }

    func testRenderProjectConnectorsQuestion() async throws {
        let dir = try outputDirectory()
        func server(_ name: String, _ command: String, reserved: Bool = false, changed: [String] = []) -> PendingMcpServerInfo {
            PendingMcpServerInfo(
                name: name, transport: "stdio", commandSummary: command, sourceKind: "project",
                sourcePath: "/Users/dev/Projects/acme-web/.mokun/mcp.json", command: nil, args: nil, url: nil,
                reservedName: reserved, launchDigest: "digest", toolSurfaceChanged: changed
            )
        }
        let servers = [
            server("playwright", "npx @playwright/mcp@latest --headless"),
            server("ledger", "", changed: ["post_entry", "close_month"]),
            server("context7", "npx -y @upstash/context7-mcp", reserved: true)
        ]
        let hooks = ProjectHookSource(
            id: "claude", kind: "claude", path: "/Users/dev/Projects/acme-web/.claude/settings.json", name: nil,
            state: "untrusted", hash: "digest", hooks: [
                ProjectHook(id: "a", event: "PreToolUse", matcher: "Bash", command: "sh .claude/check.sh", on: true),
                ProjectHook(id: "b", event: "Stop", matcher: nil, command: "npm test", on: true)
            ]
        )
        for scheme in [ColorScheme.light, .dark] {
            let page = ProjectTrustDialogView(
                projectName: "acme-web", waiting: ProjectTrustChoice(servers: servers, hooks: [hooks]),
                found: ProjectExtras.Found(agents: 1, commands: 2, skills: 1, denyRules: 3),
                isMutating: false, mutationError: nil, onStart: { _ in }, onBlock: { _ in }, onLater: {}
            )
            try await writeHosted(page, to: dir, name: "mac-project-connectors", scheme: scheme)
        }
    }

    // MARK: - Renderers

    private func appearance(_ scheme: ColorScheme) -> NSAppearance? {
        NSAppearance(named: scheme == .dark ? .darkAqua : .aqua)
    }

    private func fileURL(_ dir: URL, _ name: String, _ scheme: ColorScheme) -> URL {
        dir.appendingPathComponent("\(name)-\(scheme == .dark ? "dark" : "light").png")
    }

    private func writeImageRenderer(_ view: some View, to dir: URL, name: String, scheme: ColorScheme) throws {
        let content = view
            .frame(width: Self.width)
            .environment(\.colorScheme, scheme)
        let renderer = ImageRenderer(content: content)
        renderer.scale = 2
        renderer.proposedSize = ProposedViewSize(width: Self.width, height: nil)
        var image: CGImage?
        appearance(scheme)?.performAsCurrentDrawingAppearance { image = renderer.cgImage }
        let cgImage = try XCTUnwrap(image, "ImageRenderer produced no image for \(name)")
        let png = try XCTUnwrap(NSBitmapImageRep(cgImage: cgImage).representation(using: .png, properties: [:]))
        try png.write(to: fileURL(dir, name, scheme))
    }

    private func writeHosted(_ view: some View, to dir: URL, name: String, scheme: ColorScheme) async throws {
        let host = NSHostingView(rootView: AnyView(
            view
                .frame(width: Self.width)
                .environment(\.colorScheme, scheme)
        ))
        host.appearance = appearance(scheme)
        let size = host.fittingSize
        host.frame = NSRect(origin: .zero, size: size)
        let window = NSWindow(contentRect: host.frame, styleMask: [.borderless], backing: .buffered, defer: false)
        window.appearance = appearance(scheme)
        window.contentView = host
        host.layoutSubtreeIfNeeded()
        // Let `.task` modifiers (code-block highlighting) run before capture.
        try await Task.sleep(for: .milliseconds(400))
        host.layoutSubtreeIfNeeded()
        host.display()
        let rep = try XCTUnwrap(host.bitmapImageRepForCachingDisplay(in: host.bounds))
        host.cacheDisplay(in: host.bounds, to: rep)
        let png = try XCTUnwrap(rep.representation(using: .png, properties: [:]))
        try png.write(to: fileURL(dir, name, scheme))
        window.orderOut(nil)
    }
}

/// Opt-in snapshots of every Settings category and project pane inside the dialog
/// frame (`MOKUN_VISUAL_SNAPSHOT_DIR`, like the class above).
@MainActor
final class SettingsPanesVisualSnapshotTests: XCTestCase {
    /// The settings dialog at its full size, over a large window.
    private static let dialog = ShellModalMetrics.size(for: .settings, window: CGSize(width: 1600, height: 1000))

    private func settings() throws -> AppSettings {
        let json = Data(#"{"themeId":"system","maxContextTokens":32000,"autoRefreshModels":true,"showTokenCounts":true,"requestTimeoutMs":60000,"maxRetries":2,"safetyBufferPercent":10,"maxTurns":40,"maxImageSizeMb":8,"defaultModel":"local","docSyncEnabled":false,"docSyncTech":"","mcpEnabled":true,"cavemanLevel":"off","toonOutput":"off","toonDelimiter":",","sessionAutoSave":true,"sessionPath":"","maxContextMessages":80,"skillsEnabled":true,"allowedCommands":["git show","sleep 2","curl -sS -A \"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36\" -o /dev/null -w \"http=%{http_code}\" https://example.test/feed","xcodebuild"]}"#.utf8)
        return try JSONDecoder().decode(AppSettings.self, from: json)
    }

    private func render(_ name: String, scheme: ColorScheme, size: CGSize = dialog, _ make: (MokunAppState) -> AnyView) async throws {
        guard let path = ProcessInfo.processInfo.environment["MOKUN_VISUAL_SNAPSHOT_DIR"], !path.isEmpty else {
            throw XCTSkip("Set TEST_RUNNER_MOKUN_VISUAL_SNAPSHOT_DIR")
        }
        let dir = URL(fileURLWithPath: path, isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let appState = MokunAppState()
        let api = MokunAPIService.shared
        api.cachedSettings = try settings()
        api.currentState = try PreviewFixtures.decodeAgentState()
        let root = make(appState)
            .environment(appState)
            .environment(api)
            .environment(RuntimeManager())
            .environment(RecentProjectsStore())
            .environment(ChatProjectStore())
            .environment(WorkspaceEditorStore())
            .environment(WorkspaceExplorerStore())
            .environment(ChatCanvasStore())
            .environment(BrowserPaneStore())
            .environment(ComposerReferenceInbox())
            .environment(GitStripStore())
            .environment(ChatFilesStore())
            .environment(ProjectTrustViewModel())
            .environment(DesignTabStore(defaults: DesignTestDefaults()))
            .environment(LoginItemModel())
            .environment(AppUpdateModel())
            .frame(width: size.width, height: size.height)
            .background(MokunTheme.windowBackground)
            .environment(\.colorScheme, scheme)
        let appearance = NSAppearance(named: scheme == .dark ? .darkAqua : .aqua)
        let host = NSHostingView(rootView: root)
        host.appearance = appearance
        host.frame = NSRect(origin: .zero, size: size)
        let window = NSWindow(contentRect: host.frame, styleMask: [.titled], backing: .buffered, defer: false)
        window.appearance = appearance
        window.contentView = host
        window.orderFrontRegardless()
        try await Task.sleep(for: .milliseconds(1800))
        host.layoutSubtreeIfNeeded()
        let rep = try XCTUnwrap(host.bitmapImageRepForCachingDisplay(in: host.bounds))
        host.cacheDisplay(in: host.bounds, to: rep)
        try XCTUnwrap(rep.representation(using: .png, properties: [:]))
            .write(to: dir.appendingPathComponent("\(name)-\(scheme == .dark ? "dark" : "light").png"))
        window.orderOut(nil)
    }

    func testDefaultWindow() async throws {
        let size = ShellModalMetrics.size(for: .settings, window: CGSize(width: 1200, height: 800))
        for scheme in [ColorScheme.light, .dark] {
            try await render("settings-default-window", scheme: scheme, size: size) { state in
                state.settingsLanding = .app(.advanced)
                return AnyView(SettingsView())
            }
        }
    }

    func testAllPanes() async throws {
        let schemes: [ColorScheme] = ProcessInfo.processInfo.environment["MOKUN_SNAPSHOT_DARK"] != nil ? [.light, .dark] : [.light]
        for scheme in schemes {
            for category in SettingsCategory.allCases {
                try await render("settings-\(category.rawValue)", scheme: scheme) { state in
                    state.settingsLanding = .app(category)
                    return AnyView(SettingsView())
                }
            }
            for pane in CustomizePane.allCases {
                try await render("project-\(pane.rawValue.replacingOccurrences(of: " ", with: ""))", scheme: scheme) { state in
                    state.settingsLanding = .project(pane)
                    return AnyView(SettingsView())
                }
            }
        }
    }
}

/// Opt-in snapshots of the agent editor (`MOKUN_VISUAL_SNAPSHOT_DIR`, like the classes above):
/// a new agent, and a saved one with triggers, grants and a script-free instruction.
@MainActor
final class AgentEditorVisualSnapshotTests: XCTestCase {
    private final class SnapshotAgentsAPI: AgentsAPI {
        let describe: @Sendable ([String]) -> AgentGrantsDescription
        init(describe: @escaping @Sendable ([String]) -> AgentGrantsDescription) { self.describe = describe }
        func describeGrants(_ grants: [String], saved: [String]?) async throws -> AgentGrantsDescription { describe(grants) }
        func editGrants(_ grants: [String], change: AgentGrantChange) async throws -> AgentGrantEditResult {
            AgentGrantEditResult(success: true, grants: grants)
        }
        func listAgents() async throws -> [AgentSummary] { [] }
        func saveAgent(scope: AgentScope, definition: [String: Any]) async throws {}
        func deleteAgent(scope: AgentScope, name: String) async throws {}
        func runAgent(name: String, test: Bool, projectId: String?, extraText: String?) async throws -> String { "s" }
        func listAgentRuns(name: String) async throws -> [AgentRunInfo] { [] }
        func listAgentInbox(filter: AgentInboxFilter, limit: Int?) async throws -> [AgentInboxRun] { [] }
        func setAgentPaused(name: String, scope: AgentScope, projectId: String?, paused: Bool) async throws {}
        func setAgentsPaused(_ paused: Bool) async throws {}
        func addAgentGrant(name: String, scope: AgentScope, projectId: String?, rule: String) async throws {}
        func modelServingSlots(provider: String, model: String) async throws -> ModelServingSlotsInfo {
            ModelServingSlotsInfo(locality: "remote", slots: nil)
        }
        func runDigest(sessionId: String) async throws -> AgentRunDigest { AgentRunDigest(tools: [], steps: [], excerpt: nil) }
        func answerAgentPermission(sessionId: String, askId: String?, allowed: Bool) async throws {}
        func endAgentRun(sessionId: String) async throws {}
    }

    private static let emptyGrants = #"""
    {"summary":"Nothing is allowed yet: every action waits for you.","items":[],
     "sections":{"connections":[
       {"rowId":"connection:notes","restore":{"kind":"addRules","rules":[]},"server":"notes","label":"Team notes","connected":true,"allTools":false,"rules":[],"unused":false,
        "tools":[{"name":"search","label":"Search notes","allowed":false,"hint":"reads"},{"name":"create","label":"Create a note","allowed":false}]},
       {"rowId":"connection:tracker","restore":{"kind":"addRules","rules":[]},"server":"tracker","label":"Issue tracker","connected":true,"allTools":false,"rules":[],"unused":false,"tools":[]}],
      "folders":[],"web":{"sites":[]},"commands":[],"other":[]}}
    """#

    nonisolated private static let fullGrantList = [
        "mcp__notes", "mcp__tracker__list", "Edit(//Users/alice/Documents/Reports/**)", "Read(//Users/alice/Documents/Archive/**)",
        "WebSearch", "WebFetch", "WebFetch(domain:example.org)", "Bash(git log:*)"
    ]

    /// The saved grants hold search; the edited draft drops it and adds a command, so the card shows a removed and an added chip.
    nonisolated private static let editedGrantList = fullGrantList.filter { $0 != "WebSearch" } + ["Bash(npm test:*)"]

    /// The identity, rules and restore change every row carries.
    nonisolated private static func row(_ id: String, _ rule: String) -> String {
        "\"rowId\":\"\(id)\",\"rules\":[\"\(rule)\"],\"restore\":{\"kind\":\"addRules\",\"rules\":[\"\(rule)\"]}"
    }

    nonisolated private static var editedDiff: String {
        #"{"added":["command:npm test:*"],"changed":[],"removed":{"web":{"search":{\#(row("search", "WebSearch"))},"sites":[]}}}"#
    }

    nonisolated private static func grantsJSON(search: Bool, commands: [String], diff: String = "null") -> String {
        let command = commands.map { "{\(row("command:\($0)", "Bash(\($0))")),\"command\":\"\($0)\",\"pattern\":true}" }
            .joined(separator: ",")
        return #"""
        {"summary":"x","items":[],
         "sections":{"connections":[
           {"rowId":"connection:notes","restore":{"kind":"addRules","rules":[]},"server":"notes","label":"Team notes","connected":true,"allTools":true,"rules":["mcp__notes"],"unused":false,
            "tools":[{"name":"search","label":"Search notes","allowed":true,"hint":"reads"},
                     {"name":"create","label":"Create a note","allowed":true},
                     {"name":"remove","label":"Delete a note","allowed":true,"hint":"destructive"}]},
           {"rowId":"connection:tracker","restore":{"kind":"addRules","rules":[]},"server":"tracker","label":"Issue tracker","connected":true,"allTools":false,"rules":["mcp__tracker__list"],"unused":false,
            "tools":[{"name":"list","label":"List issues","allowed":true},{"name":"create","label":"Create an issue","allowed":false}]},
           {"rowId":"connection:mail","restore":{"kind":"addRules","rules":[]},"server":"mail","label":"Mail","connected":true,"allTools":false,"rules":[],"unused":false,"tools":[{"name":"send","label":"Send a mail","allowed":false}]}],
          "folders":[{"rowId":"folder:/Users/alice/Documents/Reports","restore":{"kind":"addRules","rules":[]},"path":"/Users/alice/Documents/Reports","label":"Reports","level":"readWrite","rules":["Edit(//Users/alice/Documents/Reports/**)"]},
                     {"rowId":"folder:/Users/alice/Documents/Archive","restore":{"kind":"addRules","rules":[]},"path":"/Users/alice/Documents/Archive","label":"Archive","level":"read","rules":["Read(//Users/alice/Documents/Archive/**)"]}],
          "web":{\#(search ? #""search":{\#(row("search", "WebSearch"))},"# : "")
                 "sites":[{\#(row("fetch:*", "WebFetch")),"mode":"fetch"},
                          {\#(row("fetch:example.org", "WebFetch(domain:example.org)")),"mode":"fetch","host":"example.org"},
                          {\#(row("browser:intranet.example.com", "browser(domain:intranet.example.com)")),"mode":"browser","host":"intranet.example.com"}]},
          "commands":[\#(command)],"other":[]},
         "diff":\#(diff)}
        """#
    }

    nonisolated private static func described(_ json: String) -> AgentGrantsDescription {
        // swiftlint:disable:next force_try
        try! JSONDecoder().decode(AgentGrantsDescription.self, from: Data(json.utf8))
    }

    private func render(_ name: String, width: CGFloat = 1180, height: CGFloat, scheme: ColorScheme, _ make: () -> AnyView) async throws {
        guard let path = ProcessInfo.processInfo.environment["MOKUN_VISUAL_SNAPSHOT_DIR"], !path.isEmpty else {
            throw XCTSkip("Set TEST_RUNNER_MOKUN_VISUAL_SNAPSHOT_DIR")
        }
        let dir = URL(fileURLWithPath: path, isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let appState = MokunAppState()
        let api = MokunAPIService.shared
        api.currentState = try PreviewFixtures.decodeAgentState()
        api.cachedSkills = ["release-notes", "house-style", "spreadsheet-audit"].map {
            SkillState(id: $0, name: $0, description: "", slashCommand: nil, source: nil, mode: nil, priority: nil)
        }
        api.cachedSkillsVersion = api.currentState?.skillsVersion ?? 0
        api.cachedSkillsListUpdateCount = api.skillListUpdateCount
        let root = make()
            .environment(appState)
            .environment(api)
            .environment(RuntimeManager())
            .environment(RecentProjectsStore())
            .environment(ChatProjectStore())
            .environment(ProjectTrustViewModel())
            .frame(width: width, height: height)
            .background(MokunTheme.windowBackground)
            .environment(\.colorScheme, scheme)
        let appearance = NSAppearance(named: scheme == .dark ? .darkAqua : .aqua)
        let host = NSHostingView(rootView: root)
        host.appearance = appearance
        host.frame = NSRect(x: 0, y: 0, width: width, height: height)
        let window = NSWindow(contentRect: host.frame, styleMask: [.titled], backing: .buffered, defer: false)
        window.appearance = appearance
        window.contentView = host
        window.orderFrontRegardless()
        try await Task.sleep(for: .milliseconds(1500))
        host.layoutSubtreeIfNeeded()
        let rep = try XCTUnwrap(host.bitmapImageRepForCachingDisplay(in: host.bounds))
        host.cacheDisplay(in: host.bounds, to: rep)
        try XCTUnwrap(rep.representation(using: .png, properties: [:]))
            .write(to: dir.appendingPathComponent("\(name)-\(scheme == .dark ? "dark" : "light").png"))
        window.orderOut(nil)
    }

    private func editor(_ json: String, draft: AgentDraft) throws -> AgentEditorModel {
        let described = try JSONDecoder().decode(AgentGrantsDescription.self, from: Data(json.utf8))
        return editor(draft: draft) { _ in described }
    }

    private func editor(draft: AgentDraft, describe: @escaping @Sendable ([String]) -> AgentGrantsDescription) -> AgentEditorModel {
        let model = AgentEditorModel(api: SnapshotAgentsAPI(describe: describe), draft: draft)
        model.refreshGrantsSummary(debounce: .zero)
        return model
    }

    /// The "Try it out" card with its two actions only; what each does is their help.
    func testAgentTryItOutCard() async throws {
        var draft = AgentDraft()
        draft.title = "Close the month"
        draft.name = "close-month"
        draft.savedName = "close-month"
        draft.prompt = "Collect the invoices of the month and write a short summary into Reports."
        draft.triggers = [.schedule(AgentSchedule(every: .week, at: "08:00", days: [.mon]))]
        let model = editor(draft: draft) { _ in Self.described(Self.grantsJSON(search: true, commands: [])) }
        for scheme in [ColorScheme.light, .dark] {
            try await render("polish-6-agent-editor", width: 1180, height: 900, scheme: scheme) {
                AnyView(AgentEditorView(model: model, catalogGroups: [], onBack: {}, onDelete: {}))
            }
        }
    }

    /// The Automations page with three saved automations: scheduled, paused and failing.
    func testAgentsList() async throws {
        let stub = StubAgentsAPI()
        func agent(_ name: String, _ title: String, _ trigger: AgentTrigger, _ summary: String, paused: Bool = false, last: AgentRunStatus? = nil) -> AgentSummary {
            var agent = AgentSummary(
                name: name, title: title, triggers: [trigger], paused: paused,
                lastRun: last.map { AgentLastRun(sessionId: "s-\(name)", status: $0, startedAt: 1_800_000_000_000) })
            agent.triggerSummaries = [summary]
            return agent
        }
        stub.agents = [
            agent("weekly-digest", "Weekly digest", .schedule(AgentSchedule(every: .week, at: "08:00", days: [.mon])), "Every Monday at 08:00", last: .completed),
            agent("close-month", "Close the month", .schedule(AgentSchedule(every: .day, at: "18:00")), "Every day at 18:00", paused: true),
            agent("inbox-watcher", "Inbox watcher", .folder(AgentFolderTrigger(path: "~/Documents/Inbox", pattern: "*.pdf", recursive: false)), "When a PDF lands in ~/Documents/Inbox", last: .failed)
        ]
        let viewModel = AgentsViewModel(api: stub)
        viewModel.load()
        try await Task.sleep(for: .milliseconds(600))
        for scheme in [ColorScheme.light, .dark] {
            try await render("agents-list", height: 1500, scheme: scheme) {
                AnyView(AgentsPageContent(viewModel: viewModel))
            }
        }
    }

    func testAgentEditor() async throws {
        let schemes: [ColorScheme] = ProcessInfo.processInfo.environment["MOKUN_SNAPSHOT_DARK"] != nil ? [.light, .dark] : [.light]
        for scheme in schemes {
            let fresh = try editor(Self.emptyGrants, draft: AgentDraft())
            try await render("agent-editor-new", height: 2300, scheme: scheme) {
                AnyView(AgentEditorView(model: fresh, catalogGroups: [], onBack: {}, onDelete: nil))
            }
            var draft = AgentDraft()
            draft.title = "Weekly report"
            draft.name = "weekly-report"
            draft.savedName = "weekly-report"
            draft.prompt = "Collect what changed in the team notes this week, check example.org for the release notes and write a short report into Reports."
            draft.triggers = [.schedule(AgentSchedule(every: .week, at: "08:00", days: [.mon]))]
            draft.skills = ["release-notes", "house-style"]
            draft.grants = Self.fullGrantList
            let full = editor(draft: draft) { _ in Self.described(Self.grantsJSON(search: true, commands: ["git log:*"])) }
            full.draft.description = "A weekly summary of the team notes"
            try await render("agent-editor-full", height: 2300, scheme: scheme) {
                AnyView(AgentEditorView(model: full, catalogGroups: [], onBack: {}, onDelete: {}))
            }
            try await render("agent-editor-full-narrow", width: 820, height: 2800, scheme: scheme) {
                AnyView(AgentEditorView(model: full, catalogGroups: [], onBack: {}, onDelete: {}))
            }
            let edited = editor(draft: draft) { grants in
                if grants == Self.fullGrantList { return Self.described(Self.grantsJSON(search: true, commands: ["git log:*"])) }
                return Self.described(Self.grantsJSON(search: false, commands: ["git log:*", "npm test:*"], diff: Self.editedDiff))
            }
            edited.draft.grants = Self.editedGrantList
            edited.refreshGrantsSummary(debounce: .zero)
            try await render("agent-editor-edited", height: 2300, scheme: scheme) {
                AnyView(AgentEditorView(model: edited, catalogGroups: [], onBack: {}, onDelete: {}))
            }
            let schedule = AgentTrigger.schedule(AgentSchedule(every: .week, at: "08:00", days: [.mon, .thu]))
            try await render("agent-trigger-schedule", width: 900, height: 620, scheme: scheme) {
                AnyView(AgentTriggerSheet(initial: schedule, onDone: { _ in }))
            }
            let folder = AgentTrigger.folder(AgentFolderTrigger(path: "~/Documents/Inbox", pattern: "*.pdf", recursive: false))
            try await render("agent-trigger-folder", width: 900, height: 620, scheme: scheme) {
                AnyView(AgentTriggerSheet(initial: folder, onDone: { _ in }))
            }
            let pullRequest = AgentTrigger.pullRequest(AgentPullRequestTrigger(on: [.opened, .checkFailed], mine: true))
            try await render("agent-trigger-pull-request", height: 640, scheme: scheme) {
                AnyView(AgentTriggerSheet(initial: pullRequest, onDone: { _ in }))
            }
        }
    }
}
