import AppKit
import SwiftUI

/// The start page's composer (Claude Design's "What should we create?" card):
/// the brief, files that travel with it, the Design system and Model pickers
/// and the send button. Screenshots and files dropped on the card join the
/// brief. The draft lives in `DesignTabStore`; this only lays it out.
struct DesignComposerCard: View {
    let onCreated: (ChatProject) -> Void

    @Environment(DesignTabStore.self) private var store
    @Environment(ChatProjectStore.self) private var chatProjects
    @Environment(MokunAppState.self) private var appState
    @State private var isDropTargeted = false
    @State private var isSystemPickerOpen = false
    /// Why the last drop was not (fully) attached.
    @State private var attachRefusal: String?
    /// One example brief per visit.
    @State private var exampleSeed = Int.random(in: 0..<1_000)
    @FocusState private var briefFocused: Bool

    private var canCreate: Bool { store.draft.canCreate(in: store.pack, isCreating: store.isCreating) }

    private var createHelp: String {
        if canCreate { return String(localized: "Create design (Return)") }
        if store.draft.selectedType(in: store.pack) == nil { return String(localized: "Choose what to design below first") }
        return String(localized: "Describe what to design first")
    }

    private var chosenSystem: DesignSystemEntry? {
        let id = store.draft.selectedDesignSystem(in: store.pack)
        return store.pack.designSystems.first { $0.id == id }
    }

    /// The project the next design is created in ("+" on a folder row).
    private var targetFolder: DesignFolder? { chatProjects.designFolder(with: store.draft.folderId) }

    /// What a design follows when the brief picks no system: its project's.
    private var shownSystem: DesignSystemEntry? { chosenSystem ?? targetFolder?.designSystemEntry(in: store.pack) }

    var body: some View {
        @Bindable var store = store
        let shape = RoundedRectangle(cornerRadius: MokunRadius.emptyCard, style: .continuous)
        VStack(alignment: .leading, spacing: 14) {
            TextField(DesignTabText.briefExample(seed: exampleSeed), text: $store.draft.brief, axis: .vertical)
                .textFieldStyle(.plain)
                .font(MokunType.chrome(MokunType.body + 3))
                .foregroundStyle(MokunTheme.ink)
                .lineLimit(2...8)
                .focused($briefFocused)
                // Return creates the design; Shift-Return starts a new line at the caret.
                .onKeyPress(.return, phases: .down) { press in
                    let editor = NSApp.keyWindow?.firstResponder as? NSTextView
                    switch DesignBriefReturn.resolve(modifiers: press.modifiers, fieldEditor: editor) {
                    case .inputMethod:
                        return .ignored
                    case .newline:
                        if let editor { DesignBriefReturn.insertNewline(into: editor) } else { store.draft.brief += "\n" }
                    case .create:
                        create()
                    }
                    return .handled
                }
                .accessibilityLabel("Design brief")
                .accessibilityHint("Return creates the design, Shift-Return starts a new line")

            if let targetFolder {
                HStack(spacing: 6) {
                    DesignChoiceChip(
                        title: String(localized: "In \(targetFolder.name)"),
                        isSelected: true,
                        help: String(localized: "The design is created in this project and follows its design system"),
                        onRemove: { store.draft.folderId = nil }
                    )
                    Spacer(minLength: 0)
                }
                .accessibilityElement(children: .contain)
                .accessibilityLabel("Project of the design")
            }

            if !store.draft.files.isEmpty {
                FlowLayout(spacing: 6) {
                    ForEach(store.draft.files, id: \.self) { url in
                        DesignChoiceChip(
                            title: url.lastPathComponent,
                            isSelected: false,
                            help: url.path,
                            onRemove: { store.draft.removeFile(url) }
                        )
                    }
                }
                .accessibilityElement(children: .contain)
                .accessibilityLabel("Files for the brief")
            }

            if let attachRefusal {
                Text(attachRefusal)
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.danger)
                    .fixedSize(horizontal: false, vertical: true)
            }

            HStack(spacing: 8) {
                Button(action: pickFiles) {
                    DesignComposerChipLabel(systemImage: "plus")
                }
                .buttonStyle(.plain)
                .help("Attach screenshots or documents — or drop them on the card")
                .accessibilityLabel("Attach files")

                Button { isSystemPickerOpen.toggle() } label: {
                    DesignComposerChipLabel(
                        caption: String(localized: "Design system"),
                        value: shownSystem?.title ?? String(localized: "None"),
                        swatches: Array((shownSystem?.swatches ?? []).prefix(4)),
                        isOpen: isSystemPickerOpen
                    )
                }
                .buttonStyle(.plain)
                .help("Colors, type and components this design starts from")
                .accessibilityLabel("Design system: \(shownSystem?.title ?? String(localized: "None"))")
                .popover(isPresented: $isSystemPickerOpen, arrowEdge: .bottom) {
                    DesignSystemPicker {
                        isSystemPickerOpen = false
                        store.openDesignSystemSetup()
                    }
                    .environment(store)
                }

                Spacer(minLength: 8)

                DesignModelChip()

                Button(action: create) {
                    MokunSymbolImage(name: store.isCreating ? "hourglass" : "arrow.up", pointSize: MokunIconSize.toolbar, weight: .semibold)
                        .frame(width: 18)
                }
                .buttonStyle(MokunPrimaryButtonStyle(size: .large))
                .disabled(!canCreate)
                .keyboardShortcut(MokunFixedShortcut.designSend.keyboardShortcut)
                .help(createHelp)
                .accessibilityLabel(store.isCreating ? String(localized: "Creating design") : String(localized: "Create design"))
            }
        }
        .padding(16)
        .background(shape.fill(MokunTheme.panelBackground))
        .overlay(
            shape.stroke(isDropTargeted ? MokunTheme.accentFill.opacity(MokunOpacity.strong) : MokunTheme.border, lineWidth: 1)
        )
        .mokunElevation(.popover)
        .dropDestination(for: URL.self) { urls, _ in
            let dropped = DesignDraft.attachable(urls) { url in
                (try? url.resourceValues(forKeys: [.isDirectoryKey]).isDirectory) == true
            }
            attachRefusal = dropped.refusal
            store.draft.addFiles(dropped.files)
            return !dropped.files.isEmpty
        } isTargeted: { isDropTargeted = $0 }
        .onChange(of: store.composerFocusRequest) { _, _ in briefFocused = true }
        .onAppear {
            briefFocused = true
            adoptOnboardingBrief()
        }
        .onChange(of: appState.pendingDesignBrief) { _, _ in adoptOnboardingBrief() }
    }

    /// A starter chosen in onboarding becomes the brief; it is shown, not created.
    private func adoptOnboardingBrief() {
        guard let brief = appState.pendingDesignBrief, !brief.isEmpty else { return }
        appState.pendingDesignBrief = nil
        store.draft.brief = brief
    }

    private func pickFiles() {
        let panel = NSOpenPanel()
        panel.title = String(localized: "Attach to the brief")
        panel.canChooseDirectories = false
        panel.canChooseFiles = true
        panel.allowsMultipleSelection = true
        panel.begin { response in
            guard response == .OK else { return }
            attachRefusal = nil
            store.draft.addFiles(panel.urls)
        }
    }

    private func create() {
        guard canCreate else { return }
        Task {
            guard let project = await store.createDraft(projects: chatProjects) else { return }
            exampleSeed += 1
            onCreated(project)
        }
    }
}
