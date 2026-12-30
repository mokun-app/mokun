import SwiftUI

/// "Always allowed": everything that runs without asking because the user once said so, in one searchable list of
/// fixed height. A project lists its own and leads to the app's; the app also names what Mokun ships allowed.
struct StandingGrantsSection: View {
    let level: ShellSecurityLevel
    let sandboxIsActive: Bool

    @Environment(MokunAPIService.self) private var api
    @Environment(MokunAppState.self) private var appState
    @State private var model: StandingGrantsModel
    @State private var isAdding = false
    @State private var showsShipped = false
    @State private var showsCleanup = false

    init(level: ShellSecurityLevel, sandboxIsActive: Bool, model: StandingGrantsModel? = nil) {
        self.level = level
        self.sandboxIsActive = sandboxIsActive
        _model = State(initialValue: model ?? StandingGrantsModel(level: level))
    }

    var body: some View {
        settingsSection(SettingsRowLabel.alwaysAllowed.title) {
            HStack(spacing: 8) {
                if !model.cleanable.isEmpty {
                    Button("Clean up…") { showsCleanup = true }
                        .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                }
                Button { isAdding.toggle() } label: { Label("Add", systemImage: "plus") }
                    .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
            }
        } content: {
            if isAdding { StandingGrantAddRow(model: model) }
            if model.own.count > StandingGrantRow.visibleRows || model.filters.count > 1 { toolbar }
            list
            if level == .app { shippedRow } else { everywhereRow }
            if let failure = model.failure {
                MokunNoticeCard(tone: .danger) { MokunNoticeText(failure) }
            }
            if sandboxIsActive { hint }
        }
        .task(id: api.isConnected) { if api.isConnected { await model.load(api) } }
        .mokunSheet(isPresented: $showsCleanup) {
            StandingGrantsCleanupSheet(candidates: model.cleanable, onClose: { showsCleanup = false }) { chosen in
                showsCleanup = false
                revoke(chosen)
            }
        }
    }

    private var toolbar: some View {
        HStack(spacing: 8) {
            SettingsSearchField(prompt: String(localized: "Search"), text: $model.query) { EmptyView() }
            if !model.filters.isEmpty {
                MokunSegmentedControl(
                    segments: model.filters.map { .init(value: $0, title: .verbatim($0.title), help: .verbatim($0.title)) },
                    selection: model.activeFilter,
                    scale: .settings,
                    accessibilityLabel: "Show"
                ) { model.filter = $0 }
            }
        }
    }

    @ViewBuilder private var list: some View {
        let shown = model.shown
        if model.list == nil {
            if model.failure == nil { MokunSpinner().frame(maxWidth: .infinity) }
        } else if shown.isEmpty {
            Text(model.own.isEmpty ? String(localized: "Nothing yet. “Always” in a question adds it here.") : String(localized: "Nothing found"))
                .font(MokunType.chrome(MokunType.bodySmall))
                .foregroundStyle(MokunTheme.inkMuted)
                .frame(maxWidth: .infinity, minHeight: MokunControlSize.row, alignment: .leading)
        } else {
            StandingGrantRows(grants: shown) { revoke([$0]) }
        }
    }

    private var everywhereRow: some View {
        Button { appState.presentSettings(.shell) } label: {
            let count = model.list?.everywhere ?? 0
            SettingsRowLink(title: String(localized: "Allowed in all projects"), value: count > 0 ? count.formatted() : nil)
        }
        .buttonStyle(.mokunFocusablePlain(cornerRadius: MokunRadius.segment))
    }

    @ViewBuilder private var shippedRow: some View {
        if !model.shipped.isEmpty {
            SettingsDisclosureRow(
                title: String(localized: "Reading commands like ls and grep run inside a project without asking."),
                systemImage: "checkmark", isExpanded: $showsShipped
            ) {
                StandingGrantRows(grants: model.shipped) { revoke([$0]) }
            }
        }
    }

    private var hint: some View {
        Text("While the sandbox is active, most commands also run without an entry.")
            .font(MokunType.chrome(MokunType.bodySmall))
            .foregroundStyle(MokunTheme.inkMuted)
            .padding(.horizontal, SettingsMetrics.rowInset)
            .settingsCardRole(.bare)
    }

    /// Removing is undone from the toast where adding the entry again restores it.
    private func revoke(_ grants: [StandingGrant]) {
        model.revoke(grants, api) { restorable in
            let text = grants.count == 1 ? String(localized: "Entry removed") : String(localized: "\(grants.count) entries removed")
            guard restorable.count == grants.count else { return appState.showToast(text, isError: false) }
            appState.showToast(text, isError: false, actionTitle: String(localized: "Undo")) { [model, api] in
                model.allow(restorable, api)
            }
        }
    }
}

