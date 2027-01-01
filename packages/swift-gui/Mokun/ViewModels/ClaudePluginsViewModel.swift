import Foundation

/// Skills → Plugins: what is installed, what the marketplaces offer, and the sheet of one plugin.
@MainActor
@Observable
final class ClaudePluginsViewModel {
    /// A row of the offers, with what it takes to open it.
    struct OfferRow: Identifiable {
        let offer: ClaudePluginOffer
        /// Nil when only Claude Code can install it.
        let request: ClaudePluginRequest?
        /// Named while the rows of several marketplaces stand together.
        var marketplace: String?
        var isInstalled = false
        var id: String { "\(request?.marketplace ?? marketplace ?? "")/\(offer.name)/\(offer.url ?? "")" }
    }

    /// An opened plugin and how to ask for it again.
    struct Opened: Identifiable {
        let request: ClaudePluginRequest
        let preview: ClaudePluginPreview
        var id: String { preview.digest }
    }

    /// The search words, or an address on GitHub.
    var query = "" {
        didSet { if query != oldValue { choice = nil } }
    }
    /// The marketplace shown; nil shows all.
    var marketplace: String?
    var opened: Opened?
    var isAddingMarketplace = false

    private(set) var installed: [MokunPlugin] = []
    private(set) var claudeCode: [ClaudeCodePlugin] = []
    private(set) var marketplaces: [ClaudeMarketplace] = []
    private(set) var suggested: [ClaudeMarketplaceList.Suggestion] = []
    private(set) var choice: ClaudePluginChoice?
    private(set) var updates: [String: ClaudePluginUpdates.Update] = [:]
    private(set) var hasLoaded = false
    private(set) var isWorking = false
    /// The marketplaces are being looked up; an empty list is not the answer yet.
    private(set) var isLooking = false
    private(set) var failure: String?
    /// What is being fetched, for the spinner in its row.
    private(set) var opening: ClaudePluginRequest?
    private let runner = SetupRunner()
    private var updateCheck: Task<Void, Never>?

    var trimmedQuery: String { query.trimmingCharacters(in: .whitespacesAndNewlines) }

    /// `owner/repository` or a link to it; no plugin name has a slash.
    static func isAddress(_ text: String) -> Bool {
        text.contains("/") && !text.contains(where: \.isWhitespace)
    }

    /// The address in the field, until its plugins are listed.
    var address: ClaudePluginRequest? {
        choice == nil && Self.isAddress(trimmedQuery) ? ClaudePluginRequest(url: trimmedQuery) : nil
    }

    var isSearching: Bool { !trimmedQuery.isEmpty }

    var rows: [OfferRow] {
        if let choice {
            return choice.plugins.map { offer in
                row(offer, marketplace: choice.marketplace, url: offer.url ?? choice.url, shown: nil)
            }
        }
        guard address == nil else { return [] }
        let sources = marketplaces.filter { marketplace == nil || $0.name == marketplace }
        let all = sources.flatMap { source in
            source.plugins.filter { $0.matches(trimmedQuery) }.map { offer in
                row(offer, marketplace: source.name, url: offer.url, shown: sources.count > 1 ? source.name : nil)
            }
        }
        guard isSearching else { return all }
        // A plugin called what was typed stands above one that only mentions it.
        let named = all.filter { $0.offer.title.localizedStandardContains(trimmedQuery) }
        return named + all.filter { !$0.offer.title.localizedStandardContains(trimmedQuery) }
    }

    private func row(_ offer: ClaudePluginOffer, marketplace: String?, url: String?, shown: String?) -> OfferRow {
        OfferRow(
            offer: offer,
            request: url.map { ClaudePluginRequest(url: $0, marketplace: marketplace, plugin: marketplace == nil ? nil : offer.name) },
            marketplace: shown,
            isInstalled: installed.contains { $0.name == offer.name } || claudeCode.contains { $0.name == offer.name }
        )
    }

    /// The listed address is a marketplace that is not in the list yet.
    var canKeepChoice: Bool {
        guard let choice, choice.marketplace != nil else { return false }
        return !marketplaces.contains { $0.repo?.lowercased() == choice.repo.lowercased() }
    }

    var ownMarketplace: ClaudeMarketplace? { marketplaces.first { $0.name == marketplace && $0.isOwn } }

