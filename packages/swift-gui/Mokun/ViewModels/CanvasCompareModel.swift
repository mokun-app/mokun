import Foundation
import Observation

// "Compare with the running app" in the Canvas of a code mockup (`compareMockupWithApp`).
// The runtime owns the comparison and the address policy; this decodes its answer into one of
// three outcomes, words each difference in plain language and keeps the one state machine behind
// the panel. A host that is not this computer answers `needsConfirmation`; the user's
// confirmation sends the request again. Tauri mirrors it in `domain/compare-app.ts` and
// `use-canvas-compare.tsx`.

/// One difference of the comparison: what each side uses at a subject's property.
/// A word this client does not know reads as nil; the line then names no element.
struct CompareDifference: Equatable, Sendable {
    enum Subject: String, CaseIterable, Sendable {
        case heading, button, input, link, text, navigation, header, footer, card, page

        var label: String {
            switch self {
            case .heading: String(localized: "Heading")
            case .button: String(localized: "Button")
            case .input: String(localized: "Field")
            case .link: String(localized: "Page link")
            case .text: String(localized: "Text")
            case .navigation: String(localized: "Navigation")
            case .header: String(localized: "Header")
            case .footer: String(localized: "Footer")
            case .card: String(localized: "Card")
            case .page: String(localized: "Page")
            }
        }
    }

    enum Property: String, CaseIterable, Sendable {
        case textColor, backgroundColor, borderColor, accentColor, font, textSize, textWeight
        case verticalSpacing, horizontalSpacing, spacing, spacingGrid, cornerRadius

        var label: String {
            switch self {
            case .textColor: String(localized: "text color")
            case .backgroundColor: String(localized: "background color")
            case .borderColor: String(localized: "border color")
            case .accentColor: String(localized: "accent color")
            case .font: String(localized: "font")
            case .textSize: String(localized: "text size")
            case .textWeight: String(localized: "text weight")
            case .verticalSpacing: String(localized: "vertical spacing")
            case .horizontalSpacing: String(localized: "horizontal spacing")
            case .spacing: String(localized: "spacing")
            case .spacingGrid: String(localized: "spacing grid")
            case .cornerRadius: String(localized: "corner radius")
            }
        }
    }

    let subject: Subject?
    let property: Property?
    let mockup: String
    let app: String

    /// "Button: background color differs (mockup #… · app #…)".
    var line: String {
        guard let subject, let property else {
            return String(localized: "Other difference (mockup \(mockup) · app \(app))")
        }
        return String(localized: "\(subject.label): \(property.label) differs (mockup \(mockup) · app \(app))")
    }

    /// The same difference worded for a page against its earlier picture.
    var beforeAfterLine: String {
        guard let subject, let property else {
            return String(localized: "Other difference (before \(mockup) · now \(app))")
        }
        return String(localized: "\(subject.label): \(property.label) differs (before \(mockup) · now \(app))")
    }
}

/// What one comparison came to.
enum CanvasCompareOutcome: Equatable, Sendable {
    struct Compared: Equatable, Sendable {
        let appUrl: String
        /// The mockup and the running app at the same size.
        let mockupPng: Data
        let appPng: Data
        let differences: [CompareDifference]
        /// Differences the runtime left out (over its cap).
        let omitted: Int
    }

    case compared(Compared)
    /// The address is not on this computer: the user confirms the host, then it is sent again.
    case needsConfirmation(host: String)
    case failed(String)

