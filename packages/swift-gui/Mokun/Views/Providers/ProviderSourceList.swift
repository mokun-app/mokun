// Views/Providers/ProviderSourceList.swift
// The left column of Settings › Providers: "All models", then the connected providers in the order they were
// added, then "Add provider". One Tab stop; the arrows, Home, End and typing a name move the selection, Return
// or → enters the detail, ⌫ asks to remove the selected provider.

import SwiftUI

enum ProviderSelection: Hashable {
    case allModels
    case provider(String)
}

enum ProviderListMetrics {
    static let width: CGFloat = 256
    static let iconSize: CGFloat = 18
}

struct ProviderSourceList: View {
    let rows: [ProviderSourceRow]
    let allModelsCount: Int
    let selection: ProviderSelection
    let onSelect: (ProviderSelection) -> Void
    let onAdd: () -> Void
    let onEnterDetail: () -> Void
    let onRemove: (String) -> Void
    var isFocused: FocusState<Bool>.Binding
    /// The wide layout's fixed column; nil takes the whole width (the narrow, two-level layout).
    var fixedWidth: CGFloat? = ProviderListMetrics.width

    @State private var typeAhead = ""
    @State private var typedAt = Date.distantPast

    private var order: [ProviderSelection] { [.allModels] + rows.map { .provider($0.id) } }

    var body: some View {
        VStack(spacing: 0) {
            ScrollView {
                VStack(alignment: .leading, spacing: 2) {
                    allModelsRow
                    Text("Connected")
                        .mokunTier(.group)
                        .padding(.horizontal, 10)
                        .padding(.top, 14)
                        .padding(.bottom, 4)
                        .accessibilityAddTraits(.isHeader)
                    ForEach(rows) { row in
                        ProviderSourceRowView(row: row, isSelected: selection == .provider(row.id), listHasFocus: isFocused.wrappedValue) {
                            onSelect(.provider(row.id))
                        }
                    }
                }
                .padding(.horizontal, 8)
                .padding(.top, 4)
            }
            .focusable()
            .focused(isFocused)
            .focusEffectDisabled()
            .onKeyPress(phases: [.down, .repeat], action: handleKey)
            .accessibilityElement(children: .contain)
            .accessibilityLabel(Text("Providers"))
            Button(action: onAdd) {
                Label("Add provider", systemImage: "plus")
            }
            .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
            .padding(10)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .frame(minWidth: fixedWidth, maxWidth: fixedWidth ?? .infinity)
    }

    private var allModelsRow: some View {
        let isSelected = selection == .allModels
        return HStack(spacing: 10) {
            MokunSymbolImage(name: "square.stack.3d.up", pointSize: MokunIconSize.control, weight: .medium)
                .foregroundStyle(isSelected ? MokunTheme.ink : MokunTheme.inkSecondary)
                .frame(width: ProviderListMetrics.iconSize)
                .accessibilityHidden(true)
            Text("All models")
                .font(MokunType.chrome(MokunType.body, weight: isSelected ? .semibold : .medium))
                .foregroundStyle(MokunTheme.ink)
            Spacer(minLength: 4)
            Text(allModelsCount, format: .number)
                .font(MokunType.chrome(MokunType.caption))
                .monospacedDigit()
                .foregroundStyle(MokunTheme.inkMuted)
        }
        .padding(.horizontal, 10)
        .frame(minHeight: MokunControlSize.compactIcon)
        .providerRowFill(isSelected: isSelected, hasFocus: isFocused.wrappedValue)
        .mokunTapAction(takesFocus: false) { onSelect(.allModels) }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text("All models"))
        .accessibilityValue(Text(allModelsCount, format: .number))
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }

    // MARK: - Keyboard

    private func handleKey(_ press: KeyPress) -> KeyPress.Result {
        guard !press.modifiers.contains(.command) else { return .ignored }
        let items = order
        let index = items.firstIndex(of: selection) ?? 0
        switch press.key {
        case .upArrow: select(items[max(0, index - 1)])
        case .downArrow: select(items[min(items.count - 1, index + 1)])
        case .home: select(items[0])
        case .end: select(items[items.count - 1])
        case .return, .rightArrow: onEnterDetail()
        case .delete, .deleteForward:
            guard case .provider(let id) = selection else { return .ignored }
            onRemove(id)
        default: return typeAheadSelect(press.characters)
        }
        return .handled
    }

    private func select(_ item: ProviderSelection) {
        onSelect(item)
    }

    /// Typing a name jumps to the first provider that starts with it, like Finder; a pause starts a new word.
    private func typeAheadSelect(_ characters: String) -> KeyPress.Result {
        guard let first = characters.first, first.isLetter || first.isNumber else { return .ignored }
        let now = Date()
        typeAhead = now.timeIntervalSince(typedAt) > 1 ? characters : typeAhead + characters
        typedAt = now
        guard let match = rows.first(where: { $0.name.localizedStandardRange(of: typeAhead, options: [.anchored, .caseInsensitive, .diacriticInsensitive]) != nil })
        else { return .handled }
        select(.provider(match.id))
        return .handled
    }
}

private extension String {
    func localizedStandardRange(of needle: String, options: String.CompareOptions) -> Range<String.Index>? {
        range(of: needle, options: options, locale: .current)
    }
}

extension View {
    /// The selected row's fill: the quiet selection tone, with an accent ring while the list holds the keyboard.
    func providerRowFill(isSelected: Bool, hasFocus: Bool) -> some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
        return background(shape.fill(isSelected ? MokunTheme.sidebarSelectedFill : .clear))
            .overlay(shape.stroke(isSelected && hasFocus ? MokunTheme.accent.opacity(MokunOpacity.dimmed) : .clear, lineWidth: 1.5))
            .contentShape(shape)
    }
}

private struct ProviderSourceRowView: View {
    let row: ProviderSourceRow
    let isSelected: Bool
    let listHasFocus: Bool
    let onTap: () -> Void

    var body: some View {
        let line = ProviderStatusText.line(row)
        HStack(alignment: .top, spacing: 10) {
            ProviderIconView(icon: ProviderIcon.resolve(providerId: row.id), size: MokunIconSize.title, isActive: true, monoTint: MokunTheme.ink)
                .frame(width: ProviderListMetrics.iconSize, height: ProviderListMetrics.iconSize)
                .padding(.top, 1)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 1) {
                Text(row.name)
                    .font(MokunType.chrome(MokunType.body, weight: isSelected ? .semibold : .medium))
                    .foregroundStyle(MokunTheme.ink)
                    .lineLimit(1)
                    .truncationMode(.tail)
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    if line.tone.isProblem {
                        MokunStatusDot(kind: line.tone == .danger ? .failed : .warning, tint: line.tone.color)
                    }
                    Text(line.text)
                        .font(MokunType.chrome(MokunType.caption))
                        .foregroundStyle(line.tone == .neutral ? MokunTheme.inkMuted : line.tone.color)
                        .lineLimit(2)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            Spacer(minLength: 4)
            if row.isLive {
                Text("In use")
                    .font(MokunType.chrome(MokunType.badge, weight: .semibold))
                    .foregroundStyle(MokunTheme.accent)
                    .padding(.horizontal, 6)
                    .padding(.vertical, 1)
                    .background(MokunTheme.accent.opacity(MokunOpacity.tint), in: RoundedRectangle(cornerRadius: MokunRadius.badge, style: .continuous))
            }
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 6)
        .providerRowFill(isSelected: isSelected, hasFocus: listHasFocus)
        .mokunTapAction(takesFocus: false, perform: onTap)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(verbatim: ProviderStatusText.spoken(row)))
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }
}
