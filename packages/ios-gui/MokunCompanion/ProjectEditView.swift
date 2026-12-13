import SwiftUI

/// What a save sends for the instructions. The field starts empty and fills when the Mac answers, so only text
/// the user wrote is sent: an unloaded or failed read must never overwrite the stored instructions with "".
enum ProjectInstructionsPlan {
    static func send(edited: Bool, text: String) -> String? { edited ? text : nil }

    /// Whether a create needs a follow-up edit to carry the typed instructions.
    static func needsFollowUp(creating: Bool, instructions: String?) -> Bool {
        guard creating, let instructions else { return false }
        return !instructions.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }
}

/// Create or edit a chat project — name, icon, color. Writes through the
/// runtime (manifest + Mac index.json) so it shows on the Mac too.
struct ProjectEditView: View {
    @ScaledMetric(relativeTo: .body) private var iconSide: CGFloat = 46
    @ScaledMetric(relativeTo: .body) private var swatchSide: CGFloat = 34
    @ScaledMetric(relativeTo: .body) private var pickerCell: CGFloat = 44
    /// nil = create; non-nil = edit that project.
    let existing: ChatProjectGroup?
    @EnvironmentObject var api: CompanionAPI
    @Environment(\.dismiss) private var dismiss

    @State private var name: String
    @State private var icon: String
    @State private var color: String
    @State private var instructions = ""
    /// The user wrote in the field, so it is theirs and a late answer from the Mac does not replace it.
    @State private var instructionsEdited = false
    @State private var instructionsLoad: InstructionsLoad = .idle
    @State private var saving = false
    @State private var saveError: String?
    /// A create that succeeded but whose follow-up did not: the next save edits this project.
    @State private var createdId: String?

    private enum InstructionsLoad { case idle, loading, loaded, failed }

    init(existing: ChatProjectGroup?) {
        self.existing = existing
        _name = State(initialValue: existing?.name ?? "")
        _icon = State(initialValue: existing?.icon ?? "folder")
        _color = State(initialValue: existing?.color ?? "amber")
    }

