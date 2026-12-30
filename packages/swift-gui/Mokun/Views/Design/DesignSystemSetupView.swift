import AppKit
import SwiftUI
import UniformTypeIdentifiers

/// "Set up your design system", in place of the start page, modeled on
/// Claude Design: name and blurb, then optional sources — GitHub links, code
/// folders on this Mac, `.fig` files, fonts / logos / assets — and notes.
/// "Continue to generation" hands them to the runtime, which prepares them
/// and words the brief; the new design-system project opens beside the chat.
/// State lives in `DesignSystemSetupStore`. Mirrors Tauri `DesignSystemSetup.tsx`.
struct DesignSystemSetupView: View {
    let onCreated: (ChatProject) -> Void

    @Environment(DesignTabStore.self) private var store
    @Environment(ChatProjectStore.self) private var chatProjects
    @FocusState private var nameFocused: Bool

    var body: some View {
        @Bindable var setup = store.setup
        VStack(spacing: 0) {
            topBar
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    header
                    VStack(alignment: .leading, spacing: 8) {
                        fieldLabel(String(localized: "Name"), detail: String(localized: "your company, product or design system"))
                        TextField("e.g. Northwind Coffee", text: $setup.form.name)
                            .mokunTextFieldChrome()
                            .focused($nameFocused)
                            .accessibilityLabel("Name")
                        ProjectTextEditor(title: String(localized: "Blurb"), text: $setup.form.blurb, height: 72)
                            .overlay(alignment: .topLeading) {
                                placeholder(setup.form.blurb, String(localized: "What it is and who it is for, in a sentence or two"))
                            }
                            .accessibilityLabel("Blurb")
                    }
                    sources
                    VStack(alignment: .leading, spacing: 8) {
                        fieldLabel(String(localized: "Any other notes?"), detail: nil)
                        ProjectTextEditor(title: String(localized: "Any other notes?"), text: $setup.form.notes, height: 88)
                            .overlay(alignment: .topLeading) {
                                placeholder(setup.form.notes, String(localized: "Colors, corners, tone of voice — anything the sources do not show"))
                            }
                            .accessibilityLabel("Notes")
                    }
                    if let error = setup.error {
                        Text(error)
                            .font(MokunType.chrome(MokunType.caption))
                            .foregroundStyle(MokunTheme.danger)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                .frame(maxWidth: 600)
                .padding(.horizontal, 28)
                .padding(.top, 24)
                .padding(.bottom, 48)
                .frame(maxWidth: .infinity)
            }
        }
        .mokunFocusOnAppear { nameFocused = true }
        .onExitCommand { store.closeDesignSystemSetup() }
    }

    private var topBar: some View {
        HStack(spacing: 8) {
            Button { store.closeDesignSystemSetup() } label: {
                Label("Back", systemImage: "chevron.left")
            }
            .buttonStyle(MokunSecondaryButtonStyle())
            .disabled(!store.canLeaveDesignSystemSetup)
            .help(store.canLeaveDesignSystemSetup ? MokunAction.designBack.text() : String(localized: "Mokun is preparing your design system"))
            Spacer(minLength: 8)
            Button(action: continueToGeneration) {
                HStack(spacing: 6) {
                    if store.setup.isPreparing || store.isCreating {
                        MokunSpinner(tint: MokunTheme.onAccent)
                    }
                    Text(store.setup.isPreparing ? String(localized: "Preparing sources…") : String(localized: "Continue to generation"))
                }
            }
            .buttonStyle(MokunPrimaryButtonStyle())
            .disabled(!store.setup.canContinue || store.isCreating)
            .keyboardShortcut(MokunFixedShortcut.designSend.keyboardShortcut)
            .help(store.setup.form.canContinue ? String(localized: "Mokun reads the sources and builds the design system") : String(localized: "Give it a name first"))
        }
        .padding(.horizontal, 16)
        .frame(height: 56)
        .overlay(alignment: .bottom) {
            MokunDivider(strength: .section)
        }
    }

    private var header: some View {
        VStack(spacing: 8) {
            MokunSymbolImage(name: "swatchpalette", pointSize: MokunIconSize.hero, weight: .regular)
                .foregroundStyle(MokunTheme.inkSecondary)
            Text("Set up your design system")
                .mokunText(.pageTitle)
                .foregroundStyle(MokunTheme.ink)
            Text("Tell Mokun what it is for and add the design resources you have.")
                .font(MokunType.chrome(MokunType.body))
                .foregroundStyle(MokunTheme.inkSecondary)
                .multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isHeader)
    }

