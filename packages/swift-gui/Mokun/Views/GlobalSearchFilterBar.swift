import SwiftUI

/// The palette's one filter row: kind tabs on the left (with the totals of the last "All" answer), the
/// scope as a compact segmented control on the right.
struct GlobalSearchFilterBar: View {
    @Binding var scope: GlobalSearchScope
    @Binding var kind: GlobalSearchKindFilter
    /// The scopes on offer; fewer than two hide the control.
    let scopes: [GlobalSearchScope]
    /// The tabs on offer, "All" first; none hides the tab row.
    let kinds: [GlobalSearchKindFilter]
    /// The served workspace's name; nil hides the middle scope.
    let workspaceName: String?
    /// The last "All" answer for this query and scope; nil while unknown (an older runtime says no totals).
    let totals: GlobalSearchResult?

    /// A long folder name ends in an ellipsis here; the tabs keep their room (Tauri: `WORKSPACE_LABEL_MAX`).
    private static let workspaceLabelMaxWidth: CGFloat = 140

    /// How much of the scope control stays written out; the row picks the first that fits beside the tabs.
    private enum ScopeLabels: CaseIterable {
        case all, selectedOnly, none
    }

    private var showsTabs: Bool { scope != .archived && !kinds.isEmpty }
    private var showsScope: Bool { GlobalSearchScope.showsControl(scopes) }

    var body: some View {
        // Nothing to pick: no row, no padding.
        if showsTabs || showsScope {
            ViewThatFits(in: .horizontal) {
                ForEach(ScopeLabels.allCases, id: \.self) { labels in
                    row(labels)
                }
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 10)
        }
    }

    /// The kind tabs keep their ideal size (never wrapped or cut); the scope control gives way.
    private func row(_ labels: ScopeLabels) -> some View {
        HStack(spacing: 12) {
            if showsTabs {
                HStack(spacing: 2) {
                    ForEach(kinds, id: \.self) { tab in
                        GlobalSearchTab(
                            tab: tab,
                            isSelected: kind == tab,
                            count: totals.flatMap { GlobalSearchCatalog.totalLabel(tab, in: $0) },
                            isEmpty: totals.map { isEmpty(tab, in: $0) } ?? false
                        ) { kind = tab }
                    }
                }
                .fixedSize()
                .layoutPriority(1)
            }
            Spacer(minLength: 0)
            if showsScope { scopeControl(labels) }
        }
    }

    private func isEmpty(_ tab: GlobalSearchKindFilter, in result: GlobalSearchResult) -> Bool {
        guard let kind = tab.kinds?.first else { return false }
        return result.totals[kind] == 0
    }

    private func scopeControl(_ labels: ScopeLabels) -> some View {
        MokunSegmentedControl(
            segments: scopes.map { option in
                var segment = segment(option)
                if labels == .none || (labels == .selectedOnly && option != scope) { segment.title = nil }
                return segment
            },
            selection: scope,
            scale: .inline,
            accessibilityLabel: LocalizedStringResource("Scope", comment: "Search palette: where a search looks")
        ) { scope = $0 }
    }

    private func segment(_ option: GlobalSearchScope) -> MokunSegmentedControl<GlobalSearchScope>.Segment {
        switch option {
        case .all:
            return .init(value: option, systemImage: "globe", title: LocalizedStringResource("Everywhere"), help: LocalizedStringResource("Everywhere"))
        case .workspace:
            let name = workspaceName ?? ""
            return .init(
                value: option, systemImage: "folder",
                title: LocalizedStringResource("\(name)"), help: LocalizedStringResource("\(name)"),
                maxTitleWidth: Self.workspaceLabelMaxWidth
            )
        case .archived:
            return .init(value: option, systemImage: "archivebox", title: LocalizedStringResource("archive.title"), help: LocalizedStringResource("archive.title"))
        }
    }
}

/// One kind tab: a text button, the selected one on a soft fill, with its total as a small muted number.
private struct GlobalSearchTab: View {
    let tab: GlobalSearchKindFilter
    let isSelected: Bool
    let count: String?
    /// The known total is 0: dimmed and not clickable.
    let isEmpty: Bool
    let action: () -> Void

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.segment, style: .continuous)
        Button(action: action) {
            HStack(spacing: 6) {
                Text(tab.title)
                    .font(MokunType.chrome(MokunType.label, weight: .semibold))
                    .lineLimit(1)
                if let count {
                    Text(count)
                        .font(MokunType.chrome(MokunType.caption))
                        .monospacedDigit()
                        .foregroundStyle(MokunTheme.inkMuted)
                        .lineLimit(1)
                }
            }
            .fixedSize()
            .foregroundStyle(isSelected ? MokunTheme.ink : MokunTheme.inkSecondary)
            .padding(.horizontal, 10)
            .frame(minHeight: MokunControlSize.miniIcon)
            .background(shape.fill(isSelected ? MokunTheme.panelMuted : Color.clear))
            .contentShape(shape)
        }
        .buttonStyle(.mokunFocusablePlain(cornerRadius: MokunRadius.segment))
        .disabled(isEmpty)
        .opacity(isEmpty ? MokunOpacity.faint : 1)
        .accessibilityLabel(count.map { "\(tab.title), \($0)" } ?? tab.title)
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }
}
