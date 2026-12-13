// Views/ProviderRowViews.swift
// Catalog-status copy, provider icon, credential field and the model limits of the Providers pane.

import SwiftUI

// ── Catalog status ────────────────────────────────────────────────────────────

/// Copy for the runtime's `providerCatalogStatus` rows. The state itself is
/// the runtime's verdict and is never re-derived here.
enum ProviderCatalogPresentation {
    /// The default provider's row when its last model listing failed.
    static func unreachableDefault(_ rows: [ProviderCatalogStatusRow]) -> ProviderCatalogStatusRow? {
        rows.first { $0.isDefault && $0.state == .unreachable }
    }

    static func tint(_ state: ProviderCatalogStatusRow.State) -> Color {
        switch state {
        case .ok: return MokunTheme.inkSecondary
        case .stale: return MokunTheme.warning
        case .unreachable: return MokunTheme.danger
        case .unchecked: return MokunTheme.inkMuted
        }
    }

    static func tone(_ state: ProviderCatalogStatusRow.State) -> MokunChipTone {
        switch state {
        case .ok, .unchecked: return .neutral
        case .stale: return .warning
        case .unreachable: return .danger
        }
    }

    static func chipText(_ row: ProviderCatalogStatusRow, now: Date = Date()) -> String {
        switch row.state {
        case .ok:
            return String(localized: "Reachable", comment: "Provider model catalog status")
        case .stale:
            guard let fetched = row.catalogFetchedDate else {
                return String(localized: "Out of date", comment: "Provider model catalog status")
            }
            return String(
                localized: "Out of date since \(relative(fetched, now: now))",
                comment: "Provider model catalog status; the argument is a relative time such as '2 hours ago'"
            )
        case .unreachable:
            guard let fetched = row.catalogFetchedDate else {
                return String(localized: "Unreachable", comment: "Provider model catalog status")
            }
            return String(
                localized: "Unreachable · list from \(relative(fetched, now: now))",
                comment: "Provider model catalog status; the argument is a relative time such as '2 hours ago'"
            )
        case .unchecked:
            return String(localized: "Not checked", comment: "Provider model catalog status")
        }
    }

    static func warningTitle(providerName: String) -> String {
        String(localized: "Default provider \(providerName) is unreachable")
    }

    /// Tooltip of the composer's model pill: the banner's title and the runtime's last error.
    static func warningHelp(providerName: String, row: ProviderCatalogStatusRow) -> String {
        let error = row.lastError?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let title = warningTitle(providerName: providerName)
        return error.isEmpty ? title : title + "\n" + error
    }

    private static func relative(_ date: Date, now: Date) -> String {
        let formatter = RelativeDateTimeFormatter()
        formatter.unitsStyle = .full
        return formatter.localizedString(for: min(date, now), relativeTo: now)
    }
}

// ── Provider Icon View ────────────────────────────────────────────────────────
/// Renders either an SF Symbol or an asset-catalog icon with the correct
/// rendering mode and tinting based on whether the provider is currently active.
struct ProviderIconView: View {
    let icon: ProviderIcon
    let size: CGFloat
    let isActive: Bool
    /// Ink of a monochrome mark and of the symbol fallback; nil follows `isActive` (accent / muted).
    var monoTint: Color?

    private var tint: Color { monoTint ?? (isActive ? MokunTheme.accent : MokunTheme.inkMuted) }

    var body: some View {
        switch icon {
        case .system(let name):
            MokunSymbolImage(name: name, pointSize: size, weight: .medium)
                .foregroundStyle(tint)

        case .asset(let name, let isColor):
            if isColor {
                // Color icons: original rendering — no tinting
                Image(name)
                    .renderingMode(.original)
                    .resizable()
                    .scaledToFit()
                    .frame(width: size, height: size)
                    .opacity(isActive ? 1.0 : 0.55)
            } else {
                // Monochrome icons: template rendering — tint with accent/secondary
                Image(name)
                    .renderingMode(.template)
                    .resizable()
                    .scaledToFit()
                    .frame(width: size, height: size)
                    .foregroundStyle(tint)
            }
        }
    }
}

// ── Credential Field ───────────────────────────────────────────────────────────

