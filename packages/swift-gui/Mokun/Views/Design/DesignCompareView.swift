import MokunGUIKit
import SwiftUI

enum DesignCompareMetrics {
    /// Narrower than two phone screens, one page shows at a time.
    static var bothMinWidth: CGFloat { (DesignPreviewDevice.phone.size?.width ?? 390) * 2 }

    static func showsBoth(width: CGFloat) -> Bool { width <= 0 || width >= bothMinWidth }
}

/// Two versions of a design side by side, each a live page with its name and
/// "Continue with this one". It lies over the preview, whose page stays loaded
/// underneath. Mirrors Tauri `DesignCompareView.tsx`.
struct DesignCompareView: View {
    let model: DesignCompareModel
    let endpoint: @MainActor () -> DesignPreviewEndpoint?

    @Environment(DesignTabStore.self) private var store
    @Environment(MokunAPIService.self) private var apiService
    @State private var width: CGFloat = 0
    @State private var shown: DesignCompareSide = .a
    @State private var blendChoice: DesignBlendChoice?

    var body: some View {
        let stacked = !DesignCompareMetrics.showsBoth(width: width)
        VStack(spacing: 0) {
            topRow(stacked: stacked)
            MokunDivider(strength: .section)
            DesignCompareColumns(stacked: stacked) {
                ForEach(DesignCompareSide.allCases, id: \.self) { side in
                    column(side, isHidden: stacked && side != shown)
                }
            }
            .background(MokunTheme.borderSoft)
        }
        .background(MokunTheme.panelBackground)
        .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
        .designBlendConfirm($blendChoice) { combine($0) }
        .accessibilityElement(children: .contain)
        .accessibilityLabel(String(localized: "Comparing two versions"))
    }

    private func topRow(stacked: Bool) -> some View {
        let lock = store.actionLock(running: apiService.currentState?.generating == true)
        return HStack(spacing: 8) {
            if stacked {
                MokunSegmentedControl(
                    segments: DesignCompareSide.allCases.map { side in
                        .init(value: side, title: .verbatim(side == .a ? "A" : "B"), help: .verbatim(model.page(side, in: store)?.label ?? ""))
                    },
                    selection: shown,
                    scale: .inline,
                    accessibilityLabel: "Shown version",
                    onSelect: { shown = $0 }
                )
            }
            Spacer(minLength: 0)
            Button("Combine these two") {
                if let base = model.page(.a, in: store), let other = model.page(.b, in: store) {
                    blendChoice = DesignBlendChoice(shown: base, other: other)
                }
            }
            .buttonStyle(MokunSecondaryButtonStyle(size: .mini))
            .disabled(lock != nil)
            .help(lock ?? DesignActionKind.blend.help)
            Button("Close") { close() }
                .buttonStyle(MokunSecondaryButtonStyle(size: .mini))
        }
        .padding(.horizontal, 12)
        .frame(height: ChatCanvasChromeMetrics.headerHeight)
    }

    @ViewBuilder
    private func column(_ side: DesignCompareSide, isHidden: Bool) -> some View {
        if let host = model.hosts[side], let page = model.page(side, in: store) {
            DesignCompareColumn(host: host, page: page, endpoint: endpoint) {
                if side == .b { store.selectPage(page.id) }
                close()
            }
            .opacity(isHidden ? 0 : 1)
            .allowsHitTesting(!isHidden)
            .accessibilityHidden(isHidden)
            .zIndex(isHidden ? 0 : 1)
        }
    }

    private func close() {
        model.close(restoring: store.preview)
    }

    /// The confirmed combination, sent for the page the preview still shows.
    private func combine(_ choice: DesignBlendChoice) {
        guard store.shownPage?.id == choice.shown.id else { return }
        store.request(.blend, other: choice.other, shownChat: apiService.displayedSessionId)
        close()
    }
}

/// Side by side, or both on top of each other: the pages stay mounted when the width changes.
private struct DesignCompareColumns: Layout {
    let stacked: Bool
    private let gap: CGFloat = 1

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        proposal.replacingUnspecifiedDimensions()
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let width = stacked ? bounds.width : max((bounds.width - gap) / 2, 0)
        for (index, subview) in subviews.enumerated() {
            let x = stacked ? bounds.minX : bounds.minX + CGFloat(index) * (width + gap)
            subview.place(at: CGPoint(x: x, y: bounds.minY), proposal: ProposedViewSize(width: width, height: bounds.height))
        }
    }
}

private struct DesignCompareColumn: View {
    let host: DesignPreviewHost
    let page: DesignPreviewPage
    let endpoint: @MainActor () -> DesignPreviewEndpoint?
    let onContinue: () -> Void

    @Environment(DesignTabStore.self) private var store
    @Environment(MokunAPIService.self) private var apiService

    /// The page's current file; a page without a chat of its own belongs to the shown one.
    private var target: DesignPreviewTarget? {
        let chat = page.sessionId.isEmpty ? apiService.displayedSessionId : page.sessionId
        guard let chat, !chat.isEmpty else { return nil }
        return DesignPreviewTarget(
            sessionId: chat, ref: page.ref, version: nil, modifiedAt: page.modifiedAt,
            runtimeInstance: apiService.scope?.runtimeInstanceId
        )
    }

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 8) {
                Text(page.label)
                    .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                    .lineLimit(1)
                    .truncationMode(.tail)
                    .help(page.label)
                Spacer(minLength: 0)
                Button("Continue with this one", action: onContinue)
                    .buttonStyle(MokunPrimaryButtonStyle(size: .mini))
                    .fixedSize()
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 8)
            MokunDivider()
            if let error = host.loadError {
                HStack(spacing: 8) {
                    Text(error)
                        .font(MokunType.chrome(MokunType.caption, weight: .medium))
                        .foregroundStyle(MokunTheme.danger)
                        .lineLimit(3)
                        .textSelection(.enabled)
                    Spacer(minLength: 0)
                    Button(MokunAction.pageReload.text()) { host.reload() }
                        .buttonStyle(MokunSecondaryButtonStyle(size: .mini))
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 8)
            }
            DesignPreviewFrame(host: host, endpoint: endpoint)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .onGeometryChange(for: CGSize.self) { $0.size } action: { host.slotSize = $0 }
        }
        .background(MokunTheme.panelBackground)
        .onChange(of: store.preview.device, initial: true) { _, device in host.setDevice(device.id) }
        .onChange(of: store.preview.zoom, initial: true) { _, zoom in host.setZoom(zoom) }
        .onChange(of: target, initial: true) { _, target in host.show(target) }
        .designPreviewDialogs(host)
    }
}

/// Lays the comparison over the preview: what it covers takes no press, key or
/// shortcut, and it closes when the design changes.
struct DesignCompareCover: ViewModifier {
    let model: DesignCompareModel
    /// The pane is on screen.
    let isShown: Bool
    let endpoint: @MainActor () -> DesignPreviewEndpoint?

    @Environment(DesignTabStore.self) private var store

    func body(content: Content) -> some View {
        content
            .disabled(model.isOpen)
            .accessibilityHidden(model.isOpen)
            .overlay {
                if let host = model.hosts[.a] {
                    DesignCompareView(model: model, endpoint: endpoint)
                        .designViewer(host: host, isShown: isShown)
                }
            }
            .environment(model)
            .onChange(of: model.isStale(in: store), initial: true) { _, stale in
                if stale { model.close(restoring: store.preview) }
            }
    }
}