    private let cols = [GridItem(.adaptive(minimum: 46), spacing: CompanionSpace.s10)]

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    HStack(spacing: CompanionSpace.s12) {
                        Image(systemName: ProjectAppearance.symbol(icon))
                            .companionFont(CompanionTheme.chrome(CompanionType.panelTitle, weight: .medium))
                            .foregroundStyle(ProjectAppearance.color(color))
                            .frame(width: iconSide, height: iconSide)
                            .background(ProjectAppearance.color(color).opacity(0.15),
                                       in: RoundedRectangle(cornerRadius: CompanionRadius.panel, style: .continuous))
                        TextField("Project name", text: $name)
                            .companionFont(CompanionTheme.chrome(CompanionType.heading))
                            .foregroundStyle(CompanionTheme.ink)
                    }
                    .listRowBackground(CompanionTheme.panelBackground)
                }

                Section {
                    LazyVGrid(columns: cols, spacing: CompanionSpace.s10) {
                        ForEach(ProjectAppearance.colorIds, id: \.self) { c in
                            Circle()
                                .fill(ProjectAppearance.color(c))
                                .frame(width: swatchSide, height: swatchSide)
                                .overlay(
                                    Circle().stroke(CompanionTheme.ink,
                                                    lineWidth: color == c ? 2.5 : 0)
                                )
                                .frame(minWidth: 44, minHeight: 44)
                                .contentShape(Rectangle())
                                .onTapGesture { color = c }
                                .accessibilityLabel(ProjectAppearance.colorName(c))
                                .accessibilityAddTraits(color == c ? [.isButton, .isSelected] : .isButton)
                        }
                    }
                    .padding(.vertical, CompanionSpace.s4)
                    .listRowBackground(CompanionTheme.panelBackground)
                } header: { header(String(localized: "Color")) }

                Section {
                    TextField("Custom instructions (optional)", text: instructionsBinding, axis: .vertical)
                        .companionFont(CompanionTheme.chrome(CompanionType.sectionTitle))
                        .foregroundStyle(CompanionTheme.ink)
                        .lineLimit(3...8)
                        .disabled(instructionsLoad == .loading)
                        .listRowBackground(CompanionTheme.panelBackground)
                } header: { header(String(localized: "Instructions")) } footer: { instructionsFooter }

                Section {
                    LazyVGrid(columns: cols, spacing: CompanionSpace.s10) {
                        ForEach(ProjectAppearance.iconIds, id: \.self) { ic in
                            Image(systemName: ProjectAppearance.symbol(ic))
                                .companionFont(CompanionTheme.chrome(CompanionType.heading))
                                .foregroundStyle(icon == ic ? ProjectAppearance.color(color) : CompanionTheme.inkSecondary)
                                .frame(width: pickerCell, height: pickerCell)
                                .background(
                                    RoundedRectangle(cornerRadius: CompanionRadius.cluster, style: .continuous)
                                        .fill(icon == ic ? ProjectAppearance.color(color).opacity(0.18) : Color.clear)
                                )
                                .onTapGesture { icon = ic }
                                .accessibilityLabel(ProjectAppearance.iconName(ic))
                                .accessibilityAddTraits(icon == ic ? [.isButton, .isSelected] : .isButton)
                        }
                    }
                    .padding(.vertical, CompanionSpace.s4)
                    .listRowBackground(CompanionTheme.panelBackground)
                } header: { header(String(localized: "Icon")) }
            }
            .scrollContentBackground(.hidden)
            .companionGroundBackground()
            .tint(CompanionTheme.ink)
            .navigationTitle(existing == nil ? String(localized: "New Project") : String(localized: "Edit Project"))
            .navigationBarTitleDisplayMode(.inline)
            .task { await loadInstructions() }
            .alert(
                "Mokun", isPresented: Binding(get: { saveError != nil }, set: { if !$0 { saveError = nil } })
            ) {
                Button("OK", role: .cancel) { saveError = nil }
            } message: {
                Text(saveError ?? "")
            }
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(existing == nil ? String(localized: "Create") : String(localized: "Save")) { save() }
                        .disabled(name.trimmingCharacters(in: .whitespaces).isEmpty || saving)
                }
            }
        }
    }

    private var instructionsBinding: Binding<String> {
        Binding(get: { instructions }, set: { instructions = $0; instructionsEdited = true })
    }

    @ViewBuilder
    private var instructionsFooter: some View {
        if instructionsLoad == .failed {
            Text("The instructions could not be loaded. Saving leaves them as they are unless you write new ones.")
                .companionFont(CompanionTheme.chrome(CompanionType.sectionLabel))
                .foregroundStyle(CompanionTheme.danger)
        } else {
            Text("Injected into every chat in this project — like Claude/ChatGPT project instructions.")
                .companionFont(CompanionTheme.chrome(CompanionType.sectionLabel))
                .foregroundStyle(CompanionTheme.inkMuted)
        }
    }

    /// Pre-fills the current instructions (not in the session list); text typed meanwhile stays.
    private func loadInstructions() async {
        guard let id = existing?.id else { return }
        instructionsLoad = .loading
        guard let detail = await api.getProject(id: id) else {
            instructionsLoad = .failed
            return
        }
        if !instructionsEdited { instructions = detail.instructions ?? "" }
        instructionsLoad = .loaded
    }

    private func save() {
        saving = true
        Task {
            defer { saving = false }
            let text = ProjectInstructionsPlan.send(edited: instructionsEdited, text: instructions)
            var target = existing?.id ?? createdId
            if target == nil {
                guard let created = await api.createProject(name: name, icon: icon, color: color) else {
                    saveError = String(localized: "The project could not be created.")
                    return
                }
                createdId = created.id
                target = created.id
                guard ProjectInstructionsPlan.needsFollowUp(creating: true, instructions: text) else { return dismiss() }
            }
            guard let id = target else { return }
            let creating = existing == nil
            let refusal = await api.updateProject(
                id: id, name: creating ? nil : name, icon: creating ? nil : icon, color: creating ? nil : color,
                instructions: text)
            if let refusal { saveError = refusal } else { dismiss() }
        }
    }

    private func header(_ text: String) -> some View {
        Text(text)
            .companionFont(CompanionTheme.chrome(CompanionType.sectionLabel, weight: .semibold))
            .foregroundStyle(CompanionTheme.inkSecondary)
            .textCase(.uppercase)
            .kerning(0.8)
    }
}