    func load(_ api: ClaudePluginServing) {
        run {
            try await self.reload(api)
            self.checkForUpdates(api)
        }
    }

    private func reload(_ api: ClaudePluginServing) async throws {
        let answer = try await api.installedClaudePlugins()
        installed = answer.plugins
        claudeCode = answer.claudeCode
        let list = try await api.claudeMarketplaces()
        marketplaces = list.marketplaces
        suggested = list.suggested
        if !marketplaces.contains(where: { $0.name == marketplace }) { marketplace = nil }
        hasLoaded = true
    }

    /// Asks the network, so the page does not wait for it.
    private func checkForUpdates(_ api: ClaudePluginServing) {
        updateCheck?.cancel()
        isLooking = true
        updateCheck = Task {
            defer { if !Task.isCancelled { isLooking = false } }
            guard let found = try? await api.claudePluginUpdates(refresh: false), !Task.isCancelled else { return }
            show(found)
            if found.newMarketplaces?.isEmpty == false { try? await reload(api) }
        }
    }

    private func show(_ found: ClaudePluginUpdates) {
        updates = Dictionary(found.updates.map { ($0.name, $0) }, uniquingKeysWith: { first, _ in first })
    }

    /// "Look for new plugins": the lists and the installed plugins' versions.
    func refresh(_ api: ClaudePluginServing, appState: MokunAppState) {
        run {
            let found = try await api.claudePluginUpdates(refresh: true)
            try await self.reload(api)
            self.show(found)
            if let first = found.failed.first {
                appState.showToast(String(localized: "Could not check \(first.name) for a new version"), isError: true)
            } else if found.updates.isEmpty {
                appState.showToast(String(localized: "The lists and your plugins are up to date"), isError: false)
            }
        }
    }

    func open(_ request: ClaudePluginRequest, api: ClaudePluginServing) {
        guard opening == nil else { return }
        opening = request
        let asked = query
        run {
            defer { self.opening = nil }
            switch try await api.previewClaudePlugin(request) {
            case .preview(let preview): self.opened = Opened(request: request, preview: preview)
            case .choice(let choice): if self.query == asked { self.choice = choice }
            }
        }
    }

    /// The runtime refuses content that changed since the sheet opened.
    func install(_ plugin: Opened, allowHooks: Bool, api: ClaudePluginServing, appState: MokunAppState) {
        let preview = plugin.preview
        run {
            try await api.installClaudePlugin(plugin.request, expectedDigest: preview.digest, allowHooks: allowHooks)
            self.opened = nil
            self.query = ""
            self.updates[preview.name] = nil
            try await self.reload(api)
            appState.showToast(
                preview.updates == nil
                    ? String(localized: "Installed plugin \(preview.name)")
                    : String(localized: "Updated plugin \(preview.name)"),
                isError: false
            )
        }
    }

    func setHooks(_ plugin: MokunPlugin, allowed: Bool, api: ClaudePluginServing) {
        run {
            try await api.setMokunPluginHooks(name: plugin.name, allowed: allowed)
            try await self.reload(api)
        }
    }

    func uninstall(_ plugin: MokunPlugin, api: ClaudePluginServing, appState: MokunAppState) {
        run {
            try await api.uninstallMokunPlugin(name: plugin.name)
            try await self.reload(api)
            appState.showToast(String(localized: "Removed plugin \(plugin.name)"), isError: false)
        }
    }

    func addMarketplace(url: String, api: ClaudePluginServing) {
        run {
            let name = try await api.addClaudeMarketplace(url: url)
            self.isAddingMarketplace = false
            self.query = ""
            try await self.reload(api)
            self.marketplace = self.marketplaces.contains { $0.name == name } ? name : nil
        }
    }

    func removeMarketplace(_ name: String, api: ClaudePluginServing) {
        run {
            try await api.removeClaudeMarketplace(name: name)
            try await self.reload(api)
        }
    }

    func clearFailure() { failure = nil }

    func cancelPendingWork() {
        runner.cancel()
        updateCheck?.cancel()
        isWorking = false
        opening = nil
    }

    private func run(_ body: @escaping @MainActor () async throws -> Void) {
        runner.run(body, working: { [weak self] in self?.isWorking = $0 }, failure: { [weak self] in self?.failure = $0 })
    }
}
