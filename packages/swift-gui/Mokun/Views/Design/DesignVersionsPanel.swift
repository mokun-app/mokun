import SwiftUI

/// A page's earlier versions: "Current", then the state before each
/// run that changed it, newest first — show one in the preview or restore it.
struct DesignVersionsPanel: View {
    let store: DesignVersionsStore
    let onShow: (DesignPageVersion) -> Void
    let onShowCurrent: () -> Void
    let onRestore: (DesignPageVersion) -> Void
    /// The card's width; nil fills the column that hosts it.
    var width: CGFloat? = 340
    /// The most the list grows before it scrolls; nil fills the height the column offers.
    var maxListHeight: CGFloat? = 320
    /// "Copied from …": where the page started, shown as the oldest entry; nil for a page that is no copy.
    var copiedFrom: String? = nil

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            row(selected: store.shownRunId == nil) {
                Text("Current")
                    .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                Spacer(minLength: 0)
                Button("Show", action: onShowCurrent)
                    .buttonStyle(MokunSecondaryButtonStyle(size: .mini))
            }
            if !store.hasLoaded || (store.isLoading && store.versions.isEmpty) {
                MokunSpinner()
                    .frame(maxWidth: .infinity, minHeight: MokunControlSize.row)
                    .accessibilityLabel("Reading the earlier versions")
            } else if store.versions.isEmpty {
                MokunEmptyState(compact: "No earlier version yet — every change by Mokun or by you keeps one.")
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(4)
            }
            ScrollView {
                VStack(alignment: .leading, spacing: 4) {
                    ForEach(store.versions) { version in
                        row(selected: store.shownRunId == version.runId) {
                            VStack(alignment: .leading, spacing: 1) {
                                Text(version.title)
                                    .font(MokunType.chrome(MokunType.caption))
                                    .foregroundStyle(MokunTheme.ink)
                                    .lineLimit(1)
                                    .help(version.label)
                                Text(Date(timeIntervalSince1970: version.startedAt / 1000), format: .dateTime.day().month().hour().minute())
                                    .font(MokunType.chrome(MokunType.caption))
                                    .foregroundStyle(MokunTheme.inkMuted)
                            }
                            Spacer(minLength: 0)
                            if version.snapshotPath != nil {
                                Button("Show") { onShow(version) }
                                    .buttonStyle(MokunSecondaryButtonStyle(size: .mini))
                                Button("Restore") { onRestore(version) }
                                    .buttonStyle(MokunPrimaryButtonStyle(size: .compact))
                                    .disabled(store.isRestoring)
                            } else {
                                Text("created here")
                                    .font(MokunType.chrome(MokunType.caption))
                                    .foregroundStyle(MokunTheme.inkMuted)
                            }
                        }
                    }
                }
            }
            .frame(maxHeight: maxListHeight)
            if let copiedFrom, store.hasLoaded {
                Text(copiedFrom)
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .lineLimit(1)
                    .help(copiedFrom)
                    .padding(4)
            }
            if let error = store.error {
                Text(error)
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.danger)
            }
        }
        .padding(10)
        .frame(width: width, alignment: .leading)
        .frame(maxWidth: width == nil ? .infinity : nil, maxHeight: maxListHeight == nil ? .infinity : nil, alignment: .topLeading)
    }

    private func row<Content: View>(selected: Bool, @ViewBuilder content: () -> Content) -> some View {
        HStack(spacing: 6, content: content)
            .padding(.vertical, 6)
            .padding(.horizontal, 4)
            .background(
                RoundedRectangle(cornerRadius: MokunRadius.toolbarButton, style: .continuous)
                    .fill(selected ? MokunTheme.accent.opacity(MokunOpacity.tint) : Color.clear)
            )
    }
}