    private var sources: some View {
        @Bindable var setup = store.setup
        let form = setup.form
        return VStack(alignment: .leading, spacing: 10) {
            VStack(alignment: .leading, spacing: 4) {
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Text("Examples of your design system and products")
                        .font(MokunTheme.proseFont(MokunType.heading, weight: .semibold))
                        .foregroundStyle(MokunTheme.ink)
                    Text("all optional")
                        .font(MokunType.chrome(MokunType.caption))
                        .foregroundStyle(MokunTheme.inkMuted)
                }
                Text("Works best: the code and designs of your design system and the products built with it.")
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
            VStack(spacing: 0) {
                DesignSetupRow(title: String(localized: "Code from GitHub"), items: form.githubUrls.map { ($0, $0) }) {
                    HStack(spacing: 6) {
                        TextField("GitHub repository", text: $setup.repositoryDraft, prompt: Text(verbatim: "https://github.com/owner/repo"))
                            .mokunTextFieldChrome(height: MokunControlSize.secondaryButton)
                            .onSubmit { setup.addRepositoryDraft() }
                            .accessibilityLabel("GitHub repository")
                        Button("Add") { setup.addRepositoryDraft() }
                            .buttonStyle(MokunSecondaryButtonStyle())
                            .disabled(setup.repositoryDraft.trimmingCharacters(in: .whitespaces).isEmpty)
                    }
                } onRemove: { url in setup.form.githubUrls.removeAll { $0 == url } }
                divider
                DesignSetupRow(
                    title: String(localized: "Website"),
                    note: String(localized: "Mokun opens each page once to read its colors, type and layout. Public https addresses only."),
                    items: form.websiteUrls.map { ($0, $0) }
                ) {
                    HStack(spacing: 6) {
                        TextField("Website", text: $setup.websiteDraft, prompt: Text(verbatim: "https://example.com"))
                            .mokunTextFieldChrome(height: MokunControlSize.secondaryButton)
                            .onSubmit { setup.addWebsiteDraft() }
                            .accessibilityLabel("Website")
                        Button("Add") { setup.addWebsiteDraft() }
                            .buttonStyle(MokunSecondaryButtonStyle())
                            .disabled(setup.websiteDraft.trimmingCharacters(in: .whitespaces).isEmpty)
                    }
                } onRemove: { url in setup.form.websiteUrls.removeAll { $0 == url } }
                divider
                DesignSetupRow(
                    title: String(localized: "Code on this Mac"),
                    note: String(localized: "Only the files Mokun selects are read, and nothing is uploaded. For a large codebase, add its front-end folder."),
                    items: form.folders.map { ($0.path, $0.lastPathComponent) }
                ) {
                    DesignSetupDropZone(text: String(localized: "Drag a folder here or"), slot: .folders) { pick(.folders) }
                } onRemove: { path in setup.form.remove(URL(fileURLWithPath: path)) }
                divider
                DesignSetupRow(
                    title: String(localized: "Figma file"),
                    note: String(localized: "Read on this Mac, never uploaded. In Figma: File › Save local copy… gives you a .fig file."),
                    items: form.figFiles.map { ($0.path, $0.lastPathComponent) }
                ) {
                    DesignSetupDropZone(text: String(localized: "Drop a .fig file here or"), slot: .fig) { pick(.fig) }
                } onRemove: { path in setup.form.remove(URL(fileURLWithPath: path)) }
                divider
                DesignSetupRow(
                    title: String(localized: "PowerPoint template"),
                    note: String(localized: "Read on this Mac, never uploaded. Mokun takes its slide layouts, colors, fonts and logos; the template itself stays in the design system."),
                    items: form.officeFiles.map { ($0.path, $0.lastPathComponent) }
                ) {
                    DesignSetupDropZone(text: String(localized: "Drop a .pptx or .potx file here or"), slot: .office) { pick(.office) }
                } onRemove: { path in setup.form.remove(URL(fileURLWithPath: path)) }
                divider
                DesignSetupRow(title: String(localized: "Fonts, logos and assets"), items: form.assetFiles.map { ($0.path, $0.lastPathComponent) }) {
                    DesignSetupDropZone(text: String(localized: "Drag files here or"), slot: .assets) { pick(.assets) }
                } onRemove: { path in setup.form.remove(URL(fileURLWithPath: path)) }
            }
            .background(MokunTheme.panelBackground, in: RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous).stroke(MokunTheme.borderSoft, lineWidth: 1))
            if setup.isPreparing && !form.websiteUrls.isEmpty {
                HStack(spacing: 8) {
                    MokunSpinner()
                    Text("Reading the website — this can take a few seconds")
                        .font(MokunType.chrome(MokunType.caption))
                        .foregroundStyle(MokunTheme.inkSecondary)
                }
                .accessibilityElement(children: .combine)
            }
        }
    }

    private var divider: some View {
        MokunDivider(strength: .section)
    }

    private func fieldLabel(_ title: String, detail: String?) -> some View {
        HStack(spacing: 4) {
            Text(title).font(MokunType.chrome(MokunType.label, weight: .semibold)).foregroundStyle(MokunTheme.ink)
            if let detail {
                Text("(\(detail))").font(MokunType.chrome(MokunType.label)).foregroundStyle(MokunTheme.inkMuted)
            }
        }
    }

    @ViewBuilder
    private func placeholder(_ text: String, _ prompt: String) -> some View {
        if text.isEmpty {
            Text(prompt)
                .font(MokunType.chrome(MokunType.body))
                .foregroundStyle(MokunTheme.inkMuted)
                .padding(.horizontal, 12)
                .padding(.vertical, 8)
                .allowsHitTesting(false)
        }
    }

    private func pick(_ slot: DesignSystemSetupForm.Slot) {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = true
        switch slot {
        case .folders:
            panel.title = String(localized: "Add a code folder")
            panel.canChooseDirectories = true
            panel.canChooseFiles = false
        case .fig:
            panel.title = String(localized: "Add a Figma file")
            panel.canChooseDirectories = false
            panel.allowedContentTypes = UTType(filenameExtension: "fig").map { [$0] } ?? []
        case .office:
            panel.title = String(localized: "Add a PowerPoint template")
            panel.canChooseDirectories = false
            panel.allowedContentTypes = DesignSystemSetupForm.officeExtensions.sorted().compactMap { UTType(filenameExtension: $0) }
        case .assets:
            panel.title = String(localized: "Add fonts, logos and assets")
            panel.canChooseDirectories = false
        }
        panel.begin { response in
            guard response == .OK else { return }
            store.setup.add(panel.urls, to: slot)
        }
    }

    private func continueToGeneration() {
        Task {
            guard let project = await store.continueDesignSystemSetup(projects: chatProjects) else { return }
            onCreated(project)
        }
    }
}

