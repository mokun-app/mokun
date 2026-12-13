import Foundation
import LocalAuthentication
import Observation

/// The browser pane's "Import cookies from your browser" dialog. The runtime
/// owns everything that matters — which browsers exist, reading and
/// decrypting their cookies, the shared jar, whether to offer at all
/// (`browserPane.cookieImport`); this store only walks the user through it:
/// choose a browser → confirm with Touch ID → pick websites → import.
///
/// Opens by itself once when the runtime offers (`offer`), else from the
/// pane's menu. Closing without importing answers the offer ("Not now"), so
/// the pane never asks again on its own.
@MainActor
@Observable
final class BrowserCookieImportStore {
    enum Step: Equatable {
        case choose
        case scanning
        case sites
        case importing
    }

    private(set) var isPresented = false
    private(set) var step: Step = .choose
    private(set) var sources: [BrowserCookieSource] = []
    var selectedSourceId: String?
    var persist = true
    private(set) var persistAvailable = true
    private(set) var isLoadingSources = false
    private(set) var sites: [BrowserCookieSite] = []
    var selectedSites: Set<String> = []
    var filter = ""
    private(set) var unreadable = 0
    var failure: String?

    @ObservationIgnored weak var client: BrowserCookieImportClient?
    /// Touch ID (or the login password): true when the user confirmed.
    @ObservationIgnored var authenticate: (String) async -> Bool = BrowserCookieImportStore.deviceOwnerAuthentication
    @ObservationIgnored private var sessionId: String?
    @ObservationIgnored private var token: String?
    /// The runtime's offer was shown in this app run (its scalar may lag the answer).
    @ObservationIgnored private var offerShown = false
    @ObservationIgnored private var work: Task<Void, Never>?

    var selectedSource: BrowserCookieSource? {
        sources.first { $0.id == selectedSourceId } ?? sources.first
    }

    var visibleSites: [BrowserCookieSite] {
        let query = filter.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !query.isEmpty else { return sites }
        return sites.filter { $0.site.localizedCaseInsensitiveContains(query) }
    }

    var isBusy: Bool { step == .scanning || step == .importing || isLoadingSources }

    // MARK: Open / close

    /// The runtime offers the import (`cookieImport == "offer"`) while the pane is on screen.
    func observeOffer(_ cookieImport: String?, paneVisible: Bool, sessionId: String?) {
        guard cookieImport == "offer", paneVisible, !offerShown, !isPresented else { return }
        offerShown = true
        present(sessionId: sessionId)
    }

    func present(sessionId: String?) {
        cancelPendingWork()
        self.sessionId = sessionId
        step = .choose
        sites = []
        selectedSites = []
        filter = ""
        unreadable = 0
        failure = nil
        token = nil
        isPresented = true
        loadSources()
    }

    /// "Not now" / Cancel: answers the offer; the menu still reaches the dialog.
    func close() {
        cancelPendingWork()
        isPresented = false
        step = .choose
        token = nil
        let sessionId = sessionId
        Task { [client] in _ = await client?.browserPaneCookies(["action": "dismiss"], sessionId: sessionId) }
    }

    func cancelPendingWork() {
        work?.cancel()
        work = nil
        isLoadingSources = false
    }

    // MARK: Steps

    private func loadSources() {
        isLoadingSources = true
        let sessionId = sessionId
        work = Task { [weak self, client] in
            let answer = await client?.browserPaneCookies(["action": "sources"], sessionId: sessionId)
                ?? .failure(String(localized: "The runtime is not connected."))
            guard let self, !Task.isCancelled else { return }
            self.isLoadingSources = false
            guard answer.success else {
                self.failure = answer.error ?? String(localized: "Your browsers could not be listed.")
                return
            }
            self.sources = answer.sources ?? []
            if self.selectedSourceId.map({ id in !self.sources.contains { $0.id == id } }) ?? true {
                self.selectedSourceId = self.sources.first?.id
            }
            if let status = answer.status {
                self.persistAvailable = status.persistAvailable
                self.persist = status.persistAvailable && (status.persist || status.cookies == 0)
            }
            if self.sources.isEmpty { self.failure = String(localized: "No browser with cookies was found on this Mac.") }
        }
    }

    /// Touch ID, then the runtime reads the browser (macOS may ask to unlock its key).
    func continueToSites() {
        guard let source = selectedSource, step == .choose else { return }
        failure = nil
        step = .scanning
        let sessionId = sessionId
        work = Task { [weak self, client] in
            guard let self else { return }
            guard await self.authenticate(String(localized: "import your sign-ins from \(source.browserName)", comment: "Touch ID reason: completes 'Mokun is trying to …'")) else {
                guard !Task.isCancelled else { return }
                self.step = .choose
                return
            }
            // Touch ID can be confirmed after the dialog was cancelled: nothing is read then.
            guard !Task.isCancelled else { return }
            let answer = await client?.browserPaneCookies(
                ["action": "scan", "sourceId": source.id], sessionId: sessionId
            ) ?? .failure(String(localized: "The runtime is not connected."))
            guard !Task.isCancelled else { return }
            guard answer.success, let token = answer.token else {
                self.step = .choose
                self.failure = answer.error ?? String(localized: "\(source.browserName)'s cookies could not be read.")
                return
            }
            self.token = token
            self.sites = answer.sites ?? []
            self.unreadable = answer.unreadable ?? 0
            self.selectedSites = []
            self.step = .sites
        }
    }

    func setAllVisible(_ selected: Bool) {
        let visible = Set(visibleSites.map(\.site))
        if selected { selectedSites.formUnion(visible) } else { selectedSites.subtract(visible) }
    }

    /// Imports the chosen sites; `onImported` runs after the dialog closed.
    func importSelected(onImported: @escaping @MainActor () -> Void) {
        guard step == .sites, let token, !selectedSites.isEmpty else { return }
        failure = nil
        step = .importing
        let params: [String: Any] = [
            "action": "import",
            "token": token,
            "sites": Array(selectedSites).sorted(),
            "persist": persist && persistAvailable
        ]
        let sessionId = sessionId
        work = Task { [weak self, client] in
            let answer = await client?.browserPaneCookies(params, sessionId: sessionId)
                ?? .failure(String(localized: "The runtime is not connected."))
            guard let self, !Task.isCancelled else { return }
            guard answer.success else {
                // An expired scan cannot be retried; start over from the browser choice.
                self.step = answer.code == "expired_scan" ? .choose : .sites
                self.failure = answer.error ?? String(localized: "The sign-ins could not be imported.")
                return
            }
            self.isPresented = false
            self.step = .choose
            self.token = nil
            onImported()
        }
    }

    /// Signs the pane out of every website (the shared jar and open pages).
    func signOutEverywhere(sessionId: String?) async -> String? {
        let answer = await client?.browserPaneCookies(["action": "clear"], sessionId: sessionId)
            ?? .failure(String(localized: "The runtime is not connected."))
        return answer.success ? nil : (answer.error ?? String(localized: "The browser could not sign out."))
    }

    // MARK: Touch ID

    /// Touch ID where available, the login password otherwise.
    nonisolated static func deviceOwnerAuthentication(_ reason: String) async -> Bool {
        let context = LAContext()
        var error: NSError?
        guard context.canEvaluatePolicy(.deviceOwnerAuthentication, error: &error) else { return false }
        return (try? await context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: reason)) ?? false
    }
}
