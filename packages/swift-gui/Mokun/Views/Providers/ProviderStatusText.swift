// Views/Providers/ProviderStatusText.swift
// The state words of a provider: the source list's trailing word, the detail header's status and the
// VoiceOver summary. Colour only ever comes with these words (A3).

import SwiftUI

enum ProviderStatusTone: Equatable {
    case neutral, accent, warning, danger

    var color: Color {
        switch self {
        case .neutral: return MokunTheme.inkSecondary
        case .accent: return MokunTheme.accent
        case .warning: return MokunTheme.warning
        case .danger: return MokunTheme.danger
        }
    }

    var isProblem: Bool { self == .warning || self == .danger }
}

struct ProviderStatusLine: Equatable {
    let text: String
    let tone: ProviderStatusTone
}

enum ProviderStatusText {
    static func modelCount(_ count: Int) -> String {
        String(localized: "\(count) models", comment: "Local model server: number of models listed")
    }

    static func pausedCount(_ count: Int) -> String {
        String(localized: "\(count) models paused", comment: "Provider row: checked models waiting for a working key")
    }

    /// Whether the source list shows the provider as offline: its catalog is unreachable and no credential
    /// problem outranks that.
    static func isOffline(_ row: ProviderSourceRow) -> Bool {
        !row.credential.pausesModels && row.catalog?.state == .unreachable
    }

    /// What replaces the model count at the end of a source-list row, or nil while nothing needs doing. A
    /// credential problem outranks Offline, Offline outranks a provider with no models checked yet.
    static func trailing(_ row: ProviderSourceRow) -> ProviderStatusLine? {
        switch row.credential {
        case .rejected: return ProviderStatusLine(text: String(localized: "Key rejected"), tone: .danger)
        case .expired: return ProviderStatusLine(text: String(localized: "Sign-in expired"), tone: .danger)
        case .missing:
            let word = row.kind == .plan ? String(localized: "Sign-in needed") : String(localized: "Key missing")
            return ProviderStatusLine(text: word, tone: .warning)
        case .ok, .notRequired: break
        }
        if isOffline(row) { return ProviderStatusLine(text: String(localized: "Offline", comment: "Provider model catalog status"), tone: .danger) }
        if row.modelCount == 0, row.id == LocalEngineChoices.providerId {
            return ProviderStatusLine(text: String(localized: "No models", comment: "Providers list: Mokun's own engine without a model"), tone: .neutral)
        }
        if row.modelCount == 0 { return ProviderStatusLine(text: String(localized: "Choose models"), tone: .accent) }
        return nil
    }

    /// The composer's warning when the provider chats run on has no working credential.
    static func pausedWarning(providerName: String, credential: ConnectedProviderRow.Credential) -> String {
        switch credential {
        case .rejected: return String(localized: "\(providerName) rejected its key. Its models are paused until a working key is saved.")
        case .expired: return String(localized: "The \(providerName) sign-in expired. Its models are paused until you sign in again.")
        default: return String(localized: "\(providerName) needs an API key. Its models are paused until one is saved.")
        }
    }

    /// "Splash, 5 models" — what VoiceOver reads for a row (selection is its trait).
    static func spoken(_ row: ProviderSourceRow) -> String {
        "\(row.name), \(trailing(row)?.text ?? modelCount(row.modelCount))"
    }

    /// Detail header status: the one sentence under the name, with the listing facts when they are known.
    static func header(_ row: ProviderSourceRow?, listed: Int, isChecking: Bool, now: Date = Date()) -> ProviderStatusLine {
        guard let row else { return ProviderStatusLine(text: String(localized: "Not set up yet"), tone: .neutral) }
        if isChecking { return ProviderStatusLine(text: String(localized: "Checking…"), tone: .neutral) }
        switch row.credential {
        case .rejected: return ProviderStatusLine(text: String(localized: "Key rejected"), tone: .danger)
        case .expired: return ProviderStatusLine(text: String(localized: "Sign-in expired"), tone: .danger)
        case .missing:
            let word = row.modelCount == 0 ? String(localized: "Not set up yet") : String(localized: "Needs an API key")
            return ProviderStatusLine(text: word, tone: row.modelCount == 0 ? .neutral : .warning)
        case .ok, .notRequired: break
        }
        if let catalog = row.catalog, catalog.state == .unreachable {
            return ProviderStatusLine(text: ProviderCatalogPresentation.chipText(catalog, now: now), tone: .danger)
        }
        if row.kind == .apiKey, listed > 0 {
            return ProviderStatusLine(text: String(localized: "Key works · \(listed) models listed"), tone: .neutral)
        }
        if let catalog = row.catalog, catalog.state == .ok || catalog.state == .stale {
            return ProviderStatusLine(text: ProviderCatalogPresentation.chipText(catalog, now: now), tone: .neutral)
        }
        return ProviderStatusLine(text: String(localized: "Connected"), tone: .neutral)
    }
}
