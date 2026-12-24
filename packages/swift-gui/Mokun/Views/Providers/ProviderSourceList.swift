// Views/Providers/ProviderSourceList.swift
// The left column of Settings › Providers: "All models", then the connected providers, self-hosted before cloud
// and each group in the order they were added; "Add provider" follows the last row. One Tab stop; the arrows, Home, End and typing
// a name move the selection, Return or → enters the detail, ⌫ asks to remove the selected provider.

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
    /// The rows' natural height: the scroll area takes no more, so "Add provider" follows the last one.
    @State private var rowsHeight: CGFloat?

    private var groups: [ProviderSourceGroup] { ProviderSourceRows.groups(rows) }
    private var order: [ProviderSelection] { [.allModels] + groups.flatMap(\.rows).map { .provider($0.id) } }

    var body: some View {
        VStack(spacing: 0) {
            ScrollView {
                VStack(alignment: .leading, spacing: 2) {
                    allModelsRow
                    ForEach(groups, id: \.title) { group in
                        Text(group.title)
                            .mokunTier(.group)
                            .padding(.horizontal, 10)
                            .padding(.top, 14)
                            .padding(.bottom, 4)
                            .accessibilityAddTraits(.isHeader)
                        ForEach(group.rows) { row in
                            ProviderSourceRowView(row: row, isSelected: selection == .provider(row.id), listHasFocus: isFocused.wrappedValue) {
                                onSelect(.provider(row.id))
                            }
                        }
                    }
                }
                .padding(.horizontal, 8)
                .padding(.top, 4)
                .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { rowsHeight = $0 }
            }
            .frame(maxHeight: rowsHeight)
            .focusable()
            .focused(isFocused)
            .focusEffectDisabled()
            .onKeyPress(phases: [.down, .repeat], action: handleKey)
            .accessibilityElement(children: .contain)
            .accessibilityLabel(Text("Providers"))
            SidebarQuietActionRow(
                title: String(localized: "Add provider"), showsPlus: true, lead: 10,
                iconWidth: ProviderListMetrics.iconSize, height: MokunControlSize.compactIcon, action: onAdd
            )
            .padding(.horizontal, 8)
            .padding(.vertical, 10)
        }
        .frame(minWidth: fixedWidth, maxWidth: fixedWidth ?? .infinity, maxHeight: .infinity, alignment: .top)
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
        guard let match = groups.flatMap(\.rows).first(where: { $0.name.localizedStandardRange(of: typeAhead, options: [.anchored, .caseInsensitive, .diacriticInsensitive]) != nil })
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
        let status = ProviderStatusText.trailing(row)
        let offline = ProviderStatusText.isOffline(row)
        HStack(spacing: 10) {
            ProviderIconView(icon: ProviderIcon.resolve(providerId: row.id), size: MokunIconSize.title, isActive: true, monoTint: MokunTheme.ink)
                .frame(width: ProviderListMetrics.iconSize, height: ProviderListMetrics.iconSize)
                .opacity(offline ? MokunOpacity.dimmed : 1)
                .accessibilityHidden(true)
            Text(row.name)
                .font(MokunType.chrome(MokunType.body, weight: isSelected ? .semibold : .medium))
                .foregroundStyle(offline ? MokunTheme.inkSecondary : MokunTheme.ink)
                .lineLimit(1)
                .truncationMode(.tail)
            Spacer(minLength: 4)
            trailing(status)
        }
        .padding(.horizontal, 10)
        .frame(minHeight: MokunControlSize.compactIcon)
        .providerRowFill(isSelected: isSelected, hasFocus: listHasFocus)
        .mokunTapAction(takesFocus: false, perform: onTap)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(verbatim: ProviderStatusText.spoken(row)))
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }

    @ViewBuilder
    private func trailing(_ status: ProviderStatusLine?) -> some View {
        if let status {
            HStack(spacing: 6) {
                if status.tone.isProblem {
                    MokunStatusDot(kind: status.tone == .danger ? .failed : .warning, tint: status.tone.color)
                }
                Text(status.text)
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(status.tone.color)
                    .lineLimit(1)
            }
        } else {
            Text(row.modelCount, format: .number)
                .font(MokunType.chrome(MokunType.caption))
                .monospacedDigit()
                .foregroundStyle(MokunTheme.inkMuted)
        }
    }
}
