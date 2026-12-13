// Views/Providers/ProviderStatusText.swift
// The state words of a provider: the source list's second line, the detail header's status and the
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

    static func kindWord(_ row: ProviderSourceRow) -> String {
        switch row.kind {
        case .local: return String(localized: "On this Mac", comment: "Provider kind: a model server on this computer")
        case .apiKey: return String(localized: "API key")
        case .plan: return String(localized: "\(row.name) plan", comment: "Provider kind: the sign-in uses a subscription, e.g. ChatGPT plan")
        case .custom: return String(localized: "Custom endpoint")
        }
    }

    /// Second line of a source-list row. A credential problem outranks a reachability one; a provider with
    /// nothing checked yet asks for models before it reads as ready.
    static func line(_ row: ProviderSourceRow, now: Date = Date()) -> ProviderStatusLine {
        switch row.credential {
        case .rejected:
            return ProviderStatusLine(text: joined(String(localized: "Key rejected"), paused(row)), tone: .danger)
        case .expired:
            return ProviderStatusLine(text: joined(String(localized: "Sign-in expired"), paused(row)), tone: .danger)
        case .missing:
            let word = row.kind == .plan ? String(localized: "Sign-in needed") : String(localized: "Needs an API key")
            return ProviderStatusLine(text: joined(word, paused(row)), tone: .warning)
        case .ok, .notRequired:
            break
        }
        if let catalog = row.catalog {
            switch catalog.state {
            case .unreachable:
                return ProviderStatusLine(text: joined(kindWord(row), String(localized: "unreachable", comment: "Provider row state, lowercase after the kind")), tone: .danger)
            case .stale:
                return ProviderStatusLine(text: ProviderCatalogPresentation.chipText(catalog, now: now), tone: .warning)
            case .ok, .unchecked:
                break
            }
        }
        if row.modelCount == 0 {
            return ProviderStatusLine(text: String(localized: "Choose models"), tone: .accent)
        }
        return ProviderStatusLine(text: joined(kindWord(row), modelCount(row.modelCount)), tone: .neutral)
    }

    private static func paused(_ row: ProviderSourceRow) -> String? {
        row.pausedCount > 0 ? pausedCount(row.pausedCount) : nil
    }

    private static func joined(_ parts: String?...) -> String {
        parts.compactMap { $0 }.joined(separator: " · ")
    }

    /// The composer's warning when the provider chats run on has no working credential.
    static func pausedWarning(providerName: String, credential: ConnectedProviderRow.Credential) -> String {
        switch credential {
        case .rejected: return String(localized: "\(providerName) rejected its key. Its models are paused until a working key is saved.")
        case .expired: return String(localized: "The \(providerName) sign-in expired. Its models are paused until you sign in again.")
        default: return String(localized: "\(providerName) needs an API key. Its models are paused until one is saved.")
        }
    }

    /// "Splash, Custom endpoint · 5 models, in use" — what VoiceOver reads for a row (selection is its trait).
    static func spoken(_ row: ProviderSourceRow) -> String {
        var parts = [row.name, line(row).text]
        if row.isLive { parts.append(String(localized: "In use")) }
        return parts.joined(separator: ", ")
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
        if let catalog = row.catalog, catalog.state == .unreachable || catalog.state == .stale {
            return ProviderStatusLine(text: ProviderCatalogPresentation.chipText(catalog, now: now), tone: catalog.state == .stale ? .warning : .danger)
        }
        if row.kind == .apiKey, listed > 0 {
            return ProviderStatusLine(text: String(localized: "Key works · \(listed) models listed"), tone: .neutral)
        }
        if let catalog = row.catalog, catalog.state == .ok {
            return ProviderStatusLine(text: ProviderCatalogPresentation.chipText(catalog, now: now), tone: .neutral)
        }
        return ProviderStatusLine(text: String(localized: "Connected"), tone: .neutral)
    }
}
