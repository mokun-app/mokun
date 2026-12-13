import AppKit
import SwiftUI

/// "Open-source licenses": the project's licence and the generated list of
/// third-party notices in one read-only, selectable, searchable text. The file
/// is megabytes long, so it is read off the main thread and shown by an AppKit
/// text view (viewport layout) instead of a SwiftUI `Text`.
struct OpenSourceLicensesView: View {
    private enum Load {
        case loading
        case missing
        case ready(String)
    }

    @State private var load = Load.loading
    @State private var query = ""
    @State private var matches: [NSRange] = []
    @State private var current = 0

    var body: some View {
        VStack(spacing: 0) {
            header
            Divider().overlay(MokunTheme.borderSoft)
            content
        }
        .frame(minWidth: 560, minHeight: 420)
        .background(MokunTheme.panelBackground)
        .task { await loadText() }
        .task(id: query) { await search() }
    }

    private var header: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 12) {
                Text("Open-source licenses")
                    .font(MokunType.chrome(MokunType.sectionTitle, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                    .accessibilityAddTraits(.isHeader)
                Spacer(minLength: 0)
                if case .ready = load, let url = OpenSourceLicenses.fileURLs().last {
                    MokunToolbarButton(systemImage: "folder", help: "Show in Finder") {
                        NSWorkspace.shared.activateFileViewerSelecting([url])
                    }
                }
            }
            Text("Mokun is licensed under the Apache License 2.0. The components it includes keep their own licenses, listed below.")
                .font(MokunType.chrome(MokunType.caption))
                .foregroundStyle(MokunTheme.inkSecondary)
                .fixedSize(horizontal: false, vertical: true)
            if case .ready = load { searchField }
        }
        .padding(MokunSpace.scale[9])
    }

    private var searchField: some View {
        SettingsSearchField(
            prompt: String(localized: "Search licenses"),
            text: $query
        ) {
            if !query.isEmpty {
                Text(matchSummary)
                    .font(MokunType.chrome(MokunType.caption).monospacedDigit())
                    .foregroundStyle(MokunTheme.inkMuted)
                MokunToolbarButton(systemImage: "chevron.up", help: "Previous match", size: MokunControlSize.scale[0]) {
                    step(-1)
                }
                .disabled(matches.isEmpty)
                MokunToolbarButton(systemImage: "chevron.down", help: "Next match", size: MokunControlSize.scale[0]) {
                    step(1)
                }
                .disabled(matches.isEmpty)
            }
        }
        .onSubmit { step(1) }
    }

    @ViewBuilder
    private var content: some View {
        switch load {
        case .loading:
            MokunSpinner().frame(maxWidth: .infinity, maxHeight: .infinity)
        case .missing:
            MokunEmptyState(
                title: "License list not included",
                message: "This build does not include the license texts. Release builds do.",
                systemImage: "doc.text.magnifyingglass",
                scale: .panel
            )
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        case .ready(let text):
            LicenseTextView(text: text, match: matches.indices.contains(current) ? matches[current] : nil)
        }
    }

    private var matchSummary: String {
        matches.isEmpty
            ? String(localized: "No matches")
            : String(localized: "\(current + 1) of \(matches.count)")
    }

    private func step(_ delta: Int) {
        guard !matches.isEmpty else { return }
        current = (current + delta + matches.count) % matches.count
    }

    private func loadText() async {
        let text = await Task.detached(priority: .userInitiated) { OpenSourceLicenses.loadText() }.value
        load = text.map(Load.ready) ?? .missing
    }

    private func search() async {
        guard case .ready(let text) = load else { return }
        let needle = query
        try? await Task.sleep(for: .milliseconds(200))
        if Task.isCancelled { return }
        let found = await Task.detached(priority: .userInitiated) {
            OpenSourceLicenses.matches(of: needle, in: text)
        }.value
        if Task.isCancelled { return }
        matches = found
        current = 0
    }
}

/// Read-only, selectable text in an AppKit scroll view; the match is selected
/// and scrolled to, so ⌘C copies it and VoiceOver reads it in place.
private struct LicenseTextView: NSViewRepresentable {
    let text: String
    let match: NSRange?

    final class Coordinator {
        var shownText: String?
        var shownMatch: NSRange?
    }

    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeNSView(context: Context) -> NSScrollView {
        let scroll = NSTextView.scrollableTextView()
        scroll.drawsBackground = false
        scroll.hasVerticalScroller = true
        if let view = scroll.documentView as? NSTextView {
            view.isEditable = false
            view.isSelectable = true
            view.drawsBackground = false
            view.textContainerInset = NSSize(width: MokunSpace.scale[9], height: MokunSpace.scale[9])
            view.setAccessibilityLabel(String(localized: "Open-source licenses"))
        }
        return scroll
    }

    func updateNSView(_ scroll: NSScrollView, context: Context) {
        guard let view = scroll.documentView as? NSTextView else { return }
        let coordinator = context.coordinator
        if coordinator.shownText != text {
            coordinator.shownText = text
            coordinator.shownMatch = nil
            view.textStorage?.setAttributedString(NSAttributedString(string: text, attributes: [
                .font: NSFont.monospacedSystemFont(ofSize: MokunTextScale.shared.scaled(MokunType.monoCaption), weight: .regular),
                .foregroundColor: MokunTheme.editorText
            ]))
            view.scrollToBeginningOfDocument(nil)
        }
        guard let match, match != coordinator.shownMatch,
              NSMaxRange(match) <= (text as NSString).length else { return }
        coordinator.shownMatch = match
        view.setSelectedRange(match)
        view.scrollRangeToVisible(match)
        view.showFindIndicator(for: match)
    }
}

/// The one window of the viewer; a second request brings it forward.
@MainActor
enum OpenSourceLicensesWindow {
    private static weak var window: NSWindow?

    static func present() {
        if let window {
            window.makeKeyAndOrderFront(nil)
            return
        }
        let created = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 760, height: 640),
            styleMask: [.titled, .closable, .resizable, .miniaturizable],
            backing: .buffered,
            defer: false
        )
        created.title = String(localized: "Open-source licenses")
        created.contentViewController = NSHostingController(rootView: OpenSourceLicensesView())
        created.center()
        created.makeKeyAndOrderFront(nil)
        AuxiliaryWindowRetention.shared.retain(created)
        window = created
    }
}
