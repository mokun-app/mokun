import Foundation
import Observation

/// Settings → Backup → Share setup: export picker + secret decisions, and the
/// import preview the user confirms. All decisions are the runtime's; this
/// model only holds the user's picks between calls.
@MainActor
@Observable
final class ShareSetupViewModel {
    // Export
    private(set) var candidates: SetupExportCandidates = .empty
    var selectedSkills: Set<String> = []
    var selectedCommands: Set<String> = []
    var selectedAgents: Set<String> = []
    var selectedMcpServers: Set<String> = []
    var includeHooks = false
    private(set) var findings: [SetupSecretFinding] = []
    /// finding id → "include" / "exclude"
    var decisions: [String: String] = [:]
    private(set) var exportDestination: URL?
    var showingExport = false

    // Import
    private(set) var preview: SetupBundlePreview?
    private(set) var previewURL: URL?
    var skipped: Set<String> = []
    var replaced: Set<String> = []
    var showingImport = false

    private(set) var isWorking = false
    private(set) var failure: String?
    private let runner = SetupRunner()

    var decisionFindings: [SetupSecretFinding] { findings.filter { !$0.blocked } }
    var blockedFindings: [SetupSecretFinding] { findings.filter(\.blocked) }
    var undecidedCount: Int { decisionFindings.filter { decisions[$0.id] == nil }.count }

    var hasSelection: Bool {
        !selectedSkills.isEmpty || !selectedCommands.isEmpty || !selectedAgents.isEmpty
            || !selectedMcpServers.isEmpty || includeHooks
    }

    var selectionPayload: [String: Any] {
        [
            "skills": Array(selectedSkills),
            "commands": Array(selectedCommands),
            "agents": Array(selectedAgents),
            "mcpServers": Array(selectedMcpServers),
            "hooks": includeHooks
        ]
    }

    func beginExport(_ api: SetupSharing) {
        findings = []
        decisions = [:]
        exportDestination = nil
        failure = nil
        showingExport = true
        run {
            let loaded = try await api.setupExportCandidates()
            self.candidates = loaded
            // Everything but hooks starts ticked; hooks are opt-in.
            self.selectedSkills = Set(loaded.skills.map(\.id))
            self.selectedCommands = Set(loaded.commands.map(\.name))
            self.selectedAgents = Set(loaded.agents.map(\.name))
            self.selectedMcpServers = Set(loaded.mcpServers.map(\.name))
            self.includeHooks = false
        }
    }

    /// First call returns findings when a decision is missing; the sheet asks, then calls again.
    func export(to url: URL, api: SetupSharing, appState: MokunAppState) {
        exportDestination = url
        let selection = selectionPayload
        let decisions = decisions
        run {
            let result = try await api.exportSetupBundle(
                destinationPath: url.path,
                selection: selection,
                decisions: decisions
            )
            if let error = result.error, !result.success { throw SetupShareError.failed(error) }
            self.findings = result.findings ?? []
            if result.status == "written" {
                self.showingExport = false
                appState.showToast(Self.exportSummary(result), isError: false)
            }
        }
    }

    func beginImport(from url: URL, api: SetupSharing) {
        preview = nil
        previewURL = url
        skipped = []
        replaced = []
        failure = nil
        showingImport = true
        run {
            self.preview = try await api.previewSetupBundle(archivePath: url.path)
        }
    }

    func confirmImport(api: SetupSharing, appState: MokunAppState) {
        guard let preview, let previewURL else { return }
        let skip = Array(skipped)
        let replace = Array(replaced)
        run {
            let result = try await api.importSetupBundle(
                archivePath: previewURL.path,
                expectedDigest: preview.digest,
                skip: skip,
                replace: replace
            )
            if let error = result.error { throw SetupShareError.failed(error) }
            self.showingImport = false
            let failed = result.errors ?? []
            appState.showToast(Self.importSummary(result), isError: !failed.isEmpty)
        }
    }

    func cancelPendingWork() {
        runner.cancel()
        isWorking = false
    }

    private func run(_ body: @escaping @MainActor () async throws -> Void) {
        runner.run(body, working: { [weak self] in self?.isWorking = $0 }, failure: { [weak self] in self?.failure = $0 })
    }

