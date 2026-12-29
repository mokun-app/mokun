import SwiftUI

/// The page's own design tokens as live controls — colors as pickers, lengths and numbers as sliders, the
/// rest as text. Changes preview live and are written as the user rests (`DesignEditStore`).
/// Mirrors Tauri `DesignSettingsPanel.tsx`.
struct DesignPageTokensSection: View {
    let store: DesignEditStore

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            ForEach(store.tokens) { token in tokenRow(token) }
        }
    }

    @ViewBuilder
    private func tokenRow(_ token: DesignToken) -> some View {
        let value = store.tokenValue(token)
        HStack(spacing: 8) {
            Text(token.name)
                .font(MokunType.chrome(MokunType.caption, weight: token.edited ? .semibold : .regular))
                .foregroundStyle(MokunTheme.inkSecondary)
                .lineLimit(1)
                .frame(width: 120, alignment: .leading)
                .help(token.name)
            switch token.kind {
            case .color:
                ColorPicker(token.name, selection: Binding(
                    get: { DesignCSSColor.color(value) ?? .clear },
                    set: { store.setToken(token.name, DesignCSSColor.hex($0)) }
                ), supportsOpacity: false)
                .labelsHidden()
                Text(value).font(MokunType.chrome(MokunType.caption)).foregroundStyle(MokunTheme.inkMuted).lineLimit(1)
            case .length, .number:
                let parsed = DesignTokenNumber(value)
                Slider(
                    value: Binding(get: { parsed.number }, set: { store.setToken(token.name, parsed.with($0)) }),
                    in: parsed.range
                )
                Text(value).font(MokunType.chrome(MokunType.caption)).monospacedDigit().foregroundStyle(MokunTheme.inkMuted)
            case .text:
                TextField(token.name, text: Binding(get: { value }, set: { store.setToken(token.name, $0) }))
                    .mokunTextFieldChrome(height: MokunControlSize.compactIcon)
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel(token.name)
    }
}

/// A number with its unit (`16px`, `1.5rem`, `0.8`); the slider spans 0 to three times
/// the declared value — room to grow and shrink around what the page chose.
struct DesignTokenNumber {
    let number: Double
    let unit: String

    init(_ css: String) {
        let trimmed = css.trimmingCharacters(in: .whitespaces)
        let digits = trimmed.prefix { "-0123456789.".contains($0) }
        number = Double(digits) ?? 0
        unit = String(trimmed.dropFirst(digits.count))
    }

    var range: ClosedRange<Double> { 0...max(abs(number) * 3, 1) }

    func with(_ value: Double) -> String {
        let rounded = unit.isEmpty || unit == "rem" || unit == "em" ? (value * 100).rounded() / 100 : value.rounded()
        let text = rounded == rounded.rounded() ? String(Int(rounded)) : String(rounded)
        return text + unit
    }
}

/// Reads the page's tokens and declared controls while the page is the panel's subject (no element picked),
/// again after each write of it and when its session ended under it (a comparison opened); leaving ends the read.
struct DesignPageTokenReading: ViewModifier {
    let store: DesignEditStore
    /// The page's last write.
    let written: Double?

    private struct ReadKey: Equatable {
        let page: DesignActionTarget?
        let written: Double?
    }

    func body(content: Content) -> some View {
        content
            .task(id: ReadKey(page: store.page, written: written)) { await store.startTweaks() }
            .onChange(of: store.mode) { _, mode in
                if mode == .off { Task { await store.startTweaks() } }
            }
            .onDisappear { if store.mode == .tweaking { store.end() } }
    }
}
