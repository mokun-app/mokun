import SwiftUI

/// Mokun at work on an element: the tags of `DesignQuickEditStore.jobs` over the page's frame, each where its
/// element's selection bar would sit. While a sentence is applied the tag reads "Mokun is changing …" with
/// Cancel; once the lane wrote it, "Changed by Mokun" with View before and Undo, until the user's next click on
/// the page. The rest of the page stays usable. The Design tab and the chat Canvas show the same tags.
struct DesignElementJobTags: View {
    let store: any DesignSelectBarModel
    let host: DesignPreviewHost
    let display: DesignPreviewDisplay

    var body: some View {
        ForEach(store.quickEdit.jobs.all) { job in
            DesignElementJobTag(job: job, store: store, host: host, display: display)
        }
    }
}

struct DesignElementJobTag: View {
    let job: DesignElementJob
    let store: any DesignSelectBarModel
    let host: DesignPreviewHost
    let display: DesignPreviewDisplay

    @Environment(MokunAPIService.self) private var apiService
    @State private var size: CGSize = .zero

    var body: some View {
        let origin = DesignSelectionBarPlacement.origin(
            of: rect, bar: size, bounds: display.frameSize, scale: display.scale
        )
        content
            .fixedSize()
            .onGeometryChange(for: CGSize.self) { $0.size } action: { size = $0 }
            // Until it is measured the tag has no place to be.
            .opacity(size == .zero ? 0 : 1)
            .offset(x: origin.x, y: origin.y)
    }

    /// The agent's live box while the element is still the selection, else where it was, moved by the page's scroll.
    private var rect: DesignPreviewRect? {
        if let selector = job.subject.selectors.first, host.selection == selector, let live = host.selectionRect { return live }
        return job.rect(scrolledTo: host.lastScroll)
    }

    private var content: some View {
        let tag = job.tag
        return HStack(spacing: 6) {
            switch tag {
            case .working:
                MokunSpinner(size: .mini)
            case .changed:
                MokunSymbolImage(name: "sparkle", pointSize: MokunIconSize.inline, weight: .semibold)
                    .foregroundStyle(MokunTheme.accent)
                    .accessibilityHidden(true)
            }
            Text(verbatim: tag.text)
                .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                .foregroundStyle(MokunTheme.ink)
                .lineLimit(1)
                .truncationMode(.tail)
                .frame(maxWidth: Self.textWidth, alignment: .leading)
            switch tag {
            case .working:
                Button("Cancel", action: cancel)
                    .buttonStyle(MokunSecondaryButtonStyle(size: .mini))
            case .changed(let runId):
                Button("View before") { store.viewBeforeQuickEdit(runId: runId) }
                    .buttonStyle(MokunSecondaryButtonStyle(size: .mini))
                Button("Undo") { store.undoQuickEdit(runId: runId) }
                    .buttonStyle(MokunSecondaryButtonStyle(size: .mini))
            }
        }
        .designSelectionBarChrome()
        .accessibilityElement(children: .contain)
        .accessibilityLabel(tag.text)
    }

    /// The request is open: aborting it writes nothing. A sentence that went on as a chat turn stops with the chat.
    private func cancel() {
        guard job.phase == .turn else {
            store.quickEdit.cancel(job.id)
            return
        }
        Task {
            _ = try? await apiService.cancelGeneration()
            store.quickEdit.endTurns()
        }
    }

    /// The most the tag's sentence may take before it is cut.
    /// @provenance design
    private static let textWidth: CGFloat = 260
}