/// One source row: its title (and a note under it), the control, and what was added as chips.
private struct DesignSetupRow<Control: View>: View {
    let title: String
    var note: String? = nil
    let items: [(id: String, label: String)]
    @ViewBuilder let control: () -> Control
    let onRemove: (String) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 16) {
                    titleText.frame(width: 170, alignment: .leading)
                    control()
                }
                VStack(alignment: .leading, spacing: 8) {
                    titleText
                    control()
                }
            }
            if let note {
                Text(note)
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if !items.isEmpty {
                FlowLayout(spacing: 6) {
                    ForEach(items, id: \.id) { item in
                        DesignChoiceChip(title: item.label, isSelected: false, help: item.id, onRemove: { onRemove(item.id) })
                    }
                }
            }
        }
        .padding(14)
    }

    private var titleText: some View {
        Text(title)
            .font(MokunType.chrome(MokunType.label, weight: .semibold))
            .foregroundStyle(MokunTheme.ink)
    }
}

/// "Drag … here or browse": a drop target for one slot (`DesignSystemSetupStore.add`
/// keeps only what fits it).
private struct DesignSetupDropZone: View {
    let text: String
    let slot: DesignSystemSetupForm.Slot
    let onBrowse: () -> Void

    @Environment(DesignTabStore.self) private var store
    @State private var isTargeted = false

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous)
        HStack(spacing: 4) {
            Text(text)
                .foregroundStyle(MokunTheme.inkSecondary)
            Button("browse", action: onBrowse)
                .buttonStyle(.plain)
                .foregroundStyle(MokunTheme.accent)
                .underline()
        }
        .font(MokunType.chrome(MokunType.caption, weight: .medium))
        .frame(maxWidth: .infinity, minHeight: MokunControlSize.secondaryButton)
        .background(shape.fill(isTargeted ? MokunTheme.accentSoft : MokunTheme.panelMuted.opacity(MokunOpacity.dimmed)))
        .overlay(shape.strokeBorder(isTargeted ? MokunTheme.accentFill : MokunTheme.borderSoft, style: StrokeStyle(lineWidth: 1, dash: [4, 3])))
        .dropDestination(for: URL.self) { urls, _ in
            store.setup.add(urls, to: slot)
        } isTargeted: { isTargeted = $0 }
        .accessibilityElement(children: .contain)
    }
}
