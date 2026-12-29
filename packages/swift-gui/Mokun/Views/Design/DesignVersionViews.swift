import SwiftUI

/// What the page field's menu asks about another version.
enum DesignVersionChoice: Equatable {
    case second
    case compare(pageId: String)
}

/// "Second version…" and "Compare with…", below "Combine with…". The themed menu
/// has no submenus: with more than one other page they are rows under a header.
struct DesignVersionRows: View {
    let onPick: (DesignVersionChoice) -> Void

    @Environment(DesignTabStore.self) private var store
    @Environment(MokunAPIService.self) private var apiService

    /// Why a second version cannot be asked for now.
    static func waits(running: Bool, lock: String?) -> String? {
        running ? String(localized: "Available when Mokun has finished") : lock
    }

    var body: some View {
        if store.selectedPageId != nil, store.shownPage != nil {
            let waits = Self.waits(running: apiService.currentState?.generating == true, lock: store.actionLock())
            MokunDivider()
                .padding(.horizontal, MokunMenuMetrics.rowInsetX)
                .padding(.vertical, 4)
            if let waits { DesignMenuHeader(title: waits) }
            Button("Second version…", systemImage: "plus.square.on.square") { onPick(.second) }
                .disabled(waits != nil)
            compareRows
        }
    }

    @ViewBuilder
    private var compareRows: some View {
        let others = store.blendPartners
        if others.count == 1, let only = others.first {
            Button("Compare with…", systemImage: "rectangle.split.2x1") { onPick(.compare(pageId: only.id)) }
        } else if !others.isEmpty {
            DesignMenuHeader(title: String(localized: "Compare with…"))
            ForEach(others.prefix(DesignBlendRows.rows)) { other in
                Button(other.label, systemImage: "rectangle.split.2x1") { onPick(.compare(pageId: other.id)) }
            }
        }
    }
}

/// "Second version": what should be different, and a line in the user's own words.
struct DesignSecondVersionDialog: View {
    let onCreate: (DesignSecondVersion) -> Void
    let dismiss: () -> Void

    @State private var differ = DesignVariantDiffer.layout
    @State private var words = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Second version")
                .mokunText(.heading)
                .foregroundStyle(MokunTheme.ink)
                .accessibilityAddTraits(.isHeader)
            Text("What should be different?")
                .font(MokunType.chrome(MokunType.caption))
                .foregroundStyle(MokunTheme.inkMuted)
            MokunSegmentedControl(
                segments: DesignVariantDiffer.allCases.map { .init(value: $0, title: .verbatim($0.title), help: .verbatim($0.title)) },
                selection: differ,
                scale: .settings,
                fillsWidth: true,
                accessibilityLabel: "What should be different?",
                onSelect: { differ = $0 }
            )
            TextField(String(localized: "In your own words (optional)"), text: $words)
                .textFieldStyle(.roundedBorder)
                .controlSize(.large)
                .accessibilityLabel(String(localized: "In your own words (optional)"))
                .onSubmit(create)
            HStack(spacing: 8) {
                Spacer(minLength: 0)
                Button("Cancel", action: dismiss)
                    .buttonStyle(MokunSecondaryButtonStyle())
                    .keyboardShortcut(.cancelAction)
                Button("Create", action: create)
                    .buttonStyle(MokunPrimaryButtonStyle())
                    .keyboardShortcut(.defaultAction)
            }
            .padding(.top, 8)
        }
        .padding(24)
        .frame(width: 440, alignment: .leading)
        .background(MokunTheme.panelBackground)
        .onExitCommand(perform: dismiss)
    }

    private func create() {
        onCreate(DesignSecondVersion(differ: differ, words: words))
        dismiss()
    }
}

extension View {
    /// The question before two pages are combined.
    func designBlendConfirm(
        _ choice: Binding<DesignBlendChoice?>, confirmed: @escaping (DesignBlendChoice) -> Void
    ) -> some View {
        mokunAlert(
            "Combine these two pages?",
            isPresented: Binding(get: { choice.wrappedValue != nil }, set: { if !$0 { choice.wrappedValue = nil } }),
            presenting: choice.wrappedValue
        ) { picked in
            Button("Cancel", role: .cancel) {}
            Button("Combine") { confirmed(picked) }
        } message: { picked in
            Text("Mokun makes a new page out of “\(picked.shown.label)” and “\(picked.other.label)”. Both stay as they are.")
        }
    }
}