    static func exportSummary(_ result: SetupExportResult) -> String {
        guard let counts = result.counts else { return String(localized: "Setup exported") }
        var parts: [String] = []
        if counts.skills > 0 { parts.append(String(localized: "\(counts.skills) skills")) }
        if counts.commands > 0 { parts.append(String(localized: "\(counts.commands) commands")) }
        if counts.agents > 0 { parts.append(String(localized: "\(counts.agents) sub-agents")) }
        if counts.mcpServers > 0 { parts.append(String(localized: "\(counts.mcpServers) connectors")) }
        if counts.hooks { parts.append(String(localized: "hooks")) }
        guard !parts.isEmpty else { return String(localized: "Setup exported") }
        let list = parts.joined(separator: ", ")
        return String(localized: "Setup exported: \(list)")
    }

    static func importSummary(_ result: SetupImportResult) -> String {
        let installed = result.installed?.count ?? 0
        let unchanged = result.unchanged?.count ?? 0
        let failed = result.errors ?? []
        var line = unchanged > 0
            ? String(localized: "Imported \(installed) items, \(unchanged) already present")
            : String(localized: "Imported \(installed) items")
        if let first = failed.first { line += ". " + String(localized: "\(failed.count) failed — \(first.error)") }
        return line
    }
}

/// Skills → Plugins: install a Claude Code plugin from a GitHub URL (preview first).
@MainActor
@Observable
final class ClaudePluginsViewModel {
    var url = ""
    private(set) var preview: ClaudePluginPreview?
    private(set) var plugins: [MokunPlugin] = []
    private(set) var isWorking = false
    private(set) var failure: String?
    private let runner = SetupRunner()

    var trimmedURL: String { url.trimmingCharacters(in: .whitespacesAndNewlines) }

    func load(_ api: SetupSharing) {
        run { self.plugins = try await api.mokunPlugins() }
    }

    func previewPlugin(_ api: SetupSharing) {
        let target = trimmedURL
        guard !target.isEmpty else { return }
        preview = nil
        run { self.preview = try await api.previewClaudePlugin(url: target) }
    }

    /// Only after the preview: the install refuses content that moved since then.
    func install(_ api: SetupSharing, appState: MokunAppState) {
        guard let preview else { return }
        let target = trimmedURL
        run {
            let result = try await api.installClaudePlugin(url: target, expectedDigest: preview.digest)
            guard result.success else { throw SetupShareError.failed(result.error ?? String(localized: "Install failed")) }
            self.preview = nil
            self.url = ""
            self.plugins = try await api.mokunPlugins()
            appState.showToast(String(localized: "Installed plugin \(preview.name)"), isError: false)
        }
    }

    func uninstall(_ plugin: MokunPlugin, api: SetupSharing, appState: MokunAppState) {
        run {
            let result = try await api.uninstallMokunPlugin(name: plugin.name)
            guard result.success else { throw SetupShareError.failed(result.error ?? String(localized: "Uninstall failed")) }
            self.plugins = try await api.mokunPlugins()
            appState.showToast(String(localized: "Removed plugin \(plugin.name)"), isError: false)
        }
    }

    func clearPreview() {
        preview = nil
        failure = nil
    }

    func cancelPendingWork() {
        runner.cancel()
        isWorking = false
    }

    private func run(_ body: @escaping @MainActor () async throws -> Void) {
        runner.run(body, working: { [weak self] in self?.isWorking = $0 }, failure: { [weak self] in self?.failure = $0 })
    }
}

/// Runs a view model's setup calls one after another: an import or install is never cancelled by the next
/// read, and `working` stays true until the last queued call ended.
@MainActor
final class SetupRunner {
    private let queue = SerialTaskQueue()
    private var pending = 0

    func run(
        _ body: @escaping @MainActor () async throws -> Void,
        working: @escaping @MainActor (Bool) -> Void,
        failure: @escaping @MainActor (String?) -> Void
    ) {
        pending += 1
        working(true)
        failure(nil)
        queue.enqueue { [weak self] in
            do {
                try await body()
            } catch {
                if !Task.isCancelled { failure(error.localizedDescription) }
            }
            guard let self else { return }
            pending = max(pending - 1, 0)
            working(pending > 0)
        }
    }

    func cancel() {
        queue.cancelAll()
        pending = 0
    }
}