/// The field behind "Add": one command prefix.
private struct StandingGrantAddRow: View {
    @Bindable var model: StandingGrantsModel
    @Environment(MokunAPIService.self) private var api
    @FocusState private var isFocused: Bool

    var body: some View {
        HStack(spacing: 8) {
            TextField("Command, e.g. npm test", text: $model.draft)
                .settingsTextFieldChrome()
                .focused($isFocused)
                .onSubmit { model.addDraft(api) }
            Button("Allow") { model.addDraft(api) }
                .buttonStyle(MokunSecondaryButtonStyle())
                .disabled(!model.canAdd)
        }
        .mokunFocusOnAppear { isFocused = true }
    }
}

/// The entries at one row height, scrolling past six of them.
struct StandingGrantRows: View {
    let grants: [StandingGrant]
    let onRemove: (StandingGrant) -> Void

    var body: some View {
        ScrollView {
            LazyVStack(spacing: 0) {
                ForEach(grants) { grant in
                    StandingGrantRow(grant: grant) { onRemove(grant) }
                }
            }
        }
        .scrollBounceBehavior(.basedOnSize)
        // A cut seventh row says that the list goes on.
        .frame(height: min(CGFloat(grants.count), CGFloat(StandingGrantRow.visibleRows) + 0.5) * StandingGrantRow.height)
    }
}

struct StandingGrantRow: View {
    static let height: CGFloat = 40
    static let visibleRows = 6

    let grant: StandingGrant
    let onRemove: () -> Void

    var body: some View {
        HStack(spacing: 12) {
            MokunSymbolImage(name: grant.systemImage, pointSize: MokunIconSize.inline, weight: .medium)
                .foregroundStyle(MokunTheme.inkMuted)
                .frame(width: 18)
                .accessibilityHidden(true)
            Text(grant.title)
                .font(grant.kind == .connectorTool ? MokunType.chrome(MokunType.body) : MokunType.mono(MokunType.monoCaption))
                .foregroundStyle(MokunTheme.ink)
                .lineLimit(1)
                .truncationMode(.middle)
                .help(grant.value)
                .frame(maxWidth: .infinity, alignment: .leading)
            if let detail = grant.detail {
                Text(detail)
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .lineLimit(1)
            }
            MokunToolbarButton(systemImage: "xmark", help: "Remove \(grant.title)", action: onRemove)
        }
        .frame(height: Self.height)
    }
}

/// "Clean up": the entries that do nothing, checked, each with its reason.
struct StandingGrantsCleanupSheet: View {
    let candidates: [StandingGrant]
    let onClose: () -> Void
    let onRemove: ([StandingGrant]) -> Void

    @State private var kept: Set<String> = []

    private var chosen: [StandingGrant] { candidates.filter { !kept.contains($0.id) } }

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text("Clean up entries")
                .mokunSectionTitle()
                .foregroundStyle(MokunTheme.ink)
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(candidates) { row($0) }
                }
                .padding(.horizontal, SettingsMetrics.rowInset)
            }
            .scrollBounceBehavior(.basedOnSize)
            .frame(maxHeight: 320)
            .fixedSize(horizontal: false, vertical: true)
            .settingsFieldBackground(RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous))
            HStack(spacing: 8) {
                Spacer()
                Button("Cancel", action: onClose)
                    .buttonStyle(MokunSecondaryButtonStyle(size: .regular))
                    .keyboardShortcut(.cancelAction)
                Button("Remove \(chosen.count)") { onRemove(chosen) }
                    .buttonStyle(MokunPrimaryButtonStyle())
                    .disabled(chosen.isEmpty)
            }
        }
        .padding(24)
        .frame(width: 520)
        .shellSheetBackground()
    }

    private func row(_ grant: StandingGrant) -> some View {
        Toggle(isOn: Binding(
            get: { !kept.contains(grant.id) },
            set: { if $0 { kept.remove(grant.id) } else { kept.insert(grant.id) } }
        )) {
            HStack(spacing: 12) {
                Text(grant.title)
                    .font(MokunType.mono(MokunType.monoCaption))
                    .foregroundStyle(MokunTheme.ink)
                    .lineLimit(1)
                    .truncationMode(.middle)
                    .frame(maxWidth: .infinity, alignment: .leading)
                if let reason = grant.cleanupReason {
                    Text(reason)
                        .font(MokunType.chrome(MokunType.bodySmall))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .lineLimit(1)
                }
            }
        }
        .toggleStyle(.mokunCheckbox)
        .frame(height: StandingGrantRow.height)
    }
}