struct ProviderField: View {
    let label: String
    var placeholder: String = ""
    var isSecret: Bool = false
    var monospaced: Bool = true
    @Binding var value: String

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(label)
                .font(MokunType.chrome(MokunType.body, weight: .semibold))
                .foregroundStyle(MokunTheme.inkSecondary)
            if isSecret {
                SecureField(placeholder, text: $value)
                    .mokunTextFieldChrome(monospaced: monospaced)
            } else {
                TextField(placeholder, text: $value)
                    .mokunTextFieldChrome(monospaced: monospaced)
            }
        }
    }
}

/// Token counts as people type and read them: `200k`, `1m`, `131072`.
enum ModelLimitsFormat {
    /// Above any real context window; keeps typed garbage ("inf", "1e30") out of `Int`.
    private static let maxTokens = 1_000_000_000.0

    static func parse(_ text: String) -> Int? {
        let raw = text.trimmingCharacters(in: .whitespaces).lowercased().replacingOccurrences(of: "_", with: "")
        guard !raw.isEmpty else { return nil }
        let multiplier = raw.hasSuffix("m") ? 1_000_000 : raw.hasSuffix("k") ? 1_000 : 1
        let digits = multiplier == 1 ? raw : String(raw.dropLast())
        guard let value = Double(digits), value > 0 else { return nil }
        let product = (value * Double(multiplier)).rounded(.down)
        guard product.isFinite, product <= maxTokens, let tokens = Int(exactly: product) else { return nil }
        return tokens >= 1_024 ? tokens : nil
    }

    static func format(_ tokens: Int?) -> String {
        guard let tokens else { return "" }
        if tokens % 1_000_000 == 0 { return "\(tokens / 1_000_000)m" }
        if tokens % 1_000 == 0 { return "\(tokens / 1_000)k" }
        return "\(tokens)"
    }

    /// The row's state line (P1): what is declared, nothing when automatic.
    static func summary(_ entry: EnabledProviderModel?) -> String? {
        guard let entry, entry.hasOverrides else { return nil }
        let parts = [
            entry.ref.map { "= \($0)" },
            entry.contextTokens.map { String(localized: "\(format($0)) context", comment: "Model limit: context window size") },
            entry.outputTokens.map { String(localized: "\(format($0)) output", comment: "Model limit: max output tokens") }
        ].compactMap { $0 }
        return parts.joined(separator: " · ")
    }
}

/// Per-model overrides of a checked model. Empty fields mean automatic.
struct ModelLimitsPopover: View {
    let model: String
    let overrides: EnabledProviderModel?
    let onSave: (Int?, Int?, String?) -> Void

    @State private var context = ""
    @State private var output = ""
    @State private var ref = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(model)
                .font(MokunType.mono(MokunType.body))
                .foregroundStyle(MokunTheme.ink)
                .lineLimit(1)
            ProviderField(label: String(localized: "Context window"), placeholder: String(localized: "Automatic"), value: $context)
            ProviderField(label: String(localized: "Max output"), placeholder: String(localized: "Automatic"), value: $output)
            ProviderField(label: String(localized: "Same model as"), placeholder: String(localized: "e.g. gpt-5.4"), value: $ref)
            Text("Accepts 200k, 1m or exact numbers. A smaller window the server loaded still wins.")
                .font(MokunType.chrome(MokunType.caption))
                .foregroundStyle(MokunTheme.inkSecondary)
                .fixedSize(horizontal: false, vertical: true)
            HStack {
                Button("Reset to automatic") { onSave(nil, nil, nil) }
                    .buttonStyle(MokunSecondaryButtonStyle())
                Spacer()
                Button("Done") {
                    onSave(ModelLimitsFormat.parse(context), ModelLimitsFormat.parse(output), ref)
                }
                .buttonStyle(MokunPrimaryButtonStyle(size: .medium))
                .keyboardShortcut(.defaultAction)
            }
        }
        .padding(16)
        .frame(width: 300)
        .onAppear {
            context = ModelLimitsFormat.format(overrides?.contextTokens)
            output = ModelLimitsFormat.format(overrides?.outputTokens)
            ref = overrides?.ref ?? ""
        }
    }
}
