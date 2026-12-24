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
    /// Up to the detail, whose own `contentInset` is the space between the two columns.
    static let width: CGFloat = 264
    static let rowHeight: CGFloat = MokunControlSize.textField
    static let rowInset: CGFloat = 12
    static let iconGap: CGFloat = 12
    static let iconSize: CGFloat = 18
    static let iconColumn: CGFloat = 20
    /// Puts the marks on the left edge of the page title above the list.
    static let leading: CGFloat = ShellModalMetrics.contentInset - rowInset
    /// Above and below the two lines of a row that says what to do.
    static let twoLineInset: CGFloat = 8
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
                            .font(MokunType.chrome(MokunType.caption, weight: .medium))
                            .foregroundStyle(MokunTheme.inkMuted)
                            .padding(.horizontal, ProviderListMetrics.rowInset)
                            .padding(.top, 24)
                            .padding(.bottom, 6)
                            .accessibilityAddTraits(.isHeader)
                        ForEach(group.rows) { row in
                            ProviderSourceRowView(row: row, isSelected: selection == .provider(row.id), listHasFocus: isFocused.wrappedValue) {
                                onSelect(.provider(row.id))
                            }
                        }
                    }
                }
                .padding(.leading, ProviderListMetrics.leading)
                .padding(.trailing, trailingInset)
                .padding(.top, 8)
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
                title: String(localized: "Add provider"), showsPlus: true, lead: ProviderListMetrics.rowInset,
                iconWidth: ProviderListMetrics.iconColumn, iconGap: ProviderListMetrics.iconGap,
                height: ProviderListMetrics.rowHeight, action: onAdd
            )
            .padding(.leading, ProviderListMetrics.leading)
            .padding(.trailing, trailingInset)
            .padding(.vertical, 12)
        }
        .frame(minWidth: fixedWidth, maxWidth: fixedWidth ?? .infinity, maxHeight: .infinity, alignment: .top)
    }

    /// Beside the detail its inset is the gap; alone on the page the list keeps the page's own.
    private var trailingInset: CGFloat { fixedWidth == nil ? ProviderListMetrics.leading : 0 }

    private var allModelsRow: some View {
        let isSelected = selection == .allModels
        return HStack(spacing: ProviderListMetrics.iconGap) {
            MokunSymbolImage(name: "square.stack.3d.up", pointSize: MokunIconSize.toolbar, weight: .regular)
                .foregroundStyle(isSelected ? MokunTheme.ink : MokunTheme.inkSecondary)
                .frame(width: ProviderListMetrics.iconColumn)
                .accessibilityHidden(true)
            Text("All models")
                .font(MokunType.chrome(MokunType.body, weight: isSelected ? .semibold : .regular))
                .foregroundStyle(MokunTheme.ink)
            Spacer(minLength: 4)
            ProviderCountText(count: allModelsCount)
        }
        .modifier(ProviderRowChrome(isSelected: isSelected, hasFocus: isFocused.wrappedValue))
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

/// A list row's box: the quiet selection tone, a soft fill under the pointer, and an accent ring on the selected
/// row while the list holds the keyboard.
private struct ProviderRowChrome: ViewModifier {
    let isSelected: Bool
    let hasFocus: Bool
    @State private var isHovered = false

    func body(content: Content) -> some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous)
        content
            .padding(.horizontal, ProviderListMetrics.rowInset)
            .frame(minHeight: ProviderListMetrics.rowHeight)
            .background(shape.fill(fill))
            .overlay(shape.stroke(isSelected && hasFocus ? MokunTheme.accent.opacity(MokunOpacity.dimmed) : .clear, lineWidth: 1.5))
            .contentShape(shape)
            .onHover { isHovered = $0 }
            .animation(MokunMotion.quick, value: isHovered)
    }

    private var fill: Color {
        if isSelected { return MokunTheme.sidebarSelectedFill }
        return isHovered ? MokunTheme.panelMuted.opacity(MokunOpacity.dimmed) : .clear
    }
}

private struct ProviderCountText: View {
    let count: Int

    var body: some View {
        Text(count, format: .number)
            .font(MokunType.chrome(MokunType.caption))
            .monospacedDigit()
            .foregroundStyle(MokunTheme.inkMuted)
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
        HStack(spacing: ProviderListMetrics.iconGap) {
            ProviderIconView(icon: ProviderIcon.resolve(providerId: row.id), size: ProviderListMetrics.iconSize, isActive: true, monoTint: MokunTheme.ink)
                .frame(width: ProviderListMetrics.iconColumn, height: ProviderListMetrics.iconColumn)
                .opacity(offline ? MokunOpacity.dimmed : 1)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text(row.name)
                    .font(MokunType.chrome(MokunType.body, weight: isSelected ? .semibold : .regular))
                    .foregroundStyle(offline ? MokunTheme.inkSecondary : MokunTheme.ink)
                    .lineLimit(1)
                    .truncationMode(.tail)
                // What the user has to do is longer than the space beside a name in most languages.
                if let status, !offline { statusLine(status) }
            }
            .padding(.vertical, status != nil && !offline ? ProviderListMetrics.twoLineInset : 0)
            Spacer(minLength: 4)
            if let status {
                if offline { statusLine(status) }
            } else {
                ProviderCountText(count: row.modelCount)
            }
        }
        .modifier(ProviderRowChrome(isSelected: isSelected, hasFocus: listHasFocus))
        .mokunTapAction(takesFocus: false, perform: onTap)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(verbatim: ProviderStatusText.spoken(row)))
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }

    private func statusLine(_ status: ProviderStatusLine) -> some View {
        HStack(spacing: 6) {
            if status.tone.isProblem {
                MokunStatusDot(kind: status.tone == .danger ? .failed : .warning, tint: status.tone.color)
            }
            Text(status.text)
                .font(MokunType.chrome(MokunType.caption))
                .foregroundStyle(status.tone.color)
                .lineLimit(1)
        }
    }
}