    /// The outcome an answer of `compareMockupWithApp` amounts to; `raw` is nil for an answer that never came.
    static func decode(_ raw: Any?) -> CanvasCompareOutcome {
        let fallback = String(localized: "Request failed.")
        guard let result = raw as? [String: Any] else { return .failed(fallback) }
        guard result["success"] as? Bool == true else {
            if result["code"] as? String == "compare_host_unconfirmed", let host = result["host"] as? String {
                return .needsConfirmation(host: host)
            }
            return .failed((result["error"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? fallback)
        }
        guard let listed = result["differences"] as? [[String: Any]],
              let appUrl = result["appUrl"] as? String,
              let mockupPng = (result["mockupPngBase64"] as? String).flatMap({ Data(base64Encoded: $0) }),
              let appPng = (result["appPngBase64"] as? String).flatMap({ Data(base64Encoded: $0) })
        else { return .failed(fallback) }
        let omitted = (result["omitted"] as? NSNumber)?.intValue ?? 0
        let differences = listed.compactMap { entry -> CompareDifference? in
            guard let mockup = entry["mockup"] as? String, let app = entry["app"] as? String else { return nil }
            return CompareDifference(
                subject: (entry["subject"] as? String).flatMap(CompareDifference.Subject.init(rawValue:)),
                property: (entry["property"] as? String).flatMap(CompareDifference.Property.init(rawValue:)),
                mockup: mockup, app: app)
        }
        return .compared(
            Compared(appUrl: appUrl, mockupPng: mockupPng, appPng: appPng, differences: differences, omitted: omitted))
    }
}

/// The runtime call behind a comparison (`MokunAPIService` is the one implementation).
@MainActor
protocol CanvasCompareClient: AnyObject {
    func compareMockupWithApp(
        ref: String, address: String, device: String, confirmedHost: String?, sessionId: String
    ) async -> CanvasCompareOutcome
}

@MainActor
@Observable
final class CanvasCompareModel {
    enum Status: Equatable {
        case idle
        case running
        case confirm(host: String)
        case failed(String)
        case done(CanvasCompareOutcome.Compared)
    }

    /// Most addresses the panel offers.
    nonisolated static let maxRemembered = 5
    /// Pages asked for: more than shown, since a page can repeat under another title.
    nonisolated static let recentLimit = 20

    var address = ""
    private(set) var status: Status = .idle
    /// The project's recent pages (the runtime's store), newest first.
    private(set) var remembered: [String] = []
    /// The page the panel is open for; another pinned page closes it.
    private(set) var shownPage: String?

    /// A newer request wins; an answer to an older one is dropped.
    private var ticket = 0
    @ObservationIgnored private var loadTicket = 0
    /// The read of the recent pages in flight (tests wait on it).
    @ObservationIgnored private(set) var loading: Task<Void, Never>?
    @ObservationIgnored private let defaults: UserDefaults
    @ObservationIgnored private weak var recents: BrowserRecentPagesClient?

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
    }

    func isShown(for page: String?) -> Bool {
        shownPage != nil && shownPage == page
    }

    func open(page: String, workspaceRoot: String?, sessionId: String?, recents: BrowserRecentPagesClient?) {
        self.recents = recents
        remembered = []
        status = .idle
        shownPage = page
        loadTicket += 1
        let mine = loadTicket
        loading = Task { [weak self] in
            await self?.loadRemembered(workspaceRoot: workspaceRoot, sessionId: sessionId, ticket: mine)
        }
    }

    /// Reads the recent pages; a list the earlier versions kept in `UserDefaults` goes over once, then is dropped.
    private func loadRemembered(workspaceRoot: String?, sessionId: String?, ticket mine: Int) async {
        let key = workspaceRoot.map(MokunDefaultsKey.compareAddresses(workspace:))
        let legacy = key.flatMap { defaults.stringArray(forKey: $0) } ?? []
        let answer = await recents?.browserPaneRecentPages(
            limit: Self.recentLimit, add: Self.legacyPages(legacy), sessionId: sessionId)
        guard mine == loadTicket else { return }
        guard let answer else {
            remembered = Array(legacy.prefix(Self.maxRemembered))
            return
        }
        if answer.persisted, let key { defaults.removeObject(forKey: key) }
        remembered = Self.addresses(of: answer.pages)
    }

    func close() {
        ticket += 1
        loadTicket += 1
        shownPage = nil
    }

    func cancelConfirmation() {
        status = .idle
    }

    /// Sends the request (`confirmedHost` once the user agreed to open a host that is not this computer).
    func compare(
        ref: String, device: String, confirmedHost: String? = nil, sessionId: String,
        client: any CanvasCompareClient
    ) async {
        let trimmed = address.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        ticket += 1
        let mine = ticket
        status = .running
        let outcome = await client.compareMockupWithApp(
            ref: ref, address: trimmed, device: device, confirmedHost: confirmedHost, sessionId: sessionId)
        guard mine == ticket else { return }
        switch outcome {
        case .needsConfirmation(let host):
            status = .confirm(host: host)
        case .failed(let message):
            status = .failed(message)
        case .compared(let compared):
            remembered = Self.remembered(remembered, adding: trimmed)
            status = .done(compared)
            let recents = recents
            Task { _ = await recents?.browserPaneRecentPages(limit: nil, add: [BrowserRecentPage(url: trimmed)], sessionId: sessionId) }
        }
    }

    /// The addresses with `address` first and any earlier copy of it dropped; a blank address is not remembered.
    nonisolated static func remembered(_ list: [String], adding address: String) -> [String] {
        let trimmed = address.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return list }
        return Array(([trimmed] + list.filter { $0 != trimmed }).prefix(maxRemembered))
    }

    /// What the runtime holds, as addresses: newest first, each once, at most `maxRemembered`.
    nonisolated static func addresses(of pages: [BrowserRecentPage]) -> [String] {
        var seen = Set<String>()
        return Array(pages.map(\.url).filter { seen.insert($0).inserted }.prefix(maxRemembered))
    }

    /// The old per-workspace list (newest first) as `add` takes it: oldest first, so the newest stays the latest.
    nonisolated static func legacyPages(_ addresses: [String]) -> [BrowserRecentPage] {
        addresses.reversed().map { BrowserRecentPage(url: $0) }
    }

    /// The device a request names: `fit` is the default window, which the runtime reads as no device.
    nonisolated static func wireDevice(_ deviceId: String) -> String? {
        deviceId == "fit" ? nil : deviceId
    }
}
