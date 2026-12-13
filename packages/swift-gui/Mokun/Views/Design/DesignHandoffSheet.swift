import SwiftUI

/// "In a chat project": the design goes to a chat project as a copy in its
/// library. The sheet lists the chat projects with the design's origin
/// preselected; the runtime's refusal stays in the sheet. State lives in
/// `DesignTabStore.handoff`. "Have it built as an app" has its own picker.
struct DesignHandoffSheet: View {
    let model: DesignHandoffModel
    let api: any DesignFolderHandoffProviding
    /// The chat project, and the added page to show in its Canvas when the runtime named one.
    let onOpenProject: (ChatProject, String?) -> Void
    let onClose: () -> Void

    var body: some View {
        SettingsSheetScaffold(
            systemImage: MokunAction.designToChat.symbol,
            title: String(localized: "Add “\(model.design.name)” to a chat project"),
            minWidth: 460,
            minHeight: 380
        ) {
            chatSide
        } footer: {
            footer
        }
        .interactiveDismissDisabled(model.isRunning)
        .onExitCommand { if !model.isRunning { onClose() } }
    }

    // MARK: Chat project

    @ViewBuilder
    private var chatSide: some View {
        if case .done(let project, let path) = model.phase {
            added(project: project, path: path)
        } else if model.targets.isEmpty {
            Text("There is no chat project yet. Create one in the Chat tab first.")
                .font(MokunType.chrome(MokunType.body))
                .foregroundStyle(MokunTheme.inkSecondary)
        } else {
            VStack(alignment: .leading, spacing: 2) {
                ForEach(model.targets) { target in
                    DesignHandoffTargetRow(target: target, selected: target.id == model.selection) {
                        model.select(target.id)
                    }
                }
            }
            .disabled(model.isRunning)
            Text("Lands as a copy in library/. Adding it again replaces it.")
                .font(MokunType.chrome(MokunType.bodySmall))
                .foregroundStyle(MokunTheme.inkMuted)
                .fixedSize(horizontal: false, vertical: true)
            if case .failed(let message) = model.phase {
                Text(message)
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.danger)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    private func added(project: String, path: String) -> some View {
        HStack(alignment: .top, spacing: 10) {
            Image(systemName: "checkmark.circle.fill")
                .font(MokunType.glyph(MokunIconSize.toolbar, weight: .semibold))
                .foregroundStyle(MokunTheme.success)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 4) {
                Text("Added to \(project)")
                    .font(MokunType.chrome(MokunType.body, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                Text(path)
                    .font(MokunType.mono(MokunType.monoCaption))
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .textSelection(.enabled)
            }
        }
        .accessibilityElement(children: .combine)
    }

    // MARK: Footer

    @ViewBuilder
    private var footer: some View {
        Spacer()
        if model.isRunning { MokunSpinner() }
        if let project = model.handedOffProject {
            Button("Close", action: onClose)
                .buttonStyle(MokunSecondaryButtonStyle())
                .keyboardShortcut(.cancelAction)
            Button(model.handedOffPageRef == nil ? String(localized: "Open project") : String(localized: "Show page")) {
                onOpenProject(project, model.handedOffPageRef)
            }
                .buttonStyle(MokunPrimaryButtonStyle())
                .keyboardShortcut(.defaultAction)
        } else {
            Button("Cancel", action: onClose)
                .buttonStyle(MokunSecondaryButtonStyle())
                .keyboardShortcut(.cancelAction)
                .disabled(model.isRunning)
            Button("Add to project") { Task { await model.handOffToChat(using: api) } }
                .buttonStyle(MokunPrimaryButtonStyle())
                .keyboardShortcut(.defaultAction)
                .disabled(!model.canConfirm)
        }
    }
}

/// One chat project of the list: its badge, its name and, for the
/// project the design was started from, a "Came from here" mark.
struct DesignHandoffTargetRow: View {
    let target: DesignHandoffChatTarget
    let selected: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 10) {
                ProjectIconBadge(iconId: target.project.icon, colorId: target.project.color, size: 28, glyphSize: MokunIconSize.control)
                Text(target.project.name)
                    .font(MokunType.chrome(MokunType.body, weight: .medium))
                    .foregroundStyle(MokunTheme.ink)
                    .lineLimit(1)
                    .truncationMode(.tail)
                if target.isOrigin {
                    Text("Came from here")
                        .font(MokunType.chrome(MokunType.badge, weight: .semibold))
                        .foregroundStyle(MokunTheme.accent)
                        .padding(.horizontal, 8)
                        .frame(height: 18)
                        .background(Capsule().fill(MokunTheme.accent.opacity(MokunOpacity.tint)))
                        .help("The chat project this design was started from")
                }
                Spacer(minLength: 0)
                if selected {
                    MokunCheckBadge(label: String(localized: "On", comment: "Toggle state"))
                }
            }
            .padding(.vertical, 6)
            .padding(.horizontal, 8)
            .background(
                RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
                    .fill(selected ? MokunTheme.accent.opacity(MokunOpacity.hoverFill) : Color.clear)
            )
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}
